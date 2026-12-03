/**
 * Export the local SQLite database to a D1-compatible SQL file.
 * Usage: node scripts/export-sqlite-to-d1.js
 * Then:  npx wrangler d1 execute gestion-vente-en-ligne-db --remote --file=./export/d1-data.sql
 */
const path = require('path');
const fs = require('fs');

const Database = require('better-sqlite3');

const DB_PATH = process.argv[2] || path.join(process.cwd(), 'data', 'vente-en-ligne.db');
const OUT_DIR = path.join(process.cwd(), 'export');
const OUT_FILE = path.join(OUT_DIR, 'd1-data.sql');

if (!fs.existsSync(DB_PATH)) {
  console.error(`Database not found: ${DB_PATH}`);
  process.exit(1);
}

const db = new Database(DB_PATH, { readonly: true });

const TABLES = [
  'users', 'enterprises', 'clients', 'products', 'product_variants',
  'live_sessions', 'orders', 'order_items', 'delivery_locations',
  'activity_logs', 'stock_movements', 'product_serials',
  'purchase_needs', 'purchase_invoices', 'purchase_invoice_items',
  'production_needs', 'production_print_orders', 'production_sewing_entries',
  'pending_deliveries', 'special_offers', 'special_offer_items',
  'order_form_entries', 'order_form_pending', 'order_form_departments',
  'order_form_payments', 'cash_entries',
];

function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'bigint') return String(value);
  if (Buffer.isBuffer(value)) {
    return `X'${value.toString('hex')}'`;
  }
  const s = String(value);
  return `'${s.replace(/'/g, "''")}'`;
}

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

const lines = [];
lines.push('-- D1 data export from local SQLite');
lines.push(`-- Source: ${DB_PATH}`);
lines.push(`-- Generated: ${new Date().toISOString()}`);
lines.push('PRAGMA foreign_keys = OFF;');
lines.push('');

let totalRows = 0;
for (const table of TABLES) {
  const exists = db.prepare(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`
  ).get(table);
  if (!exists) {
    console.log(`- skip (missing): ${table}`);
    continue;
  }
  const rows = db.prepare(`SELECT * FROM ${table}`).all();
  if (rows.length === 0) {
    console.log(`- empty: ${table}`);
    continue;
  }
  const cols = Object.keys(rows[0]);
  lines.push(`-- ==== ${table} (${rows.length} rows) ====`);
  // Chunk inserts so each statement stays well under D1 limits
  const CHUNK = 40;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const values = chunk.map(
      (row) => `(${cols.map((c) => sqlLiteral(row[c])).join(', ')})`
    );
    lines.push(
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES\n  ${values.join(',\n  ')};`
    );
  }
  lines.push('');
  totalRows += rows.length;
  console.log(`✓ ${table}: ${rows.length} rows`);
}

lines.push('PRAGMA foreign_keys = ON;');
fs.writeFileSync(OUT_FILE, lines.join('\n'), 'utf8');

console.log(`\nDone. ${totalRows} rows exported to ${OUT_FILE}`);
db.close();
