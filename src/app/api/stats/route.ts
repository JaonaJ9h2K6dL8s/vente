import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

function logStatsError(msg: string) {
  try {
    const logDir = path.join(process.cwd(), 'logs');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(
      path.join(logDir, 'stats.log'),
      `[${new Date().toISOString()}] ${msg}\n`,
    );
  } catch {}
}

export async function GET(request: NextRequest) {
  let type = 'dashboard';
  let userIdRaw = '';
  try {
    const { searchParams } = new URL(request.url);
    type = searchParams.get('type') || 'dashboard';
    userIdRaw = searchParams.get('userId') || '';
    const userId = String(userIdRaw).trim();

    if (!userId || userId === 'null' || userId === 'undefined') {
      logStatsError(`Rejet: userId invalide -> \"${userIdRaw}\" | UA=${request.headers.get('user-agent')?.slice(0, 80)}`);
      return NextResponse.json({ error: `Utilisateur requis (userId invalide: ${JSON.stringify(userIdRaw)})` }, { status: 400 });
    }

    const db = await getDb();

    if (type === 'dashboard') {
      const today = new Date().toISOString().split('T')[0];
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0];
      
      const dateFrom = searchParams.get('dateFrom');
      const dateTo = searchParams.get('dateTo');

      // Run all read queries in a single transaction for consistency & speed
      const getDashboardData = db.transaction(async () => {
        const todayStats = await db.prepare(
          `SELECT COUNT(*) as orders, COALESCE(SUM(totalAmount), 0) as revenue
           FROM orders WHERE userId = ? AND date(createdAt) = date(?) AND status != 'cancelled'`
        ).get(userId, today) as { orders: number; revenue: number };

        const monthlyStats = await db.prepare(
          `SELECT COUNT(*) as orders, COALESCE(SUM(totalAmount), 0) as revenue
           FROM orders WHERE userId = ? AND date(createdAt) >= date(?) AND status != 'cancelled'`
        ).get(userId, monthStart) as { orders: number; revenue: number };

        const totalClients = await db.prepare('SELECT COUNT(*) as count FROM clients WHERE userId = ?').get(userId) as { count: number };

        const topProducts = await db.prepare(
          `SELECT oi.productName, SUM(oi.quantity) as totalSold, SUM(oi.totalPrice) as revenue
           FROM order_items oi
           JOIN orders o ON oi.orderId = o.id
           WHERE o.userId = ? AND o.status != 'cancelled'
           GROUP BY oi.productName
           ORDER BY totalSold DESC LIMIT 10`
        ).all(userId) as Array<{ productName: string; totalSold: number; revenue: number }>;

        const revenueByDay = await db.prepare(
          `SELECT date(createdAt) as date, COUNT(*) as orders, COALESCE(SUM(totalAmount), 0) as revenue
           FROM orders WHERE userId = ? AND date(createdAt) >= date(?, '-30 days') AND status != 'cancelled'
           GROUP BY date(createdAt) ORDER BY date(createdAt)`
        ).all(userId, today) as Array<{ date: string; orders: number; revenue: number }>;

        const ordersByStatus = await db.prepare(
          `SELECT status, COUNT(*) as count FROM orders WHERE userId = ? GROUP BY status`
        ).all(userId) as Array<{ status: string; count: number }>;

        const lowStockProducts = await db.prepare(
          `SELECT p.name as productName, pv.size || ' - ' || pv.color as variantInfo, pv.stock
           FROM product_variants pv
           JOIN products p ON pv.productId = p.id
           WHERE p.userId = ? AND pv.stock <= 5 AND p.isActive = 1
           ORDER BY pv.stock ASC LIMIT 20`
        ).all(userId) as Array<{ productName: string; variantInfo: string; stock: number }>;

        // Simple stats for new page with date filtering
        let productSoldQuery = `
          SELECT COALESCE(SUM(quantity), 0) as total FROM order_items oi
          JOIN orders o ON oi.orderId = o.id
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

        const totalProductSold = await db.prepare(productSoldQuery).get(...productSoldParams) as { total: number };

        const totalOrdersCount = await db.prepare(
          `SELECT COUNT(*) as count FROM orders WHERE userId = ? AND status != 'cancelled'`
        ).get(userId) as { count: number };

        // Recettes Prévues (Total amount of all confirmed/pending orders that are not yet paid)
        // Or strictly future revenue from stock? 
        // Based on request "Recettes Prévues", usually means potential revenue from current stock OR pending orders.
        // Let's interpret as "Total revenue of orders not yet cancelled" (Actual + Potential) OR "Total value of stock".
        // Given the context of "Volume commandes", it likely means revenue from orders.
        // Let's assume "Recettes Prévues" = Total Revenue of all active orders (not cancelled).
        const expectedRevenue = await db.prepare(
          `SELECT COALESCE(SUM(totalAmount), 0) as total FROM orders WHERE userId = ? AND status != 'cancelled'`
        ).get(userId) as { total: number };

        return { todayStats, monthlyStats, totalClients, topProducts, revenueByDay, ordersByStatus, lowStockProducts, totalProductSold, totalOrdersCount, expectedRevenue };
      });

      const data = await getDashboardData();

      const response = NextResponse.json({
        todaySales: data.todayStats.orders,
        todayOrders: data.todayStats.orders,
        todayRevenue: data.todayStats.revenue,
        monthlyRevenue: data.monthlyStats.revenue,
        monthlyOrders: data.monthlyStats.orders,
        totalClients: data.totalClients.count,
        topProducts: data.topProducts,
        revenueByDay: data.revenueByDay,
        ordersByStatus: data.ordersByStatus,
        lowStockProducts: data.lowStockProducts,
        // New simple stats
        totalProductSold: data.totalProductSold.total,
        totalOrdersCount: data.totalOrdersCount.count,
        expectedRevenue: data.expectedRevenue.total,
      });

      // Cache dashboard data for 30 seconds to avoid hammering the DB
      response.headers.set('Cache-Control', 'private, max-age=30, stale-while-revalidate=60');
      return response;
    }

    if (type === 'logs') {
      const page = parseInt(searchParams.get('page') || '1');
      const limit = parseInt(searchParams.get('limit') || '100');
      const offset = (page - 1) * limit;

      const logs = await db.prepare(
        'SELECT * FROM activity_logs WHERE userId = ? ORDER BY createdAt DESC LIMIT ? OFFSET ?'
      ).all(userId, limit, offset);

      const total = await db.prepare('SELECT COUNT(*) as count FROM activity_logs WHERE userId = ?').get(userId) as { count: number };

      return NextResponse.json({ logs, total: total.count, page, limit });
    }

    return NextResponse.json({ error: 'Type invalide' }, { status: 400 });
  } catch (error) {
    const errMsg = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const errStack = error instanceof Error ? error.stack : '';
    console.error('Stats error:', error);
    logStatsError(`ERREUR type=${type} userId=${userIdRaw || ''} msg=${errMsg}\n${errStack ? 'STACK: ' + errStack.split('\n').slice(0, 3).join(' | ') : ''}`);
    return NextResponse.json(
      {
        error: process.env.NODE_ENV === 'development'
          ? `Erreur serveur: ${errMsg}`
          : 'Erreur serveur',
      },
      { status: 500 },
    );
  }
}
