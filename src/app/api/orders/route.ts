import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

// Generate a readable order number like CMD-20260215-0042
async function generateOrderNumber(db: Awaited<ReturnType<typeof getDb>>, userId: string): Promise<string> {
  const today = new Date();
  const dateStr = today.toISOString().split('T')[0].replace(/-/g, '');
  const countToday = (await db.prepare(
    `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND date(createdAt) = date(?)`
  ).get(userId, today.toISOString())) as { count: number };
  const seq = String(countToday.count + 1).padStart(4, '0');
  return `CMD-${dateStr}-${seq}`;
}


export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search') || '';
    const status = searchParams.get('status') || '';
    const type = searchParams.get('type') || ''; // 'live' or 'manual'
    const dateFrom = searchParams.get('dateFrom') || '';
    const dateTo = searchParams.get('dateTo') || '';
    const deliveryDateFrom = searchParams.get('deliveryDateFrom') || '';
    const deliveryDateTo = searchParams.get('deliveryDateTo') || '';
    const deliveryDateExact = searchParams.get('deliveryDate') || '';
    const deliveryPerson = searchParams.get('deliveryPerson') || '';
    const paymentMethod = searchParams.get('paymentMethod') || '';
    const liveSessionId = searchParams.get('liveSessionId') || '';
    const userId = searchParams.get('userId') || '';
    const pageRaw = parseInt(searchParams.get('page') || '1');
    const limitRaw = parseInt(searchParams.get('limit') || '50');
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 500) : 50;
    const offset = (page - 1) * limit;

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    // Stats endpoint
    if (searchParams.get('stats') === 'true') {
      const stats = db.transaction(async () => {
        // Base stats (global)
        const totalOrders = (await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ?`
        ).get(userId)) as { count: number };
        const totalRevenue = (await db.prepare(
          `SELECT COALESCE(SUM(totalAmount), 0) as total FROM orders WHERE userId = ? AND status != 'cancelled'`
        ).get(userId)) as { total: number };
        const pendingOrders = (await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status = 'pending'`
        ).get(userId)) as { count: number };
        const pendingRevenue = (await db.prepare(
          `SELECT COALESCE(SUM(totalAmount), 0) as total FROM orders WHERE userId = ? AND status = 'pending'`
        ).get(userId)) as { total: number };
        const confirmedOrders = (await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status = 'confirmed'`
        ).get(userId)) as { count: number };
        const deliveredOrders = (await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status = 'delivered'`
        ).get(userId)) as { count: number };
        const deliveredRevenue = (await db.prepare(
          `SELECT COALESCE(SUM(totalAmount), 0) as total FROM orders WHERE userId = ? AND status = 'delivered'`
        ).get(userId)) as { total: number };
        const cancelledOrders = (await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status = 'cancelled'`
        ).get(userId)) as { count: number };
        const todayOrders = (await db.prepare(
          `SELECT COUNT(*) as count, COALESCE(SUM(totalAmount), 0) as revenue FROM orders WHERE userId = ? AND date(createdAt) = date('now') AND status != 'cancelled'`
        ).get(userId)) as { count: number; revenue: number };
        const todayDeliveries = (await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND date(deliveryDate) = date('now') AND status != 'cancelled' AND status != 'delivered'`
        ).get(userId)) as { count: number };
        const upcomingDeliveries = (await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND date(deliveryDate) >= date('now') AND status != 'cancelled' AND status != 'delivered'`
        ).get(userId)) as { count: number };
        const overdueDeliveries = (await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND deliveryDate IS NOT NULL AND date(deliveryDate) < date('now') AND status != 'cancelled' AND status != 'delivered'`
        ).get(userId)) as { count: number };

        // Filtered stats (products sold)
        let productSoldQuery = `
          SELECT COALESCE(SUM(
            CASE
              WHEN so.id IS NOT NULL THEN oi.quantity * COALESCE((
                SELECT SUM(soi.quantity)
                FROM special_offer_items soi
                WHERE soi.offerId = so.id
              ), 1)
              ELSE oi.quantity
            END
          ), 0) as total
          FROM order_items oi
          JOIN orders o ON oi.orderId = o.id
          LEFT JOIN special_offers so ON so.productId = oi.productId AND so.userId = o.userId
          WHERE o.userId = ? AND o.status != 'cancelled'
        `;
        const productSoldParams: (string | number)[] = [userId];

        if (dateFrom) {
          productSoldQuery += ' AND date(o.createdAt) >= date(?)';
          productSoldParams.push(dateFrom);
        }
        if (dateTo) {
          productSoldQuery += ' AND date(o.createdAt) <= date(?)';
          productSoldParams.push(dateTo);
        }

        const totalProductsSold = (await db.prepare(productSoldQuery).get(...productSoldParams)) as { total: number };

        return {
          totalOrders: totalOrders.count,
          totalRevenue: totalRevenue.total,
          pendingOrders: pendingOrders.count,
          pendingRevenue: pendingRevenue.total,
          confirmedOrders: confirmedOrders.count,
          deliveredOrders: deliveredOrders.count,
          deliveredRevenue: deliveredRevenue.total,
          cancelledOrders: cancelledOrders.count,
          todayOrders: todayOrders.count,
          todayRevenue: todayOrders.revenue,
          todayDeliveries: todayDeliveries.count,
          upcomingDeliveries: upcomingDeliveries.count,
          overdueDeliveries: overdueDeliveries.count,
          totalProductsSold: totalProductsSold.total,
        };
      })();
      return NextResponse.json(await stats);
    }

    if (searchParams.get('mergeLive') === 'true') {
      const now = new Date().toISOString();
      const mergeLiveOrders = db.transaction(async () => {
        const groups = (await db.prepare(
          `SELECT LOWER(clientName) as clientKey, liveSessionId, COUNT(*) as count
           FROM orders
           WHERE userId = ? AND isLiveOrder = 1 AND status != 'cancelled' AND liveSessionId IS NOT NULL
           GROUP BY clientKey, liveSessionId
           HAVING count > 1`
        ).all(userId)) as Array<{ clientKey: string; liveSessionId: string; count: number }>;

        for (const group of groups) {
          const orders = (await db.prepare(
            `SELECT id, totalAmount, clientId, clientName FROM orders
             WHERE userId = ? AND liveSessionId = ? AND status != 'cancelled' AND LOWER(clientName) = ?
             ORDER BY createdAt ASC`
          ).all(userId, group.liveSessionId, group.clientKey)) as Array<{ id: string; totalAmount: number; clientId: string | null; clientName: string }>;

          if (orders.length < 2) continue;

          const primary = orders[0];
          const extraOrders = orders.slice(1);

          for (const extra of extraOrders) {
            const items = (await db.prepare(
              'SELECT * FROM order_items WHERE orderId = ?'
            ).all(extra.id)) as Array<Record<string, unknown>>;

            for (const item of items) {
              const variantId = item.variantId as string;
              const existingItem = (await db.prepare(
                'SELECT id FROM order_items WHERE orderId = ? AND variantId = ? AND variantSize = ? AND invoiceId = ? AND unitPrice = ?'
              ).get(primary.id, variantId, item.variantSize, (item.invoiceId as string) || '', item.unitPrice)) as { id: string } | undefined;

              if (existingItem) {
                await db.prepare(
                  'UPDATE order_items SET quantity = quantity + ?, totalPrice = totalPrice + ? WHERE id = ?'
                ).run(item.quantity as number, item.totalPrice as number, existingItem.id);
              } else {
                await db.prepare(
                  `INSERT INTO order_items (id, orderId, productId, productName, variantId, variantSize, variantColor, quantity, unitPrice, totalPrice, invoiceId)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
                ).run(
                  uuidv4(),
                  primary.id,
                  item.productId as string,
                  item.productName as string,
                  item.variantId as string,
                  item.variantSize as string,
                  item.variantColor as string,
                  item.quantity as number,
                  item.unitPrice as number,
                  item.totalPrice as number,
                  (item.invoiceId as string) || ''
                );
              }
            }

            await db.prepare(
              'UPDATE orders SET totalAmount = totalAmount + ?, updatedAt = ? WHERE id = ? AND userId = ?'
            ).run(extra.totalAmount, now, primary.id, userId);

            await db.prepare('DELETE FROM order_items WHERE orderId = ?').run(extra.id);
            await db.prepare('DELETE FROM orders WHERE id = ? AND userId = ?').run(extra.id, userId);
          }

          for (const extra of extraOrders) {
            if (extra.clientId) {
              await db.prepare(
                'UPDATE clients SET totalPurchases = totalPurchases - 1, updatedAt = ? WHERE id = ? AND userId = ?'
              ).run(now, extra.clientId, userId);
            }
          }

          await db.prepare(
            'UPDATE live_sessions SET totalOrders = totalOrders - ? WHERE id = ? AND userId = ?'
          ).run(extraOrders.length, group.liveSessionId, userId);
        }
      });

      await mergeLiveOrders();
    }

    let whereClause = 'WHERE o.userId = ?';
    const params: (string | number)[] = [userId];

    if (search) {
      whereClause += ' AND (o.clientName LIKE ? OR o.clientFacebook LIKE ? OR o.id LIKE ? OR o.orderNumber LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (status) {
      whereClause += ' AND o.status = ?';
      params.push(status);
    }
    if (type === 'live') {
      whereClause += ' AND o.isLiveOrder = 1';
    } else if (type === 'manual') {
      whereClause += ' AND o.isLiveOrder = 0';
    }
    if (dateFrom) {
      whereClause += ' AND date(o.createdAt) >= date(?)';
      params.push(dateFrom);
    }
    if (dateTo) {
      whereClause += ' AND date(o.createdAt) <= date(?)';
      params.push(dateTo);
    }
    if (deliveryDateExact) {
      whereClause += ' AND date(o.deliveryDate) = date(?)';
      params.push(deliveryDateExact);
    }
    if (deliveryDateFrom) {
      whereClause += ' AND date(o.deliveryDate) >= date(?)';
      params.push(deliveryDateFrom);
    }
    if (deliveryDateTo) {
      whereClause += ' AND date(o.deliveryDate) <= date(?)';
      params.push(deliveryDateTo);
    }
    if (deliveryPerson) {
      whereClause += ' AND LOWER(TRIM(o.deliveryPerson)) = LOWER(TRIM(?))';
      params.push(deliveryPerson);
    }
    if (paymentMethod) {
      whereClause += ' AND o.paymentMethod = ?';
      params.push(paymentMethod);
    }
    if (liveSessionId) {
      whereClause += ' AND o.liveSessionId = ?';
      params.push(liveSessionId);
    }

    const orders = (await db.prepare(
      `SELECT o.* FROM orders o ${whereClause} ORDER BY o.createdAt DESC LIMIT ? OFFSET ?`
    ).all(...params, limit, offset)) as Array<Record<string, unknown>>;

    const total = (await db.prepare(
      `SELECT COUNT(*) as count FROM orders o ${whereClause}`
    ).get(...params)) as { count: number };

    // Batch load all order items in ONE query instead of N+1
    if (orders.length > 0) {
      const orderIds = orders.map(o => o.id as string);
      const placeholders = orderIds.map(() => '?').join(',');
      const allItems = (await db.prepare(
        `SELECT * FROM order_items WHERE orderId IN (${placeholders})`
      ).all(...orderIds)) as Array<Record<string, unknown>>;

      const itemsByOrder = new Map<string, Array<Record<string, unknown>>>();
      for (const item of allItems) {
        const oid = item.orderId as string;
        if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
        itemsByOrder.get(oid)!.push(item);
      }

      for (const order of orders) {
        (order as Record<string, unknown>).items = itemsByOrder.get(order.id as string) || [];
      }
    }

    return NextResponse.json({ orders, total: total.count, page, limit });
  } catch (error) {
    console.error('Get orders error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const orderId = uuidv4();
    const now = new Date().toISOString();
    const userId = body.userId;
    const username = body.username || '';

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    const orderNumber = await generateOrderNumber(db, userId);

    const client = (await db.prepare('SELECT * FROM clients WHERE id = ? AND userId = ?').get(body.clientId, userId)) as {
      id: string; name: string; facebookPseudo: string; phone: string; address: string; totalPurchases: number; totalSpent: number;
    } | undefined;

    if (!client) {
      return NextResponse.json({ error: 'Client non trouvé' }, { status: 404 });
    }

    let totalAmount = 0;
    const orderItems: Array<{
      id: string; orderId: string; productId: string; productName: string;
      variantId: string; variantSize: string; variantColor: string;
      quantity: number; unitPrice: number; totalPrice: number; invoiceId: string;
    }> = [];

    for (const item of body.items) {
      const quantity = Math.max(1, Math.floor(Number(item.quantity || 1)));
      if (item.specialOfferId) {
        const offer = await db.prepare(
          `SELECT * FROM special_offers WHERE id = ? AND userId = ? AND sourceInvoiceId = ?`
        ).get(item.specialOfferId, userId, String(item.invoiceId || '')) as {
          id: string; productId: string; variantId: string; name: string;
          subtotalAmount: number; finalAmount: number; sourceInvoiceId: string;
        } | undefined;
        if (!offer) {
          return NextResponse.json({ error: 'Offre spéciale invalide pour cette facture' }, { status: 400 });
        }
        const offerItems = await db.prepare(
          'SELECT * FROM special_offer_items WHERE offerId = ? ORDER BY rowid ASC'
        ).all(offer.id) as Array<{
          productId: string; productName: string; variantId: string; variantSize: string;
          variantColor: string; quantity: number; unitPrice: number; totalPrice: number;
        }>;
        if (offerItems.length === 0) {
          return NextResponse.json({ error: 'Cette offre ne contient aucun article' }, { status: 400 });
        }
        const multiplier = offer.subtotalAmount > 0 ? offer.finalAmount / offer.subtotalAmount : 0;
        let distributedTotal = 0;
        for (const [itemIndex, offerItem] of offerItems.entries()) {
          const componentQuantity = Number(offerItem.quantity || 0) * quantity;
          if (componentQuantity <= 0) continue;
          const discountedTotal = itemIndex === offerItems.length - 1
            ? offer.finalAmount * quantity - distributedTotal
            : offerItem.totalPrice * multiplier * quantity;
          distributedTotal += discountedTotal;
          orderItems.push({
            id: uuidv4(), orderId, productId: offerItem.productId, productName: offerItem.productName,
            variantId: offerItem.variantId, variantSize: offerItem.variantSize || '', variantColor: offerItem.variantColor || '',
            quantity: componentQuantity, unitPrice: discountedTotal / componentQuantity, totalPrice: discountedTotal,
            invoiceId: offer.sourceInvoiceId,
          });
        }
        totalAmount += offer.finalAmount * quantity;
        continue;
      }

      const invoiceId = String(item.invoiceId || '');
      if (invoiceId) {
        const invoiceItem = await db.prepare(
          `SELECT pii.id FROM purchase_invoice_items pii
           JOIN purchase_invoices pi ON pi.id = pii.invoiceId
           WHERE pii.invoiceId = ? AND pii.variantId = ? AND pii.productId = ? AND pi.userId = ?`
        ).get(invoiceId, item.variantId, item.productId, userId);
        if (!invoiceItem) {
          return NextResponse.json({ error: 'L’article sélectionné ne fait pas partie de la facture choisie' }, { status: 400 });
        }
      }

      const variant = (await db.prepare(
        `SELECT pv.* FROM product_variants pv
         JOIN products p ON pv.productId = p.id
         WHERE pv.id = ? AND p.userId = ? AND pv.productId = ?`
      ).get(item.variantId, userId, item.productId)) as {
        id: string; productId: string; size: string; color: string; price: number; stock: number;
      } | undefined;
      const product = (await db.prepare('SELECT name, category FROM products WHERE id = ? AND userId = ?').get(item.productId, userId)) as { name: string; category: string } | undefined;

      if (!variant || !product) continue;
      if (product.category?.trim().toLowerCase() === 'print dtf') {
        return NextResponse.json({ error: 'Le Print DTF est un consommable de production et ne peut pas être vendu.' }, { status: 400 });
      }

      const itemTotal = variant.price * quantity;
      totalAmount += itemTotal;

      let finalVariantSize = variant.size;
      if (item.code) {
        finalVariantSize = `${variant.size} (Code: ${item.code})`;
      }

      orderItems.push({
        id: uuidv4(), orderId, productId: item.productId, productName: product.name,
        variantId: item.variantId, variantSize: finalVariantSize, variantColor: variant.color,
        quantity, unitPrice: variant.price, totalPrice: itemTotal,
        invoiceId: String(item.invoiceId || ''),
      });
    }

    if (orderItems.length === 0) {
      return NextResponse.json({ error: 'Aucun article valide dans la commande' }, { status: 400 });
    }

    const quantitiesByVariant = new Map<string, number>();
    for (const item of orderItems) {
      quantitiesByVariant.set(item.variantId, (quantitiesByVariant.get(item.variantId) || 0) + item.quantity);
    }
    for (const [variantId, quantity] of quantitiesByVariant) {
      const stock = await db.prepare(
        `SELECT pv.stock, p.name, pv.size, pv.color FROM product_variants pv
         JOIN products p ON p.id = pv.productId WHERE pv.id = ? AND p.userId = ?`
      ).get(variantId, userId) as { stock: number; name: string; size: string; color: string } | undefined;
      if (!stock || stock.stock < quantity) {
        return NextResponse.json({ error: `Stock insuffisant pour ${stock?.name || 'un article'} (${stock?.size || ''} ${stock?.color || ''}): ${stock?.stock || 0} restant(s)` }, { status: 400 });
      }
    }

    // Check if an existing active order for this client in this live session exists to group them
    let existingOrderId: string | null = null;
    let existingOrderNumber: string | null = null;
    if (body.isLiveOrder && body.liveSessionId && body.clientId) {
      const existingOrder = (await db.prepare(
        "SELECT id, orderNumber FROM orders WHERE clientId = ? AND liveSessionId = ? AND status != 'cancelled' LIMIT 1"
      ).get(body.clientId, body.liveSessionId)) as { id: string; orderNumber: string } | undefined;

      if (existingOrder) {
        existingOrderId = existingOrder.id;
        existingOrderNumber = existingOrder.orderNumber;
      }
    }

    const transaction = db.transaction(async () => {
      const targetOrderId = existingOrderId || orderId;
      const targetOrderNumber = existingOrderNumber || orderNumber;

      if (existingOrderId) {
        // Update existing order
        await db.prepare(
          `UPDATE orders SET totalAmount = totalAmount + ?, updatedAt = ? WHERE id = ? AND userId = ?`
        ).run(totalAmount, now, existingOrderId, userId);
      } else {
        // Create new order
        await db.prepare(
          `INSERT INTO orders (id, userId, orderNumber, clientId, clientName, clientFacebook, status, paymentMethod, paymentReference, deliveryPerson, totalAmount, isLiveOrder, liveSessionId, notes, shippingAddress, clientPhone, deliveryDate, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(orderId, userId, orderNumber, body.clientId, client.name, client.facebookPseudo, body.status || 'pending',
          body.paymentMethod || null, body.paymentReference || '', body.deliveryPerson || '',
          totalAmount, body.isLiveOrder ? 1 : 0, body.liveSessionId || null, body.notes || '',
          body.shippingAddress || client.address || '', client.phone || '', body.deliveryDate || null, now, now);
      }

      const insertItem = await db.prepare(
        `INSERT INTO order_items (id, orderId, productId, productName, variantId, variantSize, variantColor, quantity, unitPrice, totalPrice, invoiceId)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const item of orderItems) {
        const existingItem = (await db.prepare(
          'SELECT id FROM order_items WHERE orderId = ? AND variantId = ? AND variantSize = ? AND invoiceId = ? AND unitPrice = ?'
        ).get(targetOrderId, item.variantId, item.variantSize, item.invoiceId, item.unitPrice)) as { id: string } | undefined;

        if (existingItem) {
          await db.prepare(
            'UPDATE order_items SET quantity = quantity + ?, totalPrice = totalPrice + ? WHERE id = ?'
          ).run(item.quantity, item.totalPrice, existingItem.id);
        } else {
          await insertItem.run(item.id, targetOrderId, item.productId, item.productName,
            item.variantId, item.variantSize, item.variantColor,
            item.quantity, item.unitPrice, item.totalPrice, item.invoiceId);
        }
      }

      // Update stock
      for (const [variantId, quantity] of quantitiesByVariant) {
        await db.prepare(
          `UPDATE product_variants
           SET stock = stock - ?
           WHERE id = ? AND stock >= ?
             AND id IN (
               SELECT pv.id FROM product_variants pv
               JOIN products p ON pv.productId = p.id
               WHERE p.userId = ?
             )`
        ).run(quantity, variantId, quantity, userId);
      }

      // Update client stats
      if (existingOrderId) {
        // Only update totalSpent if it's an update to an existing order
        await db.prepare('UPDATE clients SET totalSpent = totalSpent + ?, updatedAt = ? WHERE id = ? AND userId = ?')
          .run(totalAmount, now, body.clientId, userId);
      } else {
        // Update both if it's a new order
        await db.prepare('UPDATE clients SET totalPurchases = totalPurchases + 1, totalSpent = totalSpent + ?, updatedAt = ? WHERE id = ? AND userId = ?')
          .run(totalAmount, now, body.clientId, userId);
      }

      // Update live session if applicable
      if (body.liveSessionId) {
        if (existingOrderId) {
          // Only update revenue if grouping
          await db.prepare('UPDATE live_sessions SET totalRevenue = totalRevenue + ? WHERE id = ? AND userId = ?')
            .run(totalAmount, body.liveSessionId, userId);
        } else {
          // Update both for new order
          await db.prepare('UPDATE live_sessions SET totalOrders = totalOrders + 1, totalRevenue = totalRevenue + ? WHERE id = ? AND userId = ?')
            .run(totalAmount, body.liveSessionId, userId);
        }
      }

      return { targetOrderId, targetOrderNumber };
    });

    const { targetOrderId, targetOrderNumber } = await transaction();

    await db.prepare(
      'INSERT INTO activity_logs (id, userId, username, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuidv4(), userId, username, existingOrderId ? 'update' : 'create', 'order', targetOrderId,
      existingOrderId
        ? `Commande ${targetOrderNumber} mise à jour (regroupement): ${client.name} - +${totalAmount} MGA`
        : `Commande ${targetOrderNumber} créée: ${client.name} - ${totalAmount} MGA`);

    const order = await db.prepare('SELECT * FROM orders WHERE id = ?').get(targetOrderId);
    const items = await db.prepare('SELECT * FROM order_items WHERE orderId = ?').all(targetOrderId);

    return NextResponse.json({ ...(order as object), items }, { status: existingOrderId ? 200 : 201 });
  } catch (error) {
    console.error('Create order error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const now = new Date().toISOString();
    const userId = body.userId;
    const username = body.username || '';

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    // deliveryDate can be a string or null (to clear it)
    const deliveryDate = body.deliveryDate !== undefined ? (body.deliveryDate || null) : undefined;

    // Détection de transition de statut pour la gestion du stock :
    // - passage à "cancelled" : le stock réservé doit être RESTITUÉ
    // - retour depuis "cancelled" : le stock doit être re-RÉSERVÉ
    const prevOrder = (await db.prepare('SELECT status FROM orders WHERE id = ? AND userId = ?').get(body.id, userId)) as { status: string } | undefined;
    const oldStatus = prevOrder?.status || '';
    const newStatus = body.status || oldStatus;
    const toCancelled = Boolean(newStatus === 'cancelled' && oldStatus && oldStatus !== 'cancelled');
    const fromCancelled = Boolean(oldStatus === 'cancelled' && newStatus && newStatus !== 'cancelled');

    if (body.items && Array.isArray(body.items)) {
      const existingItems = (await db.prepare('SELECT variantId, quantity FROM order_items WHERE orderId = ?').all(body.id)) as Array<{ variantId: string; quantity: number }>;
      const oldQtyMap = existingItems.reduce<Record<string, number>>((acc, item) => {
        acc[item.variantId] = (acc[item.variantId] || 0) + item.quantity;
        return acc;
      }, {});

      for (const item of body.items) {
        const variant = (await db.prepare(
          `SELECT pv.* FROM product_variants pv
           JOIN products p ON pv.productId = p.id
           WHERE pv.id = ? AND p.userId = ?`
        ).get(item.variantId, userId)) as { id: string; productId: string; size: string; color: string; price: number; stock: number } | undefined;
        const product = (await db.prepare('SELECT name, category FROM products WHERE id = ? AND userId = ?').get(item.productId, userId)) as { name: string; category: string } | undefined;
        if (!variant || !product) continue;
        if (product.category?.trim().toLowerCase() === 'print dtf') {
          return NextResponse.json({ error: 'Le Print DTF est un consommable de production et ne peut pas être vendu.' }, { status: 400 });
        }

        // Si la commande sort d'une annulation, le stock a déjà été restitué :
        // on ne rajoute pas les anciennes quantités dans le calcul de disponibilité.
        const available = variant.stock + (fromCancelled ? 0 : (oldQtyMap[item.variantId] || 0));
        if (available < item.quantity) {
          return NextResponse.json({ error: `Stock insuffisant pour ${product.name} (${variant.size} ${variant.color}): ${available} restant(s)` }, { status: 400 });
        }
      }
    }

    // Start transaction for update
    const transaction = db.transaction(async () => {
      // 1. Update Order main info
      if (deliveryDate !== undefined) {
        const result = await db.prepare('UPDATE orders SET status = ?, paymentMethod = ?, paymentReference = ?, deliveryPerson = ?, notes = ?, shippingAddress = ?, deliveryDate = ?, updatedAt = ? WHERE id = ? AND userId = ?')
          .run(body.status, body.paymentMethod || null, body.paymentReference || '', body.deliveryPerson || '', body.notes || '', body.shippingAddress || '', deliveryDate, now, body.id, userId);
        if (result.changes === 0) throw new Error('Commande non trouvée');
      } else {
        const result = await db.prepare('UPDATE orders SET status = ?, paymentMethod = ?, paymentReference = ?, deliveryPerson = ?, notes = ?, shippingAddress = ?, updatedAt = ? WHERE id = ? AND userId = ?')
          .run(body.status, body.paymentMethod || null, body.paymentReference || '', body.deliveryPerson || '', body.notes || '', body.shippingAddress || '', now, body.id, userId);
        if (result.changes === 0) throw new Error('Commande non trouvée');
      }

      // 2. Handle Items Update if provided
      if (body.items && Array.isArray(body.items) && toCancelled) {
        // Annulation : restituer le stock réservé par les articles existants.
        // Les lignes d'articles sont conservées pour l'historique / l'audit ;
        // aucune nouvelle déduction n'est effectuée.
        const cancelledItems = (await db.prepare('SELECT variantId, quantity FROM order_items WHERE orderId = ?').all(body.id)) as Array<{ variantId: string; quantity: number }>;
        for (const item of cancelledItems) {
          await db.prepare(
            `UPDATE product_variants SET stock = stock + ? WHERE id = ? AND id IN (SELECT pv.id FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE p.userId = ?)`
          ).run(item.quantity, item.variantId, userId);
        }
      } else if (body.items && Array.isArray(body.items)) {
        // A. Restore stock for existing items — sauf si la commande sort d'une
        // annulation : le stock a déjà été restitué au moment de l'annulation.
        const existingItems = (await db.prepare('SELECT variantId, quantity, totalPrice FROM order_items WHERE orderId = ?').all(body.id)) as Array<{ variantId: string; quantity: number; totalPrice: number }>;
        let oldTotal = 0;
        for (const item of existingItems) {
          oldTotal += item.totalPrice;
          if (!fromCancelled) {
            await db.prepare(
              `UPDATE product_variants SET stock = stock + ? WHERE id = ? AND id IN (SELECT pv.id FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE p.userId = ?)`
            ).run(item.quantity, item.variantId, userId);
          }
        }

        // B. Delete existing items
        await db.prepare('DELETE FROM order_items WHERE orderId = ?').run(body.id);

        // C. Insert new items and calculate new total
        let newTotal = 0;
        const insertItem = await db.prepare(
          `INSERT INTO order_items (id, orderId, productId, productName, variantId, variantSize, variantColor, quantity, unitPrice, totalPrice, invoiceId)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );

        for (const item of body.items) {
          const variant = (await db.prepare(
            `SELECT pv.* FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE pv.id = ? AND p.userId = ?`
          ).get(item.variantId, userId)) as { id: string; productId: string; size: string; color: string; price: number; stock: number; } | undefined;

          const product = (await db.prepare('SELECT name FROM products WHERE id = ? AND userId = ?').get(item.productId, userId)) as { name: string } | undefined;

          if (!variant || !product) continue;

          // Check stock (considering we just restored the old stock, so we are checking against available stock including what was reserved for this order)
          if (variant.stock < item.quantity) {
            throw new Error(`Stock insuffisant pour ${product.name} (${variant.size} ${variant.color}): ${variant.stock} restant(s)`);
          }

          const itemTotal = variant.price * item.quantity;
          newTotal += itemTotal;

          let finalVariantSize = variant.size;
          if (item.code) {
            finalVariantSize = `${variant.size} (Code: ${item.code})`;
          }

          await insertItem.run(uuidv4(), body.id, item.productId, product.name, item.variantId, finalVariantSize, variant.color, item.quantity, variant.price, itemTotal, String(item.invoiceId || ''));

          // Deduct new stock
          await db.prepare(
            `UPDATE product_variants SET stock = stock - ? WHERE id = ? AND id IN (SELECT pv.id FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE p.userId = ?)`
          ).run(item.quantity, item.variantId, userId);
        }

        // D. Update Order Total Amount
        await db.prepare('UPDATE orders SET totalAmount = ? WHERE id = ?').run(newTotal, body.id);

        // E. Update Client Stats (remove old total, add new total)
        const order = (await db.prepare('SELECT clientId, isLiveOrder, liveSessionId FROM orders WHERE id = ?').get(body.id)) as { clientId: string; isLiveOrder: number; liveSessionId: string | null };
        await db.prepare('UPDATE clients SET totalSpent = totalSpent - ? + ?, updatedAt = ? WHERE id = ? AND userId = ?')
          .run(oldTotal, newTotal, now, order.clientId, userId);

        // F. Update Live Session if needed
        if (order.isLiveOrder && order.liveSessionId) {
          await db.prepare('UPDATE live_sessions SET totalRevenue = totalRevenue - ? + ? WHERE id = ? AND userId = ?')
            .run(oldTotal, newTotal, order.liveSessionId, userId);
        }
      } else if (fromCancelled) {
        // Réactivation d'une commande annulée sans modification d'articles :
        // le stock a été restitué à l'annulation, il faut le re-réserver.
        const reactivateItems = (await db.prepare('SELECT variantId, quantity FROM order_items WHERE orderId = ?').all(body.id)) as Array<{ variantId: string; quantity: number }>;
        for (const item of reactivateItems) {
          const variant = (await db.prepare(
            `SELECT pv.stock, p.name, pv.size, pv.color FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE pv.id = ? AND p.userId = ?`
          ).get(item.variantId, userId)) as { stock: number; name: string; size: string; color: string } | undefined;
          if (!variant) continue;
          if (variant.stock < item.quantity) {
            throw new Error(`Stock insuffisant pour ${variant.name} (${variant.size} ${variant.color}): ${variant.stock} restant(s)`);
          }
          await db.prepare(
            `UPDATE product_variants SET stock = stock - ? WHERE id = ? AND id IN (SELECT pv.id FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE p.userId = ?)`
          ).run(item.quantity, item.variantId, userId);
        }
      }
    });

    await transaction();

    await db.prepare(
      'INSERT INTO activity_logs (id, userId, username, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuidv4(), userId, username, 'update', 'order', body.id, `Commande mise à jour: statut → ${body.status}`);

    const order = await db.prepare('SELECT * FROM orders WHERE id = ? AND userId = ?').get(body.id, userId);
    const items = await db.prepare('SELECT * FROM order_items WHERE orderId = ?').all(body.id);

    return NextResponse.json({ ...(order as object), items });
  } catch (error) {
    console.error('Update order error:', error);
    const message = error instanceof Error ? error.message : 'Erreur serveur';
    return NextResponse.json({ error: message }, { status: message === 'Commande non trouvée' ? 404 : 400 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const userId = searchParams.get('userId') || '';
    const username = searchParams.get('username') || '';
    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    if (!userId) return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });

    // Fetch order before deleting so we can revert client & session stats
    const order = (await db.prepare('SELECT * FROM orders WHERE id = ? AND userId = ?').get(id, userId)) as {
      id: string; clientId: string; totalAmount: number; isLiveOrder: number; liveSessionId: string | null;
    } | undefined;

    if (!order) return NextResponse.json({ error: 'Commande non trouvée' }, { status: 404 });

    const transaction = db.transaction(async () => {
      // Restore stock
      const items = (await db.prepare('SELECT variantId, quantity FROM order_items WHERE orderId = ?').all(id)) as Array<{ variantId: string; quantity: number }>;
      for (const item of items) {
        await db.prepare(
          `UPDATE product_variants
           SET stock = stock + ?
           WHERE id = ?
             AND id IN (
               SELECT pv.id FROM product_variants pv
               JOIN products p ON pv.productId = p.id
               WHERE p.userId = ?
             )`
        ).run(item.quantity, item.variantId, userId);
      }

      // Revert client stats
      const now = new Date().toISOString();
      await db.prepare(
        'UPDATE clients SET totalPurchases = MAX(totalPurchases - 1, 0), totalSpent = MAX(totalSpent - ?, 0), updatedAt = ? WHERE id = ? AND userId = ?'
      ).run(order.totalAmount, now, order.clientId, userId);

      // Revert live session stats if applicable
      if (order.isLiveOrder && order.liveSessionId) {
        await db.prepare(
          'UPDATE live_sessions SET totalOrders = MAX(totalOrders - 1, 0), totalRevenue = MAX(totalRevenue - ?, 0) WHERE id = ? AND userId = ?'
        ).run(order.totalAmount, order.liveSessionId, userId);
      }

      await db.prepare('DELETE FROM order_items WHERE orderId = ?').run(id);
      await db.prepare('DELETE FROM orders WHERE id = ? AND userId = ?').run(id, userId);
    });
    await transaction();

    await db.prepare(
      'INSERT INTO activity_logs (id, userId, username, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuidv4(), userId, username, 'delete', 'order', id, `Commande supprimée: ${id}`);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Delete order error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
