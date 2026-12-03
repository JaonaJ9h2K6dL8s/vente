import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const searchParams = request.nextUrl.searchParams;
    const userId = searchParams.get('userId');
    const dateFrom = searchParams.get('dateFrom') || '';
    const dateTo = searchParams.get('dateTo') || '';
    const invoiceNumber = (searchParams.get('invoiceNumber') || '').trim();
    const invoiceId = (searchParams.get('invoiceId') || '').trim();

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    const invoiceFilter = [
      dateFrom ? `AND pinv.invoiceDate >= ?` : '',
      dateTo ? `AND pinv.invoiceDate <= ?` : '',
      invoiceNumber ? `AND pinv.invoiceNumber LIKE ?` : '',
      invoiceId ? `AND pinv.id = ?` : '',
    ].filter(Boolean).join(' ');

    // Quand une facture est sélectionnée, les ventes/attentes sont rattachées
    // aux articles taggés avec cette facture (order_items.invoiceId).
    const soldFilter = invoiceId ? `AND oi.invoiceId = ?` : '';
    const soldParams: string[] = invoiceId ? [invoiceId] : [];

    const statsQuery = `
      SELECT
        p.id as productId,
        p.name as productName,
        v.id as variantId,
        v.size as variantSize,
        v.color as variantColor,
        v.sku as variantCodes,
        v.stock as currentStock,
        v.price as currentPrice,
        v.purchasePrice,
        (
          SELECT COALESCE(SUM(pii.quantity), 0)
          FROM purchase_invoice_items pii
          JOIN purchase_invoices pinv ON pinv.id = pii.invoiceId
          WHERE pii.variantId = v.id AND pinv.userId = ?
            ${invoiceFilter}
        ) as purchasedQuantity,
        (
          SELECT COALESCE(SUM(pii.quantity * pii.unitCost), 0)
          FROM purchase_invoice_items pii
          JOIN purchase_invoices pinv ON pinv.id = pii.invoiceId
          WHERE pii.variantId = v.id AND pinv.userId = ?
            ${invoiceFilter}
        ) as purchasedValue,
        (
          SELECT COALESCE(SUM(oi.quantity), 0)
          FROM order_items oi
          JOIN orders o ON o.id = oi.orderId
          WHERE oi.variantId = v.id AND o.status IN ('delivered', 'paid', 'pending')
            ${soldFilter}
        ) as soldQuantity,
        (
          SELECT COALESCE(SUM(oi.quantity * oi.unitPrice), 0)
          FROM order_items oi
          JOIN orders o ON o.id = oi.orderId
          WHERE oi.variantId = v.id AND o.status IN ('delivered', 'paid', 'pending')
            ${soldFilter}
        ) as soldValue,
        (
          SELECT GROUP_CONCAT(oi.variantSize, '||')
          FROM order_items oi
          JOIN orders o ON o.id = oi.orderId
          WHERE oi.variantId = v.id AND o.status IN ('delivered', 'paid', 'pending')
            ${soldFilter}
        ) as soldDetails,
        (
          SELECT COALESCE(SUM(oi.quantity), 0)
          FROM order_items oi
          JOIN orders o ON o.id = oi.orderId
          WHERE oi.variantId = v.id AND o.status IN ('pending_unpaid', 'shipping')
            ${soldFilter}
        ) as pendingQuantity,
        (
          SELECT COALESCE(SUM(oi.quantity * oi.unitPrice), 0)
          FROM order_items oi
          JOIN orders o ON o.id = oi.orderId
          WHERE oi.variantId = v.id AND o.status IN ('pending_unpaid', 'shipping')
            ${soldFilter}
        ) as pendingValue,
        (
          SELECT GROUP_CONCAT(oi.variantSize, '||')
          FROM order_items oi
          JOIN orders o ON o.id = oi.orderId
          WHERE oi.variantId = v.id AND o.status IN ('pending_unpaid', 'shipping')
            ${soldFilter}
        ) as pendingDetails,
        (
          SELECT COALESCE(SUM(oi.quantity), 0)
          FROM order_items oi
          JOIN orders o ON o.id = oi.orderId
          WHERE oi.variantId = v.id AND o.status = 'confirmed'
            ${soldFilter}
        ) as confirmedQuantity,
        (
          SELECT COALESCE(SUM(oi.quantity * oi.unitPrice), 0)
          FROM order_items oi
          JOIN orders o ON o.id = oi.orderId
          WHERE oi.variantId = v.id AND o.status = 'confirmed'
            ${soldFilter}
        ) as confirmedValue
      FROM products p
      JOIN product_variants v ON v.productId = p.id
      WHERE p.userId = ? AND p.isActive = 1
      ORDER BY p.name ASC, v.size ASC, v.color ASC
    `;

    // Les deux sous-requêtes d'achat consomment chacune le même jeu de paramètres ;
    // les 8 sous-requêtes de vente consomment chacune le filtre facture (soldParams).
    const purchaseParams: string[] = [userId];
    if (dateFrom) purchaseParams.push(dateFrom);
    if (dateTo) purchaseParams.push(dateTo);
    if (invoiceNumber) purchaseParams.push(`%${invoiceNumber}%`);
    if (invoiceId) purchaseParams.push(invoiceId);
    const rawStats = await db.prepare(statsQuery).all(
      ...purchaseParams,
      ...purchaseParams,
      ...soldParams, ...soldParams, ...soldParams, ...soldParams,
      ...soldParams, ...soldParams, ...soldParams, ...soldParams,
      userId
    ) as any[];

    // Grouper par produit
    const productsMap = new Map<string, any>();
    const hasInvoiceFilter = Boolean(invoiceId);

    for (const row of rawStats) {
      // Quantité initiale : basée sur les factures d'achat (si elles existent),
      // sinon fallback sur les codes d'importation (sku)
      let initialQuantity = 0;
      if (Number(row.purchasedQuantity) > 0) {
        initialQuantity = Number(row.purchasedQuantity);
      } else if (hasInvoiceFilter) {
        // Facture sélectionnée : pas de fallback (ni codes sku, ni stock actuel)
        // pour ne pas mélanger les produits d'autres factures.
        initialQuantity = 0;
      } else if (row.variantCodes) {
        if (row.variantCodes.includes('|')) {
          initialQuantity = row.variantCodes.split('|').filter((c: string) => c.trim().length > 0).length;
        } else if (row.variantCodes.includes(',')) {
          // Si le code contient une virgule mais pas de pipe, c'est peut-être une liste de codes
          // Sauf si c'est un ensemble genre "AA-005(Noir),AB-015(Noir)" qui n'a pas d'espace après la virgule.
          if (row.variantCodes.includes(', ')) {
            initialQuantity = row.variantCodes.split(', ').filter((c: string) => c.trim().length > 0).length;
          } else {
             // Si c'est juste "CodeA,CodeB" sans espace, on considère ça comme 1 code (comme les ensembles)
             initialQuantity = 1;
          }
        } else {
          initialQuantity = 1;
        }
      } else {
        // Fallback (aligné sur la logique Produits par facture : tout ce qui n'est
        // pas encore sorti du stock — vendu/attente/confirmé — reste de l'initial)
        initialQuantity = row.currentStock + row.soldQuantity + row.pendingQuantity + Number(row.confirmedQuantity);
      }

      // Si par hasard le calcul donne 0 alors qu'il y a du stock
      if (initialQuantity === 0 && !hasInvoiceFilter) {
        initialQuantity = row.currentStock + row.soldQuantity + row.pendingQuantity + Number(row.confirmedQuantity);
      }

      // Facture sélectionnée : ignorer les articles qui ne sont ni achetés,
      // ni vendus, ni en attente, ni confirmés via cette facture.
      if (hasInvoiceFilter
        && initialQuantity === 0
        && Number(row.soldQuantity) === 0
        && Number(row.pendingQuantity) === 0
        && Number(row.confirmedQuantity) === 0) {
        continue;
      }

      const initialPurchaseValue = Number(row.purchasedValue) > 0
        ? Number(row.purchasedValue)
        : initialQuantity * row.purchasePrice;
      const initialResaleValue = initialQuantity * row.currentPrice;
      const currentStockValue = row.currentStock * row.currentPrice;
      const currentStockPurchaseValue = row.currentStock * row.purchasePrice;
      // Non vendu = stock physique + commandes Confirmées et En attente non payer
      const notSoldQuantity = Number(row.currentStock) + Number(row.pendingQuantity) + Number(row.confirmedQuantity);
      const notSoldValue = currentStockValue + Number(row.pendingValue) + Number(row.confirmedValue);

      if (!productsMap.has(row.productId)) {
        productsMap.set(row.productId, {
          productId: row.productId,
          productName: row.productName,
          initialQuantity: 0,
          initialPurchaseValue: 0,
          initialResaleValue: 0,
          currentStock: 0,
          currentStockValue: 0,
          currentStockPurchaseValue: 0,
          soldQuantity: 0,
          soldValue: 0,
          pendingQuantity: 0,
          pendingValue: 0,
          confirmedQuantity: 0,
          confirmedValue: 0,
          notSoldQuantity: 0,
          notSoldValue: 0,
          variants: []
        });
      }
      
      const p = productsMap.get(row.productId);
      p.initialQuantity += initialQuantity;
      p.initialPurchaseValue += initialPurchaseValue;
      p.initialResaleValue += initialResaleValue;
      p.currentStock += row.currentStock;
      p.currentStockValue += currentStockValue;
      p.currentStockPurchaseValue += currentStockPurchaseValue;
      p.soldQuantity += row.soldQuantity;
      p.soldValue += row.soldValue;
      p.pendingQuantity += row.pendingQuantity;
      p.pendingValue += row.pendingValue;
      p.confirmedQuantity += Number(row.confirmedQuantity || 0);
      p.confirmedValue += Number(row.confirmedValue || 0);
      p.notSoldQuantity += notSoldQuantity;
      p.notSoldValue += notSoldValue;
      
      // Extract codes from soldDetails and pendingDetails
      const extractCodes = (detailsStr: string) => {
        if (!detailsStr) return [];
        const parts = detailsStr.split('||');
        const codes = [];
        for (const part of parts) {
          // 1. Essayer d'extraire via le pattern (Code: ...)
          const match = part.match(/\(Code:\s*(.*)\)/);
          if (match && match[1]) {
            codes.push(match[1].trim());
          } else {
            // 2. Si pas de pattern, peut-être que le champ size entier est le code
            // On vérifie si ce "size" ressemble à un de nos codes connus (on verra au frontend)
            // Pour l'instant on ne l'ajoute pas aux codes pour éviter les faux positifs (comme "XXL")
          }
        }
        return codes;
      };

      p.variants.push({
        variantId: row.variantId,
        variantSize: row.variantSize,
        variantColor: row.variantColor,
        variantCodes: row.variantCodes,
        initialQuantity: initialQuantity,
        initialPurchaseValue: initialPurchaseValue,
        initialResaleValue: initialResaleValue,
        currentStock: row.currentStock,
        currentStockValue: currentStockValue,
        currentStockPurchaseValue: currentStockPurchaseValue,
        soldQuantity: row.soldQuantity,
        soldValue: row.soldValue,
        soldCodes: extractCodes(row.soldDetails),
        pendingQuantity: row.pendingQuantity,
        pendingValue: row.pendingValue,
        pendingCodes: extractCodes(row.pendingDetails),
        confirmedQuantity: Number(row.confirmedQuantity || 0),
        confirmedValue: Number(row.confirmedValue || 0),
        notSoldQuantity: notSoldQuantity,
        notSoldValue: notSoldValue
      });
    }

    const stats = Array.from(productsMap.values());

    return NextResponse.json({ stats });
  } catch (error: any) {
    console.error('Erreur get stock statistics:', error);
    return NextResponse.json({ error: 'Erreur lors du chargement des statistiques' }, { status: 500 });
  }
}
