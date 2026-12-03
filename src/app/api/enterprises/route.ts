import getDb from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  try {
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const ownerId = searchParams.get('ownerId');

    if (!ownerId) {
      return NextResponse.json({ error: 'Owner ID requis' }, { status: 400 });
    }

    const enterprises = await db.prepare('SELECT id, name, description, logoUrl, themeColor, receiptTemplate, receiptAccentColor, ownerId, createdAt FROM enterprises WHERE ownerId = ? ORDER BY createdAt ASC').all(ownerId);
    
    return NextResponse.json({ enterprises }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Enterprises GET error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const { id, name, description, logoUrl, themeColor, receiptTemplate, receiptAccentColor } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    }

    // Mise à jour partielle : seuls les champs fournis sont modifiés.
    const assignments: string[] = [];
    const params: (string | number)[] = [];

    if (name !== undefined) { assignments.push('name = ?'); params.push(name); }
    if (description !== undefined) { assignments.push('description = ?'); params.push(description || ''); }
    if (logoUrl !== undefined) { assignments.push('logoUrl = ?'); params.push(logoUrl || ''); }
    if (themeColor !== undefined) { assignments.push('themeColor = ?'); params.push(themeColor || 'teal'); }
    if (receiptTemplate !== undefined) { assignments.push('receiptTemplate = ?'); params.push(receiptTemplate); }
    if (receiptAccentColor !== undefined) { assignments.push('receiptAccentColor = ?'); params.push(receiptAccentColor); }

    if (!assignments.length) {
      return NextResponse.json({ error: 'Aucun champ à mettre à jour' }, { status: 400 });
    }

    const query = `UPDATE enterprises SET ${assignments.join(', ')} WHERE id = ?`;
    params.push(id);

    await db.prepare(query).run(...params);

    const updatedEnterprise = await db.prepare('SELECT * FROM enterprises WHERE id = ?').get(id);
    return NextResponse.json({ enterprise: updatedEnterprise });
  } catch (error) {
    console.error('Enterprises PUT error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const db = await getDb();
    const body = await request.json();
    const { name, description, logoUrl, themeColor, ownerId } = body;

    if (!name || !ownerId) {
      return NextResponse.json({ error: 'Nom et Owner ID requis' }, { status: 400 });
    }

    const id = 'ent_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 5);

    await db.prepare('INSERT INTO enterprises (id, name, description, logoUrl, themeColor, ownerId) VALUES (?, ?, ?, ?, ?, ?)').run(
      id, 
      name, 
      description || '', 
      logoUrl || '', 
      themeColor || 'teal', 
      ownerId
    );

    const newEnterprise = await db.prepare('SELECT id, name, description, logoUrl, themeColor, receiptTemplate, receiptAccentColor, ownerId, createdAt FROM enterprises WHERE id = ?').get(id);

    return NextResponse.json({ enterprise: newEnterprise }, { status: 201 });
  } catch (error) {
    console.error('Enterprises POST error:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
