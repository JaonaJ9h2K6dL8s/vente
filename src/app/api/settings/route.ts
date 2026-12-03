import getDb from '@/lib/db';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type') || 'system';
    const userId = searchParams.get('userId') || '';

    if (type === 'system') {
      const data = await db.transaction(async () => {
        const totalUsers = (await db.prepare('SELECT COUNT(*) as count FROM users').get()) as { count: number };
        const users = await db.prepare('SELECT id, username, role, createdAt FROM users ORDER BY createdAt').all();
        const totalClients = userId
          ? (await db.prepare('SELECT COUNT(*) as count FROM clients WHERE userId = ?').get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM clients').get()) as { count: number };
        const totalProducts = userId
          ? (await db.prepare('SELECT COUNT(*) as count FROM products WHERE userId = ?').get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM products').get()) as { count: number };
        const activeProducts = userId
          ? (await db.prepare('SELECT COUNT(*) as count FROM products WHERE userId = ? AND isActive = 1').get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM products WHERE isActive = 1').get()) as { count: number };
        const totalVariants = userId
          ? (await db.prepare('SELECT COUNT(*) as count FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE p.userId = ?').get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM product_variants').get()) as { count: number };
        const totalOrders = userId
          ? (await db.prepare('SELECT COUNT(*) as count FROM orders WHERE userId = ?').get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM orders').get()) as { count: number };
        const totalRevenue = userId
          ? (await db.prepare("SELECT COALESCE(SUM(totalAmount), 0) as total FROM orders WHERE userId = ? AND status != 'cancelled'").get(userId)) as { total: number }
          : (await db.prepare("SELECT COALESCE(SUM(totalAmount), 0) as total FROM orders WHERE status != 'cancelled'").get()) as { total: number };
        const totalOrderItems = userId
          ? (await db.prepare('SELECT COUNT(*) as count FROM order_items oi JOIN orders o ON oi.orderId = o.id WHERE o.userId = ?').get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM order_items').get()) as { count: number };
        const totalLogs = userId
          ? (await db.prepare('SELECT COUNT(*) as count FROM activity_logs WHERE userId = ?').get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM activity_logs').get()) as { count: number };
        const lowStockCount = userId
          ? (await db.prepare(
            'SELECT COUNT(*) as count FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE p.userId = ? AND pv.stock <= 5 AND pv.stock > 0'
          ).get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM product_variants WHERE stock <= 5 AND stock > 0').get()) as { count: number };
        const outOfStockCount = userId
          ? (await db.prepare(
            'SELECT COUNT(*) as count FROM product_variants pv JOIN products p ON pv.productId = p.id WHERE p.userId = ? AND pv.stock = 0'
          ).get(userId)) as { count: number }
          : (await db.prepare('SELECT COUNT(*) as count FROM product_variants WHERE stock = 0').get()) as { count: number };
        const pendingOrders = userId
          ? (await db.prepare("SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status = 'pending'").get(userId)) as { count: number }
          : (await db.prepare("SELECT COUNT(*) as count FROM orders WHERE status = 'pending'").get()) as { count: number };
        const confirmedOrders = userId
          ? (await db.prepare("SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status = 'confirmed'").get(userId)) as { count: number }
          : (await db.prepare("SELECT COUNT(*) as count FROM orders WHERE status = 'confirmed'").get()) as { count: number };
        const deliveredOrders = userId
          ? (await db.prepare("SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status = 'delivered'").get(userId)) as { count: number }
          : (await db.prepare("SELECT COUNT(*) as count FROM orders WHERE status = 'delivered'").get()) as { count: number };
        const cancelledOrders = userId
          ? (await db.prepare("SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status = 'cancelled'").get(userId)) as { count: number }
          : (await db.prepare("SELECT COUNT(*) as count FROM orders WHERE status = 'cancelled'").get()) as { count: number };
        const avgOrderAmount = userId
          ? (await db.prepare("SELECT COALESCE(AVG(totalAmount), 0) as avg FROM orders WHERE userId = ? AND status != 'cancelled'").get(userId)) as { avg: number }
          : (await db.prepare("SELECT COALESCE(AVG(totalAmount), 0) as avg FROM orders WHERE status != 'cancelled'").get()) as { avg: number };
        const recentLogs = userId
          ? await db.prepare('SELECT * FROM activity_logs WHERE userId = ? ORDER BY createdAt DESC LIMIT 20').all(userId)
          : await db.prepare('SELECT * FROM activity_logs ORDER BY createdAt DESC LIMIT 20').all();
        const oldestOrder = userId
          ? (await db.prepare('SELECT createdAt FROM orders WHERE userId = ? ORDER BY createdAt ASC LIMIT 1').get(userId)) as { createdAt: string } | undefined
          : (await db.prepare('SELECT createdAt FROM orders ORDER BY createdAt ASC LIMIT 1').get()) as { createdAt: string } | undefined;
        const newestOrder = userId
          ? (await db.prepare('SELECT createdAt FROM orders WHERE userId = ? ORDER BY createdAt DESC LIMIT 1').get(userId)) as { createdAt: string } | undefined
          : (await db.prepare('SELECT createdAt FROM orders ORDER BY createdAt DESC LIMIT 1').get()) as { createdAt: string } | undefined;
        const topCategories = userId
          ? await db.prepare(
            "SELECT category, COUNT(*) as count FROM products WHERE userId = ? AND category != '' GROUP BY category ORDER BY count DESC LIMIT 10"
          ).all(userId)
          : await db.prepare(
            "SELECT category, COUNT(*) as count FROM products WHERE category != '' GROUP BY category ORDER BY count DESC LIMIT 10"
          ).all();

        return {
          users,
          totalUsers: totalUsers.count,
          totalClients: totalClients.count,
          totalProducts: totalProducts.count,
          activeProducts: activeProducts.count,
          totalVariants: totalVariants.count,
          totalOrders: totalOrders.count,
          totalRevenue: totalRevenue.total,
          totalOrderItems: totalOrderItems.count,
          totalLogs: totalLogs.count,
          lowStockCount: lowStockCount.count,
          outOfStockCount: outOfStockCount.count,
          pendingOrders: pendingOrders.count,
          confirmedOrders: confirmedOrders.count,
          deliveredOrders: deliveredOrders.count,
          cancelledOrders: cancelledOrders.count,
          avgOrderAmount: Math.round(avgOrderAmount.avg),
          recentLogs,
          oldestOrder: oldestOrder?.createdAt || null,
          newestOrder: newestOrder?.createdAt || null,
          topCategories,
        };
      })();

      // DB file size
      const dbPath = path.join(process.cwd(), 'data', 'vente-en-ligne.db');
      let dbSizeBytes = 0;
      try {
        const stat = fs.statSync(dbPath);
        dbSizeBytes = stat.size;
      } catch { /* file might not exist */ }

      return NextResponse.json({ ...data, dbSizeBytes });
    }

    if (type === 'export') {
      const data = await db.transaction(async () => {
        const clients = userId
          ? await db.prepare('SELECT * FROM clients WHERE userId = ?').all(userId)
          : await db.prepare('SELECT * FROM clients').all();
        const products = userId
          ? await db.prepare('SELECT * FROM products WHERE userId = ?').all(userId)
          : await db.prepare('SELECT * FROM products').all();
        const variants = userId
          ? await db.prepare(
            `SELECT pv.* FROM product_variants pv
             JOIN products p ON pv.productId = p.id
             WHERE p.userId = ?`
          ).all(userId)
          : await db.prepare('SELECT * FROM product_variants').all();
        const orders = userId
          ? await db.prepare('SELECT * FROM orders WHERE userId = ?').all(userId)
          : await db.prepare('SELECT * FROM orders').all();
        const orderItems = userId
          ? await db.prepare(
            `SELECT oi.* FROM order_items oi
             JOIN orders o ON oi.orderId = o.id
             WHERE o.userId = ?`
          ).all(userId)
          : await db.prepare('SELECT * FROM order_items').all();
        return { clients, products, variants, orders, orderItems, exportDate: new Date().toISOString() };
      })();
      return NextResponse.json(data);
    }

    if (type === 'ordersBackup') {
      if (!userId) {
        return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
      }
      const data = await db.transaction(async () => {
        const orders = (await db.prepare('SELECT * FROM orders WHERE userId = ? ORDER BY createdAt DESC').all(userId)) as Array<Record<string, unknown>>;
        const orderIds = orders.map((order) => String(order.id || ''));
        const orderItems = orderIds.length > 0
          ? await db.prepare(
            `SELECT oi.*
             FROM order_items oi
             JOIN orders o ON oi.orderId = o.id
             WHERE o.userId = ?`
          ).all(userId)
          : [];
        const clientIds = Array.from(
          new Set(
            orders
              .map((order) => String(order.clientId || '').trim())
              .filter(Boolean)
          )
        );
        const productIds = Array.from(
          new Set(
            (orderItems as Array<Record<string, unknown>>)
              .map((item) => String(item.productId || '').trim())
              .filter(Boolean)
          )
        );
        const variantIds = Array.from(
          new Set(
            (orderItems as Array<Record<string, unknown>>)
              .map((item) => String(item.variantId || '').trim())
              .filter(Boolean)
          )
        );
        const clients = clientIds.length > 0
          ? await db.prepare(
            `SELECT * FROM clients WHERE userId = ? AND id IN (${clientIds.map(() => '?').join(',')})`
          ).all(userId, ...clientIds)
          : [];
        const products = productIds.length > 0
          ? await db.prepare(
            `SELECT * FROM products WHERE userId = ? AND id IN (${productIds.map(() => '?').join(',')})`
          ).all(userId, ...productIds)
          : [];
        const variants = variantIds.length > 0
          ? await db.prepare(
            `SELECT * FROM product_variants WHERE id IN (${variantIds.map(() => '?').join(',')})`
          ).all(...variantIds)
          : [];
        return {
          schema: 'orders-backup-v1',
          exportDate: new Date().toISOString(),
          userId,
          counts: {
            orders: orders.length,
            orderItems: (orderItems as unknown[]).length,
            clients: (clients as unknown[]).length,
            products: (products as unknown[]).length,
            variants: (variants as unknown[]).length,
          },
          orders,
          orderItems,
          clients,
          products,
          variants,
        };
      })();
      return NextResponse.json(data);
    }

    if (type === 'mobileExport') {
      if (!userId) {
        return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
      }
      const dateFrom = searchParams.get('dateFrom') || '';
      const dateTo = searchParams.get('dateTo') || '';
      const deliveryPerson = searchParams.get('deliveryPerson') || '';
      const realizedStatus = searchParams.get('realizedStatus') || '';
      const clientSearch = searchParams.get('clientSearch') || '';
      const source = searchParams.get('source') || 'settings';

      const data = await db.transaction(async () => {
        const clients = await db.prepare(
          `SELECT id, name, facebookPseudo, phone, address, totalPurchases, totalSpent, updatedAt
           FROM clients
           WHERE userId = ?
           ORDER BY updatedAt DESC`
        ).all(userId);

        const pendingDeliveries = await db.prepare(
          `SELECT id, orderId, orderNumber, clientName, pendingQuantity, paidAmount, paymentStatus, limitDate, notes, updatedAt
           FROM pending_deliveries
           WHERE userId = ?
           ORDER BY updatedAt DESC`
        ).all(userId);

        const deliveryDailyStats = await db.prepare(
          `SELECT
              date(updatedAt) as date,
              COUNT(*) as pendingCount,
              COALESCE(SUM(paidAmount), 0) as paidAmount
           FROM pending_deliveries
           WHERE userId = ?
           GROUP BY date(updatedAt)
           ORDER BY date(updatedAt) DESC
           LIMIT 60`
        ).all(userId);

        const topClients = await db.prepare(
          `SELECT
              clientName,
              COUNT(*) as ordersCount,
              COALESCE(SUM(totalAmount), 0) as totalAmount
           FROM orders
           WHERE userId = ? AND status != 'cancelled'
           GROUP BY clientName
           ORDER BY totalAmount DESC
           LIMIT 20`
        ).all(userId);

        let ordersQuery = `SELECT * FROM orders WHERE userId = ?`;
        const orderParams: (string | number)[] = [userId];
        if (dateFrom) {
          ordersQuery += ` AND deliveryDate >= ?`;
          orderParams.push(dateFrom);
        }
        if (dateTo) {
          ordersQuery += ` AND deliveryDate <= ?`;
          orderParams.push(dateTo);
        }
        if (deliveryPerson) {
          ordersQuery += ` AND LOWER(TRIM(deliveryPerson)) = LOWER(TRIM(?))`;
          orderParams.push(deliveryPerson);
        }
        if (clientSearch) {
          ordersQuery += ` AND (LOWER(clientName) LIKE ? OR LOWER(orderNumber) LIKE ?)`;
          const like = `%${clientSearch.toLowerCase()}%`;
          orderParams.push(like, like);
        }
        ordersQuery += ` ORDER BY createdAt DESC`;
        const orders = (await db.prepare(ordersQuery).all(...orderParams)) as Array<Record<string, unknown>>;
        const orderItemsByOrder = new Map<string, Array<Record<string, unknown>>>();
        if (orders.length > 0) {
          const getItems = db.prepare('SELECT * FROM order_items WHERE orderId = ?');
          for (const order of orders) {
            const orderId = String(order.id || '');
            const items = (await getItems.all(orderId)) as Array<Record<string, unknown>>;
            orderItemsByOrder.set(orderId, items);
          }
        }
        const mobileOrders = orders.map((order) => ({
          id: String(order.id || ''),
          orderNumber: String(order.orderNumber || ''),
          clientName: String(order.clientName || ''),
          clientPhone: String(order.clientPhone || ''),
          deliveryDate: String(order.deliveryDate || ''),
          shippingAddress: String(order.shippingAddress || ''),
          status: String(order.status || ''),
          paymentMethod: String(order.paymentMethod || ''),
          paymentReference: String(order.paymentReference || ''),
          deliveryPerson: String(order.deliveryPerson || ''),
          totalAmount: Number(order.totalAmount || 0),
          createdAt: String(order.createdAt || ''),
          items: (orderItemsByOrder.get(String(order.id || '')) || []).map((item) => ({
            id: String(item.id || ''),
            productId: String(item.productId || ''),
            variantId: String(item.variantId || ''),
            productName: String(item.productName || ''),
            variantSize: String(item.variantSize || ''),
            variantColor: String(item.variantColor || ''),
            quantity: Number(item.quantity || 0),
            unitPrice: Number(item.unitPrice || 0),
            totalPrice: Number(item.totalPrice || 0),
          })),
        }));

        return {
          schemaVersion: 1,
          exportedAt: new Date().toISOString(),
          userId,
          exportContext: {
            source,
            dateFrom,
            dateTo,
            deliveryPersonFilter: deliveryPerson,
            realizedStatusFilter: realizedStatus,
            clientSearch,
          },
          clients,
          pendingDeliveries,
          deliveryDailyStats,
          orders: mobileOrders,
          topClients,
        };
      })();

      return NextResponse.json(data);
    }

    if (type === 'deliveryLocations') {
      if (!userId) {
        return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
      }
      const locations = await db.prepare(
        'SELECT id, placeName, deliveryPerson, createdAt, updatedAt FROM delivery_locations WHERE userId = ? ORDER BY updatedAt DESC'
      ).all(userId);
      return NextResponse.json({ locations });
    }

    return NextResponse.json({ error: 'Type invalide' }, { status: 400 });
  } catch (error) {
    console.error('Settings GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const { action } = body;
    const userId = body.userId || '';
    const username = body.username || '';

    // Create a new user
    if (action === 'createUser') {
      const { username, password, role } = body;
      if (!username || !password) {
        return NextResponse.json({ error: 'Nom d\'utilisateur et mot de passe requis' }, { status: 400 });
      }
      if (password.length < 6) {
        return NextResponse.json({ error: 'Le mot de passe doit contenir au moins 6 caractères' }, { status: 400 });
      }
      const existing = await db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (existing) {
        return NextResponse.json({ error: 'Ce nom d\'utilisateur existe déjà' }, { status: 409 });
      }
      const hashedPassword = bcrypt.hashSync(password, 10);
      const userId = uuidv4();
      await db.prepare('INSERT INTO users (id, username, password, role) VALUES (?, ?, ?, ?)').run(userId, username, hashedPassword, role || 'seller');
      await db.prepare('INSERT INTO activity_logs (id, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?)').run(
        uuidv4(), 'create', 'user', userId, `Utilisateur "${username}" créé (rôle: ${role || 'seller'})`
      );
      return NextResponse.json({ success: true, user: { id: userId, username, role: role || 'seller' } }, { status: 201 });
    }

    // Delete a user
    if (action === 'deleteUser') {
      const { userId } = body;
      if (!userId) return NextResponse.json({ error: 'ID utilisateur requis' }, { status: 400 });
      const user = (await db.prepare('SELECT username, role FROM users WHERE id = ?').get(userId)) as { username: string; role: string } | undefined;
      if (!user) return NextResponse.json({ error: 'Utilisateur non trouvé' }, { status: 404 });

      const adminCount = (await db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get()) as { count: number };
      if (user.role === 'admin' && adminCount.count <= 1) {
        return NextResponse.json({ error: 'Impossible de supprimer le dernier administrateur' }, { status: 400 });
      }
      await db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      await db.prepare('INSERT INTO activity_logs (id, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?)').run(
        uuidv4(), 'delete', 'user', userId, `Utilisateur "${user.username}" supprimé`
      );
      return NextResponse.json({ success: true });
    }

    // Clean old logs
    if (action === 'resetOwnPassword') {
      const targetUserId = String(body.targetUserId || '').trim();
      const newPassword = String(body.newPassword || '');
      if (!targetUserId || !newPassword) {
        return NextResponse.json({ error: 'Utilisateur et nouveau mot de passe requis' }, { status: 400 });
      }
      if (newPassword.length < 6) {
        return NextResponse.json({ error: 'Le mot de passe doit contenir au moins 6 caractères' }, { status: 400 });
      }
      const userRow = (await db.prepare('SELECT id, username FROM users WHERE id = ?').get(targetUserId)) as { id: string; username: string } | undefined;
      if (!userRow) {
        return NextResponse.json({ error: 'Utilisateur introuvable' }, { status: 404 });
      }
      const hashedPassword = bcrypt.hashSync(newPassword, 10);
      await db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashedPassword, targetUserId);
      await db.prepare(
        'INSERT INTO activity_logs (id, userId, username, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(
        uuidv4(),
        targetUserId,
        userRow.username,
        'update',
        'auth',
        targetUserId,
        'Réinitialisation d’urgence du mot de passe'
      );
      return NextResponse.json({ success: true });
    }

    if (action === 'cleanLogs') {
      const days = body.days || 90;
      const result = userId
        ? await db.prepare(`DELETE FROM activity_logs WHERE userId = ? AND createdAt < datetime('now', '-${days} days')`).run(userId)
        : await db.prepare(`DELETE FROM activity_logs WHERE createdAt < datetime('now', '-${days} days')`).run();
      return NextResponse.json({ success: true, deleted: result.changes });
    }

    // Purge cancelled orders
    if (action === 'purgeCancelled') {
      const result = await db.transaction(async () => {
        const cancelled = userId
          ? (await db.prepare("SELECT id FROM orders WHERE userId = ? AND status = 'cancelled'").all(userId)) as Array<{ id: string }>
          : (await db.prepare("SELECT id FROM orders WHERE status = 'cancelled'").all()) as Array<{ id: string }>;
        for (const order of cancelled) {
          await db.prepare('DELETE FROM order_items WHERE orderId = ?').run(order.id);
        }
        const del = userId
          ? await db.prepare("DELETE FROM orders WHERE userId = ? AND status = 'cancelled'").run(userId)
          : await db.prepare("DELETE FROM orders WHERE status = 'cancelled'").run();
        return del.changes;
      })();
      await db.prepare('INSERT INTO activity_logs (id, userId, username, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        uuidv4(), userId, username, 'delete', 'order', '', `${result} commande(s) annulée(s) purgée(s)`
      );
      return NextResponse.json({ success: true, deleted: result });
    }

    if (action === 'clearAllData') {
      await db.transaction(async () => {
        await db.exec('DELETE FROM order_items');
        await db.exec('DELETE FROM orders');
        await db.exec('DELETE FROM pending_deliveries');
        await db.exec('DELETE FROM stock_movements');
        await db.exec('DELETE FROM production_sewing_entries');
        await db.exec('DELETE FROM product_serials');
        await db.exec('DELETE FROM purchase_invoice_items');
        await db.exec('DELETE FROM purchase_invoices');
        await db.exec('DELETE FROM purchase_needs');
        await db.exec('DELETE FROM production_needs');
        await db.exec('DELETE FROM production_print_orders');
        await db.exec('DELETE FROM live_sessions');
        await db.exec('DELETE FROM delivery_locations');
        await db.exec('DELETE FROM activity_logs');
        await db.exec('DELETE FROM clients');
        await db.exec('DELETE FROM product_variants');
        await db.exec('DELETE FROM products');
      })();
      return NextResponse.json({ success: true });
    }

    if (action === 'importOrdersBackup') {
      if (!userId) {
        return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
      }
      const payload = body.payload as {
        schema?: string;
        orders?: Array<Record<string, unknown>>;
        orderItems?: Array<Record<string, unknown>>;
        clients?: Array<Record<string, unknown>>;
        products?: Array<Record<string, unknown>>;
        variants?: Array<Record<string, unknown>>;
      } | undefined;
      if (!payload || !Array.isArray(payload.orders) || !Array.isArray(payload.orderItems)) {
        return NextResponse.json({ error: 'Fichier JSON invalide' }, { status: 400 });
      }

      const now = new Date().toISOString();
      const result = await db.transaction(async () => {
        const insertClient = db.prepare(`
          INSERT OR REPLACE INTO clients
          (id, userId, name, facebookPseudo, nif, stat, phone, address, notes, totalPurchases, totalSpent, createdAt, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const insertProduct = db.prepare(`
          INSERT OR REPLACE INTO products
          (id, userId, code, name, description, category, unit, imageUrl, isActive, isSpecialOffer, createdAt, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const insertVariant = db.prepare(`
          INSERT OR REPLACE INTO product_variants
          (id, productId, size, color, price, stock, sku)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        const insertOrder = db.prepare(`
          INSERT OR REPLACE INTO orders
          (id, userId, orderNumber, clientId, clientName, clientFacebook, status, paymentMethod, paymentReference, deliveryPerson, totalAmount, isLiveOrder, liveSessionId, notes, shippingAddress, clientPhone, createdAt, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const insertOrderItem = db.prepare(`
          INSERT OR REPLACE INTO order_items
          (id, orderId, productId, productName, variantId, variantSize, variantColor, quantity, unitPrice, totalPrice)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        let clientsCount = 0;
        for (const client of payload.clients || []) {
          const id = String(client.id || '').trim();
          if (!id) continue;
          await insertClient.run(
            id,
            userId,
            String(client.name || 'Client importé'),
            String(client.facebookPseudo || ''),
            String(client.nif || ''),
            String(client.stat || ''),
            String(client.phone || ''),
            String(client.address || ''),
            String(client.notes || ''),
            Number(client.totalPurchases || 0),
            Number(client.totalSpent || 0),
            String(client.createdAt || now),
            String(client.updatedAt || now)
          );
          clientsCount += 1;
        }

        let productsCount = 0;
        for (const product of payload.products || []) {
          const id = String(product.id || '').trim();
          if (!id) continue;
          await insertProduct.run(
            id,
            userId,
            String(product.code || ''),
            String(product.name || 'Produit importé'),
            String(product.description || ''),
            String(product.category || ''),
            String(product.unit || ''),
            String(product.imageUrl || ''),
            Number(product.isActive ?? 1),
            Number(product.isSpecialOffer ?? 0),
            String(product.createdAt || now),
            String(product.updatedAt || now)
          );
          productsCount += 1;
        }

        let variantsCount = 0;
        for (const variant of payload.variants || []) {
          const id = String(variant.id || '').trim();
          const productId = String(variant.productId || '').trim();
          if (!id || !productId) continue;
          await insertVariant.run(
            id,
            productId,
            String(variant.size || ''),
            String(variant.color || ''),
            Number(variant.price || 0),
            Number(variant.stock || 0),
            String(variant.sku || '')
          );
          variantsCount += 1;
        }

        let ordersCount = 0;
        if (payload.orders) {
          for (const order of payload.orders) {
            const id = String(order.id || '').trim();
            const clientId = String(order.clientId || '').trim();
            if (!id || !clientId) continue;
            await insertOrder.run(
              id,
              userId,
              String(order.orderNumber || ''),
              clientId,
              String(order.clientName || 'Client importé'),
              String(order.clientFacebook || ''),
              String(order.status || 'pending'),
              String(order.paymentMethod || ''),
              String(order.paymentReference || ''),
              String(order.deliveryPerson || ''),
              Number(order.totalAmount || 0),
              Number(order.isLiveOrder || 0),
              String(order.liveSessionId || ''),
              String(order.notes || ''),
              String(order.shippingAddress || ''),
              String(order.clientPhone || ''),
              String(order.createdAt || now),
              String(order.updatedAt || now)
            );
            ordersCount += 1;
          }
        }

        let itemsCount = 0;
        if (payload.orderItems) {
          for (const item of payload.orderItems) {
            const id = String(item.id || '').trim();
            const orderId = String(item.orderId || '').trim();
            const productId = String(item.productId || '').trim();
            const variantId = String(item.variantId || '').trim();
            if (!id || !orderId || !productId || !variantId) continue;
            await insertOrderItem.run(
              id,
              orderId,
              productId,
              String(item.productName || 'Article importé'),
              variantId,
              String(item.variantSize || ''),
              String(item.variantColor || ''),
              Number(item.quantity || 1),
              Number(item.unitPrice || 0),
              Number(item.totalPrice || 0)
            );
            itemsCount += 1;
          }
        }

        return { clients: clientsCount, products: productsCount, variants: variantsCount, orders: ordersCount, orderItems: itemsCount };
      })();

      await db.prepare(
        'INSERT INTO activity_logs (id, userId, username, action, entity, entityId, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(
        uuidv4(),
        userId,
        username || 'system',
        'update',
        'order',
        '',
        `Récupération JSON: ${result.orders} commandes, ${result.orderItems} articles`
      );

      return NextResponse.json({ success: true, restored: result });
    }

    if (action === 'addDeliveryLocation') {
      const placeName = (body.placeName || '').trim();
      const deliveryPerson = (body.deliveryPerson || '').trim();
      if (!userId) {
        return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
      }
      if (!placeName) {
        return NextResponse.json({ error: 'Lieu de livraison requis' }, { status: 400 });
      }
      if (!deliveryPerson) {
        return NextResponse.json({ error: 'Livreur requis' }, { status: 400 });
      }
      const now = new Date().toISOString();
      const existing = (await db.prepare(
        'SELECT id FROM delivery_locations WHERE userId = ? AND LOWER(placeName) = LOWER(?)'
      ).get(userId, placeName)) as { id: string } | undefined;
      if (existing) {
        await db.prepare(
          'UPDATE delivery_locations SET deliveryPerson = ?, updatedAt = ? WHERE id = ?'
        ).run(deliveryPerson, now, existing.id);
      } else {
        await db.prepare(
          'INSERT INTO delivery_locations (id, userId, placeName, deliveryPerson, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(uuidv4(), userId, placeName, deliveryPerson, now, now);
      }
      const locations = await db.prepare(
        'SELECT id, placeName, deliveryPerson, createdAt, updatedAt FROM delivery_locations WHERE userId = ? ORDER BY updatedAt DESC'
      ).all(userId);
      return NextResponse.json({ success: true, locations });
    }

    return NextResponse.json({ error: 'Action invalide' }, { status: 400 });
  } catch (error) {
    console.error('Settings POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
