import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

type OfferItemInput = {
  productId: string;
  variantId: string;
  quantity: number;
};

async function getInvoiceRemainingQuantity(
  db: Awaited<ReturnType<typeof getDb>>,
  invoiceId: string,
  productId: string,
  variantId: string,
): Promise<number> {
  const row = await db.prepare(
    `SELECT COALESCE(SUM(pii.quantity), 0) as purchasedQuantity,
       COALESCE((
         SELECT SUM(oi.quantity)
         FROM order_items oi
         JOIN orders o ON o.id = oi.orderId
         WHERE oi.invoiceId = ? AND oi.productId = ? AND oi.variantId = ? AND o.status != 'cancelled'
       ), 0) as allocatedQuantity
     FROM purchase_invoice_items pii
     WHERE pii.invoiceId = ? AND pii.productId = ? AND pii.variantId = ?`
  ).get(invoiceId, productId, variantId, invoiceId, productId, variantId) as {
    purchasedQuantity: number;
    allocatedQuantity: number;
  };
  return Math.max(0, Number(row.purchasedQuantity || 0) - Number(row.allocatedQuantity || 0));
}

function generateOfferCode() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const shortId = uuidv4().slice(0, 6).toUpperCase();
  return `OFF-${y}${m}${d}-${shortId}`;
}

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId') || '';
    const mode = searchParams.get('mode') || 'offers';

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    if (mode === 'articles') {
      const products = await db.prepare(
        `SELECT p.*
         FROM products p
         WHERE p.userId = ? AND p.isActive = 1 AND COALESCE(p.isSpecialOffer, 0) = 0
         ORDER BY p.name ASC`
      ).all(userId) as Array<Record<string, unknown>>;

      if (products.length === 0) {
        return NextResponse.json({ products: [] });
      }

      const productIds = products.map((product) => product.id as string);
      const placeholders = productIds.map(() => '?').join(',');
      const variants = await db.prepare(
        `SELECT * FROM product_variants WHERE productId IN (${placeholders}) ORDER BY size ASC, color ASC`
      ).all(...productIds) as Array<Record<string, unknown>>;

      const variantsByProduct = new Map<string, Array<Record<string, unknown>>>();
      for (const variant of variants) {
        const productId = variant.productId as string;
        if (!variantsByProduct.has(productId)) {
          variantsByProduct.set(productId, []);
        }
        variantsByProduct.get(productId)?.push(variant);
      }

      const hydrated = products.map((product) => ({
        ...product,
        variants: variantsByProduct.get(product.id as string) || [],
      }));

      return NextResponse.json({ products: hydrated });
    }

    const offers = await db.prepare(
      `SELECT so.*, p.code as offerCode, p.name as offerProductName, pv.stock as offerStock
       FROM special_offers so
       JOIN products p ON p.id = so.productId
       JOIN product_variants pv ON pv.id = so.variantId
       WHERE so.userId = ?
       ORDER BY so.createdAt DESC`
    ).all(userId) as Array<Record<string, unknown>>;

    const offerIds = offers.map((offer) => offer.id as string);
    if (offerIds.length === 0) {
      return NextResponse.json({ offers: [] });
    }

    const placeholders = offerIds.map(() => '?').join(',');
    const items = await db.prepare(
      `SELECT * FROM special_offer_items WHERE offerId IN (${placeholders}) ORDER BY rowid ASC`
    ).all(...offerIds) as Array<Record<string, unknown>>;

    const itemsByOfferId = new Map<string, Array<Record<string, unknown>>>();
    for (const item of items) {
      const offerId = item.offerId as string;
      if (!itemsByOfferId.has(offerId)) {
        itemsByOfferId.set(offerId, []);
      }
      itemsByOfferId.get(offerId)?.push(item);
    }

    const hydratedOffers = await Promise.all(offers.map(async (offer) => {
      const details = itemsByOfferId.get(offer.id as string) || [];
      const bundleQuantity = details.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
      const quantityByVariant = new Map<string, number>();
      for (const row of details) {
        const variantId = String(row.variantId || '');
        quantityByVariant.set(variantId, (quantityByVariant.get(variantId) || 0) + Number(row.quantity || 0));
      }
      const availableQuantities = await Promise.all(Array.from(quantityByVariant.entries()).map(async ([variantId, quantity]) => {
        const variant = await db.prepare('SELECT stock FROM product_variants WHERE id = ?').get(variantId) as { stock: number } | undefined;
        return Math.floor(Math.max(0, Number(variant?.stock || 0)) / Math.max(1, quantity));
      }));
      const invoiceAvailability = await Promise.all(Array.from(quantityByVariant.entries()).map(async ([variantId, quantity]) => {
        const compositionItem = details.find((row) => row.variantId === variantId);
        return getInvoiceRemainingQuantity(
          db,
          String(offer.sourceInvoiceId || ''),
          String(compositionItem?.productId || ''),
          variantId,
        ).then((remaining) => Math.floor(remaining / Math.max(1, quantity)));
      }));
      const availableQuantity = Math.min(
        availableQuantities.length ? Math.min(...availableQuantities) : 0,
        invoiceAvailability.length ? Math.min(...invoiceAvailability) : 0,
        Math.max(0, Number(offer.offerStock || 0)),
      );
      return {
        ...offer,
        bundleQuantity,
        availableQuantity,
        items: details,
      };
    }));

    return NextResponse.json({ offers: hydratedOffers });
  } catch (error) {
    console.error('Get special offers error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const userId = body.userId || '';
    const username = body.username || '';
    const sourceInvoiceId = String(body.sourceInvoiceId || '').trim();
    const offerName = String(body.offerName || '').trim();
    const offerCategory = String(body.offerCategory || 'Offres spéciales').trim();
    const discountAmount = Number(body.discountAmount || 0);
    const inputItems = Array.isArray(body.items) ? (body.items as OfferItemInput[]) : [];

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }
    if (!sourceInvoiceId) {
      return NextResponse.json({ error: 'Facture source requise' }, { status: 400 });
    }
    const sourceInvoice = await db.prepare(
      'SELECT id FROM purchase_invoices WHERE id = ? AND userId = ?'
    ).get(sourceInvoiceId, userId);
    if (!sourceInvoice) {
      return NextResponse.json({ error: 'Facture source introuvable' }, { status: 404 });
    }
    if (!offerName) {
      return NextResponse.json({ error: "Nom de l'offre requis" }, { status: 400 });
    }
    if (inputItems.length === 0) {
      return NextResponse.json({ error: 'Ajoutez au moins un article' }, { status: 400 });
    }

    const itemDetails: Array<{
      id: string;
      productId: string;
      productName: string;
      variantId: string;
      variantSize: string;
      variantColor: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
    }> = [];

    let subtotalAmount = 0;
    for (const item of inputItems) {
      if (!item.productId || !item.variantId || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0) {
        return NextResponse.json({ error: 'Article ou quantité invalide' }, { status: 400 });
      }
      const variant = await db.prepare(
        `SELECT pv.*, p.name as productName, p.userId as productUserId, p.category as productCategory, COALESCE(p.isSpecialOffer, 0) as isSpecialOffer
         FROM product_variants pv
         JOIN products p ON p.id = pv.productId
         WHERE pv.id = ? AND pv.productId = ?`
      ).get(item.variantId, item.productId) as
        | {
            id: string;
            productId: string;
            size: string;
            color: string;
            price: number;
            stock: number;
            productName: string;
            productUserId: string;
            productCategory: string;
            isSpecialOffer: number;
          }
        | undefined;

      if (!variant || variant.productUserId !== userId || variant.isSpecialOffer === 1 || variant.productCategory?.trim().toLowerCase() === 'print dtf') {
        return NextResponse.json({ error: 'Un article ne fait pas partie de cette facture ou ne peut pas être vendu' }, { status: 400 });
      }
      const invoiceItem = await db.prepare(
        'SELECT id FROM purchase_invoice_items WHERE invoiceId = ? AND variantId = ? AND productId = ?'
      ).get(sourceInvoiceId, variant.id, variant.productId);
      if (!invoiceItem) {
        return NextResponse.json({ error: 'Un article sélectionné ne figure pas dans la facture source' }, { status: 400 });
      }

      const quantity = Number(item.quantity);
      const unitPrice = Number(variant.price || 0);
      const totalPrice = unitPrice * quantity;
      subtotalAmount += totalPrice;

      itemDetails.push({
        id: uuidv4(),
        productId: variant.productId,
        productName: variant.productName,
        variantId: variant.id,
        variantSize: variant.size || '',
        variantColor: variant.color || '',
        quantity,
        unitPrice,
        totalPrice,
      });
    }

    const requiredByVariant = new Map<string, number>();
    for (const item of itemDetails) {
      requiredByVariant.set(item.variantId, (requiredByVariant.get(item.variantId) || 0) + item.quantity);
    }
    let stockQuantity = Number.POSITIVE_INFINITY;
    for (const [variantId, quantity] of requiredByVariant) {
      const variant = await db.prepare(
        'SELECT stock FROM product_variants WHERE id = ?'
      ).get(variantId) as { stock: number } | undefined;
      if (!variant || Number(variant.stock || 0) < quantity) {
        return NextResponse.json({ error: 'Stock insuffisant pour composer cette offre' }, { status: 400 });
      }
      const compositionItem = itemDetails.find((item) => item.variantId === variantId);
      const invoiceRemaining = await getInvoiceRemainingQuantity(
        db,
        sourceInvoiceId,
        String(compositionItem?.productId || ''),
        variantId,
      );
      if (invoiceRemaining < quantity) {
        return NextResponse.json({ error: 'La quantité de cet article dépasse le stock restant de la facture source' }, { status: 400 });
      }
      stockQuantity = Math.min(stockQuantity, Math.floor(Number(variant.stock || 0) / quantity), Math.floor(invoiceRemaining / quantity));
    }

    if (itemDetails.length === 0) {
      return NextResponse.json({ error: 'Aucun article valide dans la facture sélectionnée' }, { status: 400 });
    }
    if (stockQuantity < 1) {
      return NextResponse.json({ error: 'Stock insuffisant pour composer cette offre' }, { status: 400 });
    }
    if (!Number.isFinite(discountAmount) || discountAmount < 0) {
      return NextResponse.json({ error: 'La remise ne peut pas être négative' }, { status: 400 });
    }
    if (discountAmount > subtotalAmount) {
      return NextResponse.json({ error: 'La remise dépasse le total des articles' }, { status: 400 });
    }

    const finalAmount = subtotalAmount - discountAmount;
    const now = new Date().toISOString();
    const offerId = uuidv4();
    const offerProductId = uuidv4();
    const offerVariantId = uuidv4();
    const offerCode = generateOfferCode();

    const transaction = db.transaction(async () => {
      await db.prepare(
        `INSERT INTO products (id, userId, code, name, description, category, unit, imageUrl, isActive, isSpecialOffer, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        offerProductId,
        userId,
        offerCode,
        offerName,
        `Offre spéciale: ${offerName}`,
        offerCategory,
        'offre',
        '',
        1,
        1,
        now,
        now
      );

      await db.prepare(
        `INSERT INTO product_variants (id, productId, size, color, price, stock, sku)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        offerVariantId,
        offerProductId,
        'Pack',
        '',
        finalAmount,
        stockQuantity,
        `${offerCode}-PACK`
      );

      await db.prepare(
        `INSERT INTO special_offers (id, userId, productId, variantId, name, sourceInvoiceId, subtotalAmount, discountAmount, finalAmount, createdBy, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        offerId,
        userId,
        offerProductId,
        offerVariantId,
        offerName,
        sourceInvoiceId,
        subtotalAmount,
        discountAmount,
        finalAmount,
        username,
        now,
        now
      );

      const insertOfferItem = db.prepare(
        `INSERT INTO special_offer_items (id, offerId, productId, productName, variantId, variantSize, variantColor, quantity, unitPrice, totalPrice)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of itemDetails) {
        await insertOfferItem.run(
          item.id,
          offerId,
          item.productId,
          item.productName,
          item.variantId,
          item.variantSize,
          item.variantColor,
          item.quantity,
          item.unitPrice,
          item.totalPrice
        );
      }

      await db.prepare(
        `INSERT INTO stock_movements (id, userId, productId, variantId, productCode, productName, unit, size, quantity, movementType, reason, createdBy, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuidv4(),
        userId,
        offerProductId,
        offerVariantId,
        offerCode,
        offerName,
        'offre',
        'Pack',
        stockQuantity,
        'in',
        'Création offre spéciale',
        username,
        now
      );

      await db.prepare(
        'INSERT INTO activity_logs (id, userId, username, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(
        uuidv4(),
        userId,
        username,
        'create',
        'special_offer',
        offerId,
        `Offre spéciale créée: ${offerName} (${finalAmount.toLocaleString('fr-FR')} MGA)`
      );
    });

    await transaction();

    return NextResponse.json(
      {
        id: offerId,
        productId: offerProductId,
        variantId: offerVariantId,
        sourceInvoiceId,
        offerName,
        offerCode,
        subtotalAmount,
        discountAmount,
        finalAmount,
        availableQuantity: stockQuantity,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Create special offer error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
