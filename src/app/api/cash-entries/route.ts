import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';

const PAYMENT_METHODS = ['espece', 'mvola', 'orange_money', 'airtel_money'] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && (PAYMENT_METHODS as readonly string[]).includes(value);
}

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId') || '';
    const dateFrom = searchParams.get('dateFrom') || '';
    const dateTo = searchParams.get('dateTo') || '';
    const paymentMethod = searchParams.get('paymentMethod') || '';

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    let whereClause = 'WHERE userId = ?';
    const params: unknown[] = [userId];

    if (dateFrom) {
      whereClause += ' AND entryDate >= ?';
      params.push(dateFrom);
    }
    if (dateTo) {
      whereClause += ' AND entryDate <= ?';
      params.push(dateTo);
    }
    if (paymentMethod) {
      whereClause += ' AND paymentMethod = ?';
      params.push(paymentMethod);
    }

    const entries = await db.prepare(
      `SELECT * FROM cash_entries ${whereClause} ORDER BY entryDate DESC, createdAt DESC`
    ).all(...params) as Array<{
      id: string;
      userId: string;
      amount: number;
      paymentMethod: string;
      entryDate: string;
      note: string;
      createdAt: string;
    }>;

    const totalAmount = entries.reduce((sum, e) => sum + Number(e.amount || 0), 0);

    return NextResponse.json({ entries, totalAmount }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Cash entries GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const userId = body.userId || '';

    if (!userId) {
      return NextResponse.json({ error: 'Utilisateur requis' }, { status: 400 });
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Montant invalide' }, { status: 400 });
    }
    if (!isPaymentMethod(body.paymentMethod)) {
      return NextResponse.json({ error: 'Mode de paiement invalide' }, { status: 400 });
    }

    const entryDate = String(body.entryDate || '').trim();
    if (!entryDate) {
      return NextResponse.json({ error: 'Date requise' }, { status: 400 });
    }

    const id = uuidv4();
    await db.prepare(
      `INSERT INTO cash_entries (id, userId, amount, paymentMethod, entryDate, note)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, userId, amount, body.paymentMethod, entryDate, String(body.note || ''));

    const entry = await db.prepare('SELECT * FROM cash_entries WHERE id = ?').get(id);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (error) {
    console.error('Cash entries POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id') || '';
    const userId = searchParams.get('userId') || '';

    if (!id || !userId) {
      return NextResponse.json({ error: 'Paramètres requis' }, { status: 400 });
    }

    const result = await db.prepare('DELETE FROM cash_entries WHERE id = ? AND userId = ?').run(id, userId);
    if (result.changes === 0) {
      return NextResponse.json({ error: 'Entrée introuvable' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Cash entries DELETE error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
