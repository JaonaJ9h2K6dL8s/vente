import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';

// Statuts considérés vendus (En attente payer = considéré payé)
const SOLD_STATUSES = "('delivered', 'paid', 'pending')";

type Invoice = {
  id: string;
  invoiceNumber: string;
  supplier: string;
  invoiceDate: string;
  createdAt: string;
  paidAmount: number;
  laborUnitPrice: number;
};

type InvoiceItem = {
  id: string;
  invoiceId: string;
  productId: string;
  productName: string;
  category: string;
  variantId: string;
  variantSize: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  description: string;
};

type Sale = { variantId: string; quantity: number; unitPrice: number; soldAt: string; invoiceId: string | null };

function isClothingCategory(category: unknown): boolean {
  const normalized = String(category || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  return normalized === 'vetement' || normalized === 'vetements';
}

function isDtfCategory(category: unknown): boolean {
  return String(category || '').trim().toLowerCase() === 'print dtf';
}

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId');
    const dateFrom = searchParams.get('dateFrom') || '';
    const dateTo = searchParams.get('dateTo') || '';

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    let dateFilter = '';
    const dateParams: string[] = [];
    if (dateFrom && dateTo) {
      dateFilter = 'AND o.createdAt >= ? AND o.createdAt <= ?';
      dateParams.push(dateFrom + ' 00:00:00', dateTo + ' 23:59:59');
    } else if (dateFrom) {
      dateFilter = 'AND o.createdAt >= ?';
      dateParams.push(dateFrom + ' 00:00:00');
    } else if (dateTo) {
      dateFilter = 'AND o.createdAt <= ?';
      dateParams.push(dateTo + ' 23:59:59');
    }

    // 1. Factures d'achat de l'utilisateur
    const invoices = await db.prepare(
      'SELECT id, invoiceNumber, supplier, invoiceDate, createdAt, paid, paidAmount, laborUnitPrice FROM purchase_invoices WHERE userId = ? ORDER BY createdAt DESC'
    ).all(userId) as Invoice[];

    if (invoices.length === 0) {
      return NextResponse.json({ success: true, invoices: [] });
    }

    const invoiceIds = invoices.map(i => i.id);
    const placeholders = invoiceIds.map(() => '?').join(',');

    // 2. Articles des factures
    const items = await db.prepare(
      `SELECT id, invoiceId, productId, productName, category, variantId, variantSize, quantity, unitCost, totalCost, description
       FROM purchase_invoice_items WHERE invoiceId IN (${placeholders})`
    ).all(...invoiceIds) as InvoiceItem[];

    const itemsByInvoice = new Map<string, InvoiceItem[]>();
    for (const it of items) {
      if (!itemsByInvoice.has(it.invoiceId)) itemsByInvoice.set(it.invoiceId, []);
      itemsByInvoice.get(it.invoiceId)!.push(it);
    }

    // 3. Ventes des variantes concernées (statuts vendus + filtre date)
    const variantIds = Array.from(new Set(items.map(it => it.variantId).filter(Boolean)));
    const soldMap = new Map<string, { qty: number; revenue: number }>(); // clé invoiceId:variantId
    const perSaleRows: Sale[] = [];

    if (variantIds.length > 0) {
      const vPlaceholders = variantIds.map(() => '?').join(',');
      const sales = await db.prepare(
        `SELECT oi.invoiceId, oi.variantId, oi.quantity, oi.unitPrice, o.createdAt as soldAt
         FROM order_items oi
         JOIN orders o ON o.id = oi.orderId
         WHERE o.userId = ? AND oi.variantId IN (${vPlaceholders}) AND o.status IN ${SOLD_STATUSES} ${dateFilter}`
      ).all(userId, ...variantIds, ...dateParams) as Sale[];
      perSaleRows.push(...sales);
    }

    // 4. Attribution : vente taguée -> sa facture ; vente sans tag -> facture la plus
    //    récente de la variante créée avant la vente (compat ventes anciennes).
    const createdAtByInvoice = new Map(invoices.map(i => [i.id, String(i.createdAt || '')]));
    const invoicesByVariant = new Map<string, string[]>();
    for (const it of items) {
      if (!it.variantId) continue;
      if (!invoicesByVariant.has(it.variantId)) invoicesByVariant.set(it.variantId, []);
      invoicesByVariant.get(it.variantId)!.push(it.invoiceId);
    }

    for (const sale of perSaleRows) {
      let targetInvoice = sale.invoiceId || '';
      if (!targetInvoice) {
        const candidates = (invoicesByVariant.get(sale.variantId) || [])
          .filter(iid => (createdAtByInvoice.get(iid) || '') <= (sale.soldAt || ''));
        if (candidates.length === 0) continue;
        targetInvoice = candidates.reduce((a, b) =>
          (createdAtByInvoice.get(b) || '') > (createdAtByInvoice.get(a) || '') ? b : a);
      }
      const key = `${targetInvoice}:${sale.variantId}`;
      const agg = soldMap.get(key) || { qty: 0, revenue: 0 };
      agg.qty += Number(sale.quantity || 0);
      agg.revenue += Number(sale.unitPrice || 0) * Number(sale.quantity || 0);
      soldMap.set(key, agg);
    }

    // 5. Construction du résultat par facture
    const result = invoices.map(inv => {
      const invItems = itemsByInvoice.get(inv.id) || [];
      let totalRevenue = 0;
      let totalCost = 0;
      let totalProductCost = 0;
      let totalDtfCost = 0;
      let totalLaborCost = 0;
      const clothingQuantity = invItems.filter(it => isClothingCategory(it.category))
        .reduce((sum, it) => sum + Number(it.quantity || 0), 0);
      const dtfCost = invItems.filter(it => isDtfCategory(it.category))
        .reduce((sum, it) => sum + Number(it.totalCost || 0), 0);
      const quantityByVariant = new Map<string, number>();
      for (const item of invItems) {
        if (isDtfCategory(item.category)) continue;
        quantityByVariant.set(item.variantId, (quantityByVariant.get(item.variantId) || 0) + Number(item.quantity || 0));
      }
      const rows = invItems.map(it => {
        const key = `${inv.id}:${it.variantId}`;
        const sold = soldMap.get(key) || { qty: 0, revenue: 0 };
        const variantQuantity = quantityByVariant.get(it.variantId) || 0;
        const share = !isDtfCategory(it.category) && variantQuantity > 0 ? Number(it.quantity || 0) / variantQuantity : 0;
        const quantitySold = sold.qty * share;
        const revenue = sold.revenue * share;
        const productCost = quantitySold * Number(it.unitCost || 0);
        const dtfUsedCost = isClothingCategory(it.category) && clothingQuantity > 0
          ? quantitySold * dtfCost / clothingQuantity : 0;
        const laborCost = isClothingCategory(it.category) ? quantitySold * Number(inv.laborUnitPrice || 0) : 0;
        const cost = productCost + dtfUsedCost + laborCost;
        const profit = revenue - cost;
        const unitRevenue = quantitySold > 0 ? revenue / quantitySold : 0;
        totalRevenue += revenue;
        totalProductCost += productCost;
        totalDtfCost += dtfUsedCost;
        totalLaborCost += laborCost;
        totalCost += cost;
        return {
          itemId: it.id,
          productName: it.productName,
          variantSize: it.variantSize,
          description: it.description,
          quantityEntered: Number(it.quantity || 0),
          quantitySold,
          unitCost: Number(it.unitCost || 0),
          unitRevenue,
          productCost,
          dtfUsedCost,
          laborCost,
          cost,
          revenue,
          profit,
        };
      });
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        supplier: inv.supplier,
        invoiceDate: inv.invoiceDate,
        createdAt: inv.createdAt,
        paidAmount: Number(inv.paidAmount || 0),
        rows,
        totalRevenue,
        totalProductCost,
        totalDtfCost,
        totalLaborCost,
        totalCost,
        profit: totalRevenue - totalCost,
      };
    });

    return NextResponse.json({ success: true, invoices: result });
  } catch (error) {
    console.error('Erreur API profit par facture:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
