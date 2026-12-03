import getDb, { type DbAdapter } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

type InvoiceItemInput = {
  productId: string;
  variantId: string;
  quantity: number;
  unitCost: number;
  pricePerMeter?: number;
  lengthMeters?: number;
  description?: string;
};

function getDtfLengthMeters(size: string): number | null {
  const match = size.match(/[×x]\s*(\d+(?:[.,]\d+)?)\s*(cm|m)\s*$/i);
  if (!match) return null;
  const length = Number(match[1].replace(',', '.')) / (match[2].toLowerCase() === 'cm' ? 100 : 1);
  return Number.isFinite(length) && length > 0 ? length : null;
}

function isClothingCategory(category: unknown): boolean {
  const normalized = String(category || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  return normalized === 'vetement' || normalized === 'vetements';
}

function readSalePayments(value: unknown): Record<string, number> {
  try {
    const parsed = JSON.parse(String(value || '{}')) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, amount]) =>
      typeof amount === 'number' && Number.isFinite(amount) && amount > 0
    )) as Record<string, number>;
  } catch {
    return {};
  }
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function resolveDtfPrices(db: DbAdapter, userId: string, items: InvoiceItemInput[], oldItems: Array<Record<string, unknown>> = []) {
  const prices = new Map<InvoiceItemInput, { pricePerMeter: number; lengthMeters: number; variantSize: string }>();
  for (const item of items) {
    if (item.pricePerMeter == null) continue;
    const pricePerMeter = Number(item.pricePerMeter);
    if (!Number.isFinite(pricePerMeter) || pricePerMeter < 0) return null;
    const variant = await db.prepare(
      'SELECT pv.size, p.category FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE pv.id = ? AND p.userId = ?'
    ).get(item.variantId, userId) as { size: string; category: string } | undefined;
    const old = oldItems.find((entry) => entry.variantId === item.variantId);
    const category = String(old?.category || variant?.category || '').trim().toLowerCase();
    const currentSize = String(variant?.size || '');
    const oldSize = String(old?.variantSize || '');
    const currentLength = getDtfLengthMeters(currentSize);
    const oldLength = old ? Number(old.lengthMeters || getDtfLengthMeters(oldSize)) : null;
    const requestedLength = item.lengthMeters == null ? currentLength : Number(item.lengthMeters);
    if (!variant || category !== 'print dtf' || !requestedLength || !Number.isFinite(requestedLength) || requestedLength <= 0) {
      return null;
    }
    const matchesCurrent = currentLength != null && Math.abs(requestedLength - currentLength) < 1e-9;
    const matchesOld = oldLength != null && Math.abs(requestedLength - oldLength) < 1e-9;
    if ((!matchesCurrent && !matchesOld) || !Number.isFinite(pricePerMeter * requestedLength)) return null;
    prices.set(item, { pricePerMeter, lengthMeters: requestedLength, variantSize: matchesOld ? oldSize : currentSize });
  }
  return prices;
}

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId') || '';

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    const invoices = await db.prepare(
      'SELECT * FROM purchase_invoices WHERE userId = ? ORDER BY createdAt DESC'
    ).all(userId) as Array<Record<string, unknown>>;

    if (invoices.length === 0) {
      return NextResponse.json({ invoices: [] });
    }

    const invoiceIds = invoices.map((inv) => inv.id);
    const placeholders = invoiceIds.map(() => '?').join(',');
    const items = await db.prepare(
      `SELECT * FROM purchase_invoice_items WHERE invoiceId IN (${placeholders})`
    ).all(...invoiceIds.map((v) => v as string)) as Array<Record<string, unknown>>;

    const itemsByInvoice = new Map<string, Array<Record<string, unknown>>>();
    for (const item of items) {
      const invoiceId = item.invoiceId as string;
      if (!itemsByInvoice.has(invoiceId)) itemsByInvoice.set(invoiceId, []);
      itemsByInvoice.get(invoiceId)!.push(item);
    }

    // Quantités par (facture, variante) selon le statut de la commande :
    // - vendu : "En attente payer" (considéré payé), livrée, payée
    // - réservé (toujours en stock) : en cours de livraison, en attente non payer, confirmée, annulée
    const soldStatuses = ['delivered', 'paid', 'pending'];
    const qtyRows = await db.prepare(
      `SELECT oi.invoiceId, oi.variantId,
         COALESCE(SUM(CASE WHEN o.status IN ('delivered','paid','pending') THEN oi.quantity ELSE 0 END), 0) as soldQuantity,
         COALESCE(SUM(CASE WHEN o.status IN ('shipping','pending_unpaid','confirmed','cancelled') THEN oi.quantity ELSE 0 END), 0) as reservedQuantity
       FROM order_items oi
       JOIN orders o ON o.id = oi.orderId
       WHERE oi.invoiceId IN (${placeholders})
       GROUP BY oi.invoiceId, oi.variantId`
    ).all(...invoiceIds) as Array<{ invoiceId: string; variantId: string; soldQuantity: number; reservedQuantity: number }>;
    const qtyMap = new Map(qtyRows.map(r => [`${r.invoiceId}:${r.variantId}`, {
      soldQuantity: Number(r.soldQuantity),
      reservedQuantity: Number(r.reservedQuantity),
    }]));

    // Stock actuel des variantes concernées
    const variantIds = Array.from(new Set(items.map((it) => it.variantId as string).filter(Boolean)));

    // Fallback : les ventes sans facture (invoiceId vide, créées avant cette
    // fonctionnalité) sont attribuées à la facture la plus récente contenant
    // la variante et créée avant la vente.
    if (variantIds.length > 0) {
      const vPlaceholders = variantIds.map(() => '?').join(',');
      const untagged = await db.prepare(
        `SELECT oi.variantId, oi.quantity, o.createdAt as soldAt, o.status
         FROM order_items oi
         JOIN orders o ON o.id = oi.orderId
         WHERE (oi.invoiceId IS NULL OR oi.invoiceId = '') AND oi.variantId IN (${vPlaceholders})`
      ).all(...variantIds) as Array<{ variantId: string; quantity: number; soldAt: string; status: string }>;
      // factures contenant chaque variante, avec leur date de création
      const createdAtByInvoice = new Map(invoices.map(inv => [inv.id as string, String(inv.createdAt || '')]));
      const invoicesByVariant = new Map<string, string[]>();
      for (const it of items) {
        const vid = it.variantId as string;
        const iid = it.invoiceId as string;
        if (!invoicesByVariant.has(vid)) invoicesByVariant.set(vid, []);
        invoicesByVariant.get(vid)!.push(iid);
      }

      for (const sale of untagged) {
        const candidates = (invoicesByVariant.get(sale.variantId) || [])
          .filter(iid => (createdAtByInvoice.get(iid) || '') <= (sale.soldAt || ''));
        if (candidates.length === 0) continue;
        // facture la plus récente créée avant la vente
        const iid = candidates.reduce((a, b) =>
          (createdAtByInvoice.get(b) || '') > (createdAtByInvoice.get(a) || '') ? b : a);
        const key = `${iid}:${sale.variantId}`;
        const agg = qtyMap.get(key) || { soldQuantity: 0, reservedQuantity: 0 };
        const q = Number(sale.quantity || 0);
        if (soldStatuses.includes(sale.status)) agg.soldQuantity += q;
        else agg.reservedQuantity += q;
        qtyMap.set(key, agg);
      }
    }

    const invoiceIdsByVariant = new Map<string, string[]>();
    const invoiceCreatedAt = new Map(invoices.map((invoice) => [String(invoice.id), String(invoice.createdAt || '')]));
    for (const item of items) {
      const variantId = String(item.variantId || '');
      const invoiceId = String(item.invoiceId || '');
      if (!invoiceIdsByVariant.has(variantId)) invoiceIdsByVariant.set(variantId, []);
      invoiceIdsByVariant.get(variantId)!.push(invoiceId);
    }

    const saleRows = variantIds.length > 0 ? await db.prepare(
      `SELECT oi.id, oi.orderId, oi.invoiceId, oi.variantId, oi.productName, oi.variantSize,
         oi.quantity, oi.unitPrice, oi.totalPrice, o.createdAt as orderDate, o.deliveryDate as deliveryDate, o.status as orderStatus
       FROM order_items oi
       JOIN orders o ON o.id = oi.orderId
       WHERE o.userId = ? AND o.status IN ('delivered','paid','pending')
         AND (oi.invoiceId IN (${placeholders})
           OR ((oi.invoiceId IS NULL OR oi.invoiceId = '') AND oi.variantId IN (${variantIds.map(() => '?').join(',')})))`
    ).all(userId, ...invoiceIds, ...variantIds) as Array<Record<string, unknown>> : [];
    const salesByInvoice = new Map<string, Array<Record<string, unknown>>>();
    for (const sale of saleRows) {
      let invoiceId = String(sale.invoiceId || '');
      if (!invoiceId) {
        const candidates = (invoiceIdsByVariant.get(String(sale.variantId || '')) || [])
          .filter((candidateId) => (invoiceCreatedAt.get(candidateId) || '') <= String(sale.orderDate || ''));
        if (candidates.length === 0) continue;
        invoiceId = candidates.reduce((latest, candidateId) =>
          (invoiceCreatedAt.get(candidateId) || '') > (invoiceCreatedAt.get(latest) || '') ? candidateId : latest);
      }
      const invoiceSales = salesByInvoice.get(invoiceId) || [];
      invoiceSales.push(sale);
      salesByInvoice.set(invoiceId, invoiceSales);
    }

    const clothingByInvoice = new Map<string, { quantity: number; soldQuantity: number }>();
    const countedClothingSales = new Set<string>();
    for (const item of items) {
      if (!isClothingCategory(item.category)) continue;
      const invoiceId = String(item.invoiceId || '');
      const key = `${invoiceId}:${String(item.variantId || '')}`;
      const soldQuantity = Number(qtyMap.get(key)?.soldQuantity || 0);
      const totals = clothingByInvoice.get(invoiceId) || { quantity: 0, soldQuantity: 0 };
      totals.quantity += Number(item.quantity || 0);
      if (!countedClothingSales.has(key)) {
        totals.soldQuantity += soldQuantity;
        countedClothingSales.add(key);
      }
      clothingByInvoice.set(invoiceId, totals);
    }

    const allClothingTotals = Array.from(clothingByInvoice.values()).reduce(
      (totals, clothing) => ({
        quantity: totals.quantity + clothing.quantity,
        soldQuantity: totals.soldQuantity + clothing.soldQuantity,
      }),
      { quantity: 0, soldQuantity: 0 },
    );
    const globalClothingSoldPercent = allClothingTotals.quantity > 0
      ? (allClothingTotals.soldQuantity / allClothingTotals.quantity) * 100
      : 0;

    for (const item of items) {
      if (String(item.category || '').trim().toLowerCase() !== 'print dtf') continue;
      const clothing = clothingByInvoice.get(String(item.invoiceId || ''));
      const dtfUsedPercent = clothing && clothing.quantity > 0
        ? (clothing.soldQuantity / clothing.quantity) * 100
        : globalClothingSoldPercent;
      const dtfUnitLength = Number(item.lengthMeters || getDtfLengthMeters(String(item.variantSize || '')) || 0);
      const dtfTotalLengthMeters = dtfUnitLength > 0 ? Number(item.quantity || 0) * dtfUnitLength : null;
      (item as Record<string, unknown>).dtfUsedPercent = dtfUsedPercent;
      (item as Record<string, unknown>).dtfTotalLengthMeters = dtfTotalLengthMeters;
      (item as Record<string, unknown>).dtfUsedLengthMeters = dtfTotalLengthMeters == null
        ? null
        : dtfTotalLengthMeters * dtfUsedPercent / 100;
    }

    for (const item of items) {
      const key = `${item.invoiceId}:${item.variantId}`;
      const qty = qtyMap.get(key);
      const soldQuantity = Number(qty?.soldQuantity || 0);
      (item as Record<string, unknown>).soldQuantity = soldQuantity;
      (item as Record<string, unknown>).currentStock = Math.max(0, Number(item.quantity || 0) - soldQuantity);
    }

    const result = invoices.map((inv) => ({
      ...inv,
      salePaymentAllocations: readSalePayments(inv.salePaymentAllocations),
      items: itemsByInvoice.get(inv.id as string) || [],
      sales: salesByInvoice.get(String(inv.id)) || [],
    }));

    return NextResponse.json({ invoices: result });
  } catch (error) {
    console.error('Get purchase invoices error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const userId = body.userId || '';
    const username = body.username || '';
    const items: InvoiceItemInput[] = Array.isArray(body.items) ? body.items : [];
    const laborUnitPrice = Number(body.laborUnitPrice ?? 0);

    if (!Number.isFinite(laborUnitPrice) || laborUnitPrice < 0) {
      return NextResponse.json({ error: 'Prix de main-d’œuvre invalide' }, { status: 400 });
    }
    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }
    if (items.length === 0) {
      return NextResponse.json({ error: 'Articles requis' }, { status: 400 });
    }

    const dtfPrices = await resolveDtfPrices(db, userId, items).catch(() => null);
    if (!dtfPrices) return NextResponse.json({ error: 'Prix ou longueur DTF invalide' }, { status: 400 });

    const invoiceId = uuidv4();
    const now = new Date().toISOString();

    const insertInvoice = db.prepare(
      'INSERT INTO purchase_invoices (id, userId, supplier, invoiceNumber, invoiceDate, notes, reference, departmentId, paid, laborUnitPrice, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertItem = db.prepare(
      'INSERT INTO purchase_invoice_items (id, invoiceId, productId, variantId, productName, category, variantSize, unit, quantity, unitCost, totalCost, pricePerMeter, lengthMeters, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const updateVariantStock = db.prepare('UPDATE product_variants SET stock = stock + ? WHERE id = ?');
    const updateVariantPurchasePrice = db.prepare('UPDATE product_variants SET purchasePrice = ? WHERE id = ?');
    const insertMovement = db.prepare(
      'INSERT INTO stock_movements (id, userId, productId, variantId, productCode, productName, unit, size, quantity, movementType, reason, createdBy, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );

    const transaction = db.transaction(async () => {
      await insertInvoice.run(
        invoiceId,
        userId,
        body.supplier || '',
        body.invoiceNumber || '',
        body.invoiceDate || '',
        body.notes || '',
        body.reference || '',
        body.departmentId || '',
        body.paid ? 1 : 0,
        laborUnitPrice,
        now
      );

      for (const item of items) {
        const variant = await db.prepare(
          'SELECT pv.*, p.name as productName, p.code as productCode, p.unit as unit, p.category as category FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE pv.id = ? AND p.userId = ?'
        ).get(item.variantId, userId) as { id: string; productId: string; size: string; productName: string; productCode: string; unit: string; category: string } | undefined;

        if (!variant) continue;

        const quantity = Number(item.quantity || 0);
        const dtfPrice = dtfPrices.get(item);
        const unitCost = dtfPrice ? dtfPrice.pricePerMeter * dtfPrice.lengthMeters : Number(item.unitCost || 0);
        const totalCost = quantity * unitCost;

        await insertItem.run(
          uuidv4(),
          invoiceId,
          variant.productId,
          variant.id,
          variant.productName,
          variant.category || '',
          dtfPrice?.variantSize || variant.size || '',
          variant.unit || '',
          quantity,
          unitCost,
          totalCost,
          dtfPrice?.pricePerMeter ?? null,
          dtfPrice?.lengthMeters ?? null,
          String(item.description || '')
        );

        await updateVariantStock.run(quantity, variant.id);
        if (unitCost > 0) await updateVariantPurchasePrice.run(unitCost, variant.id);
        await insertMovement.run(
          uuidv4(),
          userId,
          variant.productId,
          variant.id,
          variant.productCode || '',
          variant.productName,
          variant.unit || '',
          variant.size || '',
          quantity,
          'in',
          'Achat',
          username,
          now
        );
      }
    });

    await transaction();

    return NextResponse.json({ id: invoiceId }, { status: 201 });
  } catch (error) {
    console.error('Create purchase invoice error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const id = String(body.id || '');
    const userId = String(body.userId || '');
    const username = String(body.username || '');
    const items: InvoiceItemInput[] = Array.isArray(body.items) ? body.items : [];

    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    if (!userId) return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    if (items.length === 0) return NextResponse.json({ error: 'Articles requis' }, { status: 400 });

    const invoice = await db.prepare('SELECT * FROM purchase_invoices WHERE id = ? AND userId = ?').get(id, userId) as Record<string, unknown> | undefined;
    if (!invoice) return NextResponse.json({ error: 'Facture non trouvée' }, { status: 404 });
    const laborUnitPrice = Number(body.laborUnitPrice ?? invoice.laborUnitPrice ?? 0);
    if (!Number.isFinite(laborUnitPrice) || laborUnitPrice < 0) {
      return NextResponse.json({ error: 'Prix de main-d’œuvre invalide' }, { status: 400 });
    }

    const oldItems = await db.prepare('SELECT * FROM purchase_invoice_items WHERE invoiceId = ?').all(id) as Array<Record<string, unknown>>;
    const oldCategories = new Map(oldItems.filter((item) => item.category).map((item) => [String(item.variantId), String(item.category)]));
    const dtfPrices = await resolveDtfPrices(db, userId, items, oldItems).catch(() => null);
    if (!dtfPrices) return NextResponse.json({ error: 'Prix ou longueur DTF invalide' }, { status: 400 });
    const now = new Date().toISOString();

    const updateVariantStock = db.prepare('UPDATE product_variants SET stock = stock + ? WHERE id = ?');
    const updateVariantPurchasePrice = db.prepare('UPDATE product_variants SET purchasePrice = ? WHERE id = ?');
    const insertMovement = db.prepare(
      'INSERT INTO stock_movements (id, userId, productId, variantId, productCode, productName, unit, size, quantity, movementType, reason, createdBy, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const deleteItem = db.prepare('DELETE FROM purchase_invoice_items WHERE id = ?');
    const insertItem = db.prepare(
      'INSERT INTO purchase_invoice_items (id, invoiceId, productId, variantId, productName, category, variantSize, unit, quantity, unitCost, totalCost, pricePerMeter, lengthMeters, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );

    const transaction = db.transaction(async () => {
      // Annuler l'effet stock des anciens articles
      for (const old of oldItems) {
        const variant = await db.prepare(
          'SELECT pv.*, p.name as productName, p.code as productCode, p.unit as unit FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE pv.id = ?'
        ).get(old.variantId as string) as { id: string; productId: string; size: string; productName: string; productCode: string; unit: string } | undefined;
        const oldQty = Number(old.quantity || 0);
        if (variant && oldQty !== 0) {
          await updateVariantStock.run(-oldQty, variant.id);
          await insertMovement.run(
            uuidv4(), userId, variant.productId, variant.id,
            variant.productCode || '', variant.productName, variant.unit || '', variant.size || '',
            oldQty, 'out', 'Modification facture (annulation)', username, now
          );
        }
        await deleteItem.run(old.id as string);
      }

      // Appliquer les nouveaux articles
      for (const item of items) {
        const variant = await db.prepare(
          'SELECT pv.*, p.name as productName, p.code as productCode, p.unit as unit, p.category as category FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE pv.id = ? AND p.userId = ?'
        ).get(item.variantId, userId) as { id: string; productId: string; size: string; productName: string; productCode: string; unit: string; category: string } | undefined;
        if (!variant) continue;

        const quantity = Number(item.quantity || 0);
        const dtfPrice = dtfPrices.get(item);
        const unitCost = dtfPrice ? dtfPrice.pricePerMeter * dtfPrice.lengthMeters : Number(item.unitCost || 0);
        const totalCost = quantity * unitCost;

        await insertItem.run(
          uuidv4(), id, variant.productId, variant.id,
          variant.productName, oldCategories.get(variant.id) || variant.category || '', dtfPrice?.variantSize || variant.size || '', variant.unit || '',
          quantity, unitCost, totalCost, dtfPrice?.pricePerMeter ?? null, dtfPrice?.lengthMeters ?? null, String(item.description || '')
        );

        if (quantity !== 0) {
          await updateVariantStock.run(quantity, variant.id);
          if (unitCost > 0) await updateVariantPurchasePrice.run(unitCost, variant.id);
          await insertMovement.run(
            uuidv4(), userId, variant.productId, variant.id,
            variant.productCode || '', variant.productName, variant.unit || '', variant.size || '',
            quantity, 'in', 'Achat (modification)', username, now
          );
        }
      }

      await db.prepare(
        'UPDATE purchase_invoices SET supplier = ?, invoiceNumber = ?, invoiceDate = ?, notes = ?, reference = ?, departmentId = ?, paid = ?, laborUnitPrice = ? WHERE id = ? AND userId = ?'
      ).run(
        String(body.supplier || ''),
        String(body.invoiceNumber || ''),
        String(body.invoiceDate || ''),
        String(body.notes || ''),
        String(body.reference || ''),
        String(body.departmentId || ''),
        body.paid === undefined ? Number(invoice.paid || 0) : body.paid ? 1 : 0,
        laborUnitPrice,
        id, userId
      );
    });

    await transaction();

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Replace purchase invoice error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const id = String(body.id || '');
    const userId = String(body.userId || '');

    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    if (!userId) return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });

    const invoice = await db.prepare('SELECT * FROM purchase_invoices WHERE id = ? AND userId = ?').get(id, userId) as Record<string, unknown> | undefined;
    if (!invoice) return NextResponse.json({ error: 'Facture non trouvée' }, { status: 404 });

    const items = await db.prepare('SELECT quantity, unitCost, totalCost, category FROM purchase_invoice_items WHERE invoiceId = ?').all(id) as Array<{ quantity: number; unitCost: number; totalCost: number; category: string }>;
    const total = items.reduce((sum, it) => sum + Number(it.quantity || 0) * Number(it.unitCost || 0), 0);

    if (body.action === 'paySales' || body.action === 'reconcileSales') {
      const saleIds = Array.isArray(body.saleIds) ? [...new Set(body.saleIds.filter((saleId: unknown): saleId is string => typeof saleId === 'string' && saleId.length > 0))] as string[] : [];
      if (saleIds.length === 0) return NextResponse.json({ error: 'Aucune vente sélectionnée' }, { status: 400 });

      const invoiceSales = await db.prepare(
        `SELECT oi.id, oi.quantity, oi.totalPrice FROM order_items oi
         JOIN orders o ON o.id = oi.orderId
         WHERE o.userId = ? AND o.status IN ('delivered','paid','pending')
           AND (oi.invoiceId = ? OR ((oi.invoiceId IS NULL OR oi.invoiceId = '') AND ? = (
             SELECT pi.id FROM purchase_invoices pi
             JOIN purchase_invoice_items pii ON pii.invoiceId = pi.id
             WHERE pi.userId = ? AND pii.variantId = oi.variantId AND pi.createdAt <= o.createdAt
             ORDER BY pi.createdAt DESC LIMIT 1
           )))`
      ).all(userId, id, id, userId) as Array<{ id: string; quantity: number; totalPrice: number }>;
      const salesById = new Map(invoiceSales.map((sale) => [sale.id, sale]));
      if (saleIds.some((saleId) => !salesById.has(saleId))) {
        return NextResponse.json({ error: 'Une vente sélectionnée est invalide ou n’appartient plus à cette facture. Actualisez la page.' }, { status: 409 });
      }

      const clothingQuantity = items.filter((item) => isClothingCategory(item.category)).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
      const dtfCost = items.filter((item) => String(item.category || '').trim().toLowerCase() === 'print dtf').reduce((sum, item) => sum + Number(item.totalCost || 0), 0);
      const extraPerItem = Number(invoice.laborUnitPrice || 0) + (clothingQuantity > 0 ? dtfCost / clothingQuantity : 0);
      const allocations = readSalePayments(invoice.salePaymentAllocations);
      const recordedTotal = roundMoney(Object.values(allocations).reduce((sum, amount) => sum + amount, 0));
      const alreadyPaid = roundMoney(Number(invoice.paidAmount || 0));
      const unallocated = roundMoney(Math.max(0, alreadyPaid - recordedTotal));
      const invalidAllocations = Object.entries(allocations).some(([saleId, amount]) => {
        const sale = salesById.get(saleId);
        return !sale || amount > roundMoney(Number(sale.totalPrice || 0) + Number(sale.quantity || 0) * extraPerItem) + 0.005;
      });
      if (invalidAllocations || recordedTotal > alreadyPaid + 0.005) {
        return NextResponse.json({ error: 'Des ventes déjà réglées ont été modifiées. Vérifiez les paiements avant de continuer.' }, { status: 409 });
      }
      if (body.action === 'paySales' && unallocated > 0.005) {
        return NextResponse.json({ error: 'Identifiez d’abord les ventes correspondant au paiement déjà enregistré.' }, { status: 409 });
      }
      if (body.action === 'reconcileSales' && unallocated <= 0.005) {
        return NextResponse.json({ error: 'Aucun ancien paiement à associer.' }, { status: 409 });
      }

      let budget = body.action === 'reconcileSales' ? unallocated : roundMoney(Math.max(0, total - alreadyPaid));
      let allocated = 0;
      for (const saleId of saleIds.sort()) {
        const sale = salesById.get(saleId)!;
        const due = roundMoney(Number(sale.totalPrice || 0) + Number(sale.quantity || 0) * extraPerItem);
        const remaining = roundMoney(Math.max(0, due - Number(allocations[saleId] || 0)));
        const portion = roundMoney(Math.min(remaining, budget));
        if (portion <= 0) continue;
        allocations[saleId] = roundMoney(Number(allocations[saleId] || 0) + portion);
        budget = roundMoney(budget - portion);
        allocated = roundMoney(allocated + portion);
      }
      if (allocated <= 0) {
        return NextResponse.json({ error: 'Ces ventes sont déjà réglées ou la facture est entièrement payée.' }, { status: 409 });
      }
      const paidAmount = body.action === 'paySales' ? roundMoney(alreadyPaid + allocated) : alreadyPaid;
      const paid = total > 0 && paidAmount >= total ? 1 : 0;
      const result = await db.prepare(
        'UPDATE purchase_invoices SET paid = ?, paidAmount = ?, salePaymentAllocations = ? WHERE id = ? AND userId = ? AND paidAmount = ? AND salePaymentAllocations = ?'
      ).run(paid, paidAmount, JSON.stringify(allocations), id, userId, invoice.paidAmount, invoice.salePaymentAllocations);
      if (result.changes === 0) {
        return NextResponse.json({ error: 'La facture a changé. Actualisez la page avant de réessayer.' }, { status: 409 });
      }
      return NextResponse.json({ success: true, paid, paidAmount, salePaymentAllocations: allocations, allocated });
    }

    // Paiement partiel : paidAmount fourni, sinon bascule payé/non payé classique.
    // Si ni paidAmount ni paid ne sont fournis (ex : renommage), on conserve le paiement existant.
    const wantsPaymentUpdate = body.paidAmount !== undefined || body.paid !== undefined;
    let paidAmount = Number(body.paidAmount);
    let paid: number;
    if (wantsPaymentUpdate) {
      if (Number.isNaN(paidAmount) || body.paidAmount === undefined) {
        paidAmount = body.paid ? total : 0;
      }
      paidAmount = Math.max(0, Math.min(paidAmount, total));
      if (paidAmount > Number(invoice.paidAmount || 0) + 0.005) {
        return NextResponse.json({ error: 'Les paiements doivent être associés aux articles vendus depuis la page Stock.' }, { status: 409 });
      }
      const allocatedAmount = Object.values(readSalePayments(invoice.salePaymentAllocations)).reduce((sum, amount) => sum + amount, 0);
      if (paidAmount + 0.005 < allocatedAmount) {
        return NextResponse.json({ error: 'Le montant ne peut pas être inférieur aux paiements déjà associés aux ventes.' }, { status: 409 });
      }
      paid = total > 0 && paidAmount >= total ? 1 : 0;
    } else {
      paidAmount = Number(invoice.paidAmount || 0);
      paid = Number(invoice.paid || 0);
    }

    // Renommage du code de facture (optionnel)
    const newInvoiceNumber = typeof body.invoiceNumber === 'string'
      ? body.invoiceNumber
      : String(invoice.invoiceNumber || '');

    const result = await db.prepare('UPDATE purchase_invoices SET invoiceNumber = ?, paid = ?, paidAmount = ? WHERE id = ? AND userId = ? AND paidAmount = ? AND salePaymentAllocations = ?')
      .run(newInvoiceNumber, paid, paidAmount, id, userId, invoice.paidAmount, invoice.salePaymentAllocations);
    if (result.changes === 0) {
      return NextResponse.json({ error: 'La facture a changé. Actualisez la page avant de réessayer.' }, { status: 409 });
    }
    return NextResponse.json({
      success: true,
      paid,
      paidAmount,
      total,
      remaining: total - paidAmount,
      status: paid ? 'Payé' : paidAmount > 0 ? 'Payer en cours' : 'Non payé',
    });
  } catch (error) {
    console.error('Update purchase invoice error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const userId = searchParams.get('userId') || '';

    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    if (!userId) return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });

    await db.prepare('DELETE FROM purchase_invoice_items WHERE invoiceId = ?').run(id);
    await db.prepare('DELETE FROM purchase_invoices WHERE id = ? AND userId = ?').run(id, userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete purchase invoice error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
