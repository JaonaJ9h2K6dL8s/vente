import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';

// Contrôle de cohérence : détecte les failles qui risquent de fausser
// les calculs de stock et de statistiques.
export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const userId = request.nextUrl.searchParams.get('userId');
    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    const issues: Array<{
      severity: 'error' | 'warning' | 'info';
      code: string;
      title: string;
      details: string[];
    }> = [];

    // 1. Commandes annulées : le stock doit avoir été restitué.
    //   attendu = acheté (factures) - vendu - attente - confirmé (hors annulées)
    const cancelledOrders = await db.prepare(
      `SELECT o.id, o.orderNumber, o.clientName, o.updatedAt
       FROM orders o WHERE o.userId = ? AND o.status = 'cancelled'
       ORDER BY o.updatedAt DESC`
    ).all(userId) as Array<{ id: string; orderNumber: string; clientName: string; updatedAt: string }>;

    if (cancelledOrders.length > 0) {
      const details: string[] = [];
      for (const o of cancelledOrders) {
        const items = await db.prepare(
          `SELECT oi.productName, oi.quantity, v.stock currentStock,
             (SELECT COALESCE(SUM(pii.quantity),0) FROM purchase_invoice_items pii WHERE pii.variantId = oi.variantId) purchased,
             (SELECT COALESCE(SUM(x.quantity),0) FROM order_items x JOIN orders ox ON ox.id = x.orderId
               WHERE x.variantId = oi.variantId AND ox.status IN ('delivered','paid','pending','pending_unpaid','shipping','confirmed')) consumed
           FROM order_items oi LEFT JOIN product_variants v ON v.id = oi.variantId
           WHERE oi.orderId = ?`
        ).all(o.id) as Array<{ productName: string; quantity: number; currentStock: number | null; purchased: number; consumed: number }>;

        for (const it of items) {
          if (it.currentStock === null || it.purchased <= 0) continue; // pas de référence d'achat fiable
          const expected = it.purchased - it.consumed;
          if (it.currentStock !== expected) {
            details.push(
              `${o.orderNumber} (${o.clientName.trim()}) — ${it.productName} : stock actuel ${it.currentStock}, attendu ${expected} (écart ${it.currentStock - expected > 0 ? '+' : ''}${it.currentStock - expected})`
            );
          }
        }
      }
      issues.push({
        severity: details.length > 0 ? 'error' : 'info',
        code: 'CANCELLED_STOCK',
        title: details.length > 0
          ? `${details.length} article(s) de commandes annulées avec un stock incohérent`
          : `${cancelledOrders.length} commande(s) annulée(s) — stock cohérent`,
        details: details.length > 0 ? details : cancelledOrders.map(o => `${o.orderNumber} — ${o.clientName.trim()} (annulée le ${(o.updatedAt || '').slice(0, 16).replace('T', ' ')})`),
      });
    }

    // 2. Ventes rattachées à aucune facture d'achat (risque d'écart entre
    //    "Statistiques détaillées" et "Produits par facture").
    const untagged = await db.prepare(
      `SELECT oi.productName, SUM(oi.quantity) qty, SUM(oi.totalPrice) value
       FROM order_items oi
       JOIN orders o ON o.id = oi.orderId
       WHERE o.userId = ? AND o.status != 'cancelled'
         AND (oi.invoiceId IS NULL OR oi.invoiceId = '')
       GROUP BY oi.productName
       ORDER BY qty DESC`
    ).all(userId) as Array<{ productName: string; qty: number; value: number }>;

    if (untagged.length > 0) {
      issues.push({
        severity: 'warning',
        code: 'UNTAGGED_SALES',
        title: `${untagged.length} produit(s) vendu(s) sans facture d'achat rattachée`,
        details: untagged.map(u =>
          `${u.productName} : ${u.qty} article(s) — ${Number(u.value || 0).toLocaleString('fr-FR')} MGA non comptés dans « Produits par facture »`
        ),
      });
    }

    // 3. Stock négatif (impossible physiquement).
    const negative = await db.prepare(
      `SELECT p.name, v.size, v.color, v.stock
       FROM product_variants v JOIN products p ON p.id = v.productId
       WHERE p.userId = ? AND v.stock < 0`
    ).all(userId) as Array<{ name: string; size: string; color: string; stock: number }>;

    if (negative.length > 0) {
      issues.push({
        severity: 'error',
        code: 'NEGATIVE_STOCK',
        title: `${negative.length} variante(s) avec un stock négatif`,
        details: negative.map(n => `${n.name} (${n.size || '-'} ${n.color || '-'}) : ${n.stock}`),
      });
    }

    // 4. Écart général stock attendu vs stock réel (toutes variantes avec achats).
    const mismatches = await db.prepare(
      `SELECT p.name productName, v.size, v.color, v.stock currentStock,
         (SELECT COALESCE(SUM(pii.quantity),0) FROM purchase_invoice_items pii WHERE pii.variantId = v.id) purchased,
         (SELECT COALESCE(SUM(x.quantity),0) FROM order_items x JOIN orders ox ON ox.id = x.orderId
           WHERE x.variantId = v.id AND ox.status IN ('delivered','paid','pending','pending_unpaid','shipping','confirmed')) consumed
       FROM product_variants v JOIN products p ON p.id = v.productId
       WHERE p.userId = ? AND p.isActive = 1`
    ).all(userId) as Array<{ productName: string; size: string; color: string; currentStock: number; purchased: number; consumed: number }>;

    const mismatchDetails = mismatches
      .filter(m => m.purchased > 0 && m.currentStock !== m.purchased - m.consumed)
      .map(m => `${m.productName} (${m.size || '-'}) : stock actuel ${m.currentStock}, attendu ${m.purchased - m.consumed} (écart ${m.currentStock - (m.purchased - m.consumed) > 0 ? '+' : ''}${m.currentStock - (m.purchased - m.consumed)})`);

    issues.push({
      severity: mismatchDetails.length > 0 ? 'warning' : 'info',
      code: 'STOCK_MISMATCH',
      title: mismatchDetails.length > 0
        ? `${mismatchDetails.length} variante(s) où stock ≠ acheté − vendu − attente − confirmé`
        : 'Aucun écart : stock = acheté − vendu − attente − confirmé sur toutes les variantes suivies',
      details: mismatchDetails.length > 0 ? mismatchDetails : ['Tous les calculs de stock sont cohérents avec les factures d\'achat.'],
    });

    const errorCount = issues.filter(i => i.severity === 'error').length;
    const warningCount = issues.filter(i => i.severity === 'warning').length;

    return NextResponse.json({
      issues,
      summary: {
        total: issues.length,
        errors: errorCount,
        warnings: warningCount,
        healthy: errorCount === 0 && warningCount === 0,
      },
    });
  } catch (error: any) {
    console.error('Erreur audit stock:', error);
    return NextResponse.json({ error: 'Erreur lors du contrôle de cohérence' }, { status: 500 });
  }
}
