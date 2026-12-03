import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

const TYPES = ['entry', 'pending', 'department', 'payment'] as const;
type OrderFormType = (typeof TYPES)[number];

function isOrderFormType(value: unknown): value is OrderFormType {
  return typeof value === 'string' && (TYPES as readonly string[]).includes(value);
}

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId') || '';
    const departmentId = searchParams.get('departmentId') || '';

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    const deptClause = departmentId ? 'AND departmentId = ?' : '';
    const entryParams = departmentId ? [userId, departmentId] : [userId];
    const pendingParams = departmentId ? [userId, departmentId] : [userId];
    const paymentParams = departmentId ? [userId, departmentId] : [userId];

    const entries = await db.prepare(
      `SELECT * FROM order_form_entries WHERE userId = ? ${deptClause} ORDER BY entryDate DESC, createdAt DESC`
    ).all(...entryParams);
    const pending = await db.prepare(
      `SELECT * FROM order_form_pending WHERE userId = ? ${deptClause} ORDER BY pendingDate DESC, createdAt DESC`
    ).all(...pendingParams);
    const departments = await db.prepare(
      'SELECT * FROM order_form_departments WHERE userId = ? ORDER BY createdAt ASC'
    ).all(userId);
    const payments = await db.prepare(
      `SELECT * FROM order_form_payments WHERE userId = ? ${deptClause} ORDER BY paymentDate DESC, createdAt DESC`
    ).all(...paymentParams);

    return NextResponse.json({ entries, pending, departments, payments }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Order form GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const userId = body.userId || '';
    const type = body.type;

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }
    if (!isOrderFormType(type)) {
      return NextResponse.json({ error: 'Type invalide' }, { status: 400 });
    }

    const id = uuidv4();

    if (type === 'entry') {
      const productName = String(body.productName || '').trim();
      const quantity = Math.max(0, Math.floor(Number(body.quantity) || 0));
      const unitPrice = Math.max(0, Number(body.unitPrice) || 0);
      if (!productName) {
        return NextResponse.json({ error: 'Produit requis' }, { status: 400 });
      }
      await db.prepare(
        `INSERT INTO order_form_entries (id, userId, departmentId, productName, quantity, unitPrice, totalAmount, entryDate, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, userId, String(body.departmentId || ''), productName, quantity, unitPrice, quantity * unitPrice, String(body.entryDate || ''), String(body.notes || ''));
      return NextResponse.json({ id }, { status: 201 });
    }

    if (type === 'pending') {
      const productName = String(body.productName || '').trim();
      const quantity = Math.max(0, Math.floor(Number(body.quantity) || 0));
      const unitPrice = Math.max(0, Number(body.unitPrice) || 0);
      await db.prepare(
        `INSERT INTO order_form_pending (id, userId, departmentId, productName, quantity, unitPrice, totalAmount, pendingDate, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, userId, String(body.departmentId || ''), productName, quantity, unitPrice, quantity * unitPrice, String(body.pendingDate || ''), String(body.notes || ''));
      return NextResponse.json({ id }, { status: 201 });
    }

    if (type === 'department') {
      const name = String(body.name || '').trim();
      if (!name) {
        return NextResponse.json({ error: 'Nom du département requis' }, { status: 400 });
      }
      await db.prepare(
        'INSERT INTO order_form_departments (id, userId, name, activity) VALUES (?, ?, ?, ?)'
      ).run(id, userId, name, String(body.activity || ''));
      return NextResponse.json({ id }, { status: 201 });
    }

    // type === 'payment'
    const departmentId = String(body.departmentId || '');
    const amount = Math.max(0, Number(body.amount) || 0);
    let departmentName = String(body.departmentName || '');
    if (departmentId && !departmentName) {
      const dept = await db.prepare('SELECT name FROM order_form_departments WHERE id = ? AND userId = ?').get(departmentId, userId) as { name: string } | undefined;
      departmentName = dept?.name || '';
    }
    await db.prepare(
      `INSERT INTO order_form_payments (id, userId, departmentId, departmentName, amount, paymentDate, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, userId, departmentId, departmentName, amount, String(body.paymentDate || ''), String(body.note || ''));
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    console.error('Order form POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const userId = searchParams.get('userId') || '';
    const type = searchParams.get('type');

    if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    if (!userId) return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    if (!isOrderFormType(type)) {
      return NextResponse.json({ error: 'Type invalide' }, { status: 400 });
    }

    const tableMap: Record<OrderFormType, string> = {
      entry: 'order_form_entries',
      pending: 'order_form_pending',
      department: 'order_form_departments',
      payment: 'order_form_payments',
    };

    await db.prepare(`DELETE FROM ${tableMap[type]} WHERE id = ? AND userId = ?`).run(id, userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Order form DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
