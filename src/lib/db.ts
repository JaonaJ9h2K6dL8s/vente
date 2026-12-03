// Async DB adapter with dual backend:
//  - Cloudflare Workers : D1 binding (env.DB)
//  - Local (next dev / next start / Electron) : better-sqlite3 file DB
//
// The adapter keeps the better-sqlite3 API *shape* (prepare().get/all/run, exec,
// pragma, transaction) but every call is async so the same route code runs on
// both backends.

import bcrypt from 'bcryptjs';

type SqlValue = string | number | bigint | null | Uint8Array;

export interface DbStatement {
  get(...params: any[]): Promise<any>;
  all(...params: any[]): Promise<any[]>;
  run(...params: any[]): Promise<{ changes: number; lastInsertRowid: number | bigint }>;
}

export interface DbAdapter {
  prepare(sql: string): DbStatement;
  exec(sql: string): Promise<unknown>;
  pragma(source: string): Promise<any[]>;
  transaction<T extends (...args: any[]) => any>(fn: T): (...args: Parameters<T>) => Promise<ReturnType<T>>;
}

// ---------------------------------------------------------------------------
// D1 backend (Cloudflare Workers)
// ---------------------------------------------------------------------------

interface D1Like {
  prepare(sql: string): {
    bind(...values: SqlValue[]): {
      first(): Promise<any>;
      all(): Promise<{ results: any[] }>;
      run(): Promise<{ meta: { changes: number; last_row_id: number | bigint } }>;
    };
  };
  exec(sql: string): Promise<unknown>;
}

function createD1Adapter(d1: D1Like): DbAdapter {
  const pragmaTableInfo = (source: string): string | null => {
    const m = source.match(/^table_info\((\w+)\)$/);
    return m ? `SELECT cid, name, type, "notnull" AS notnull, dflt_value, pk FROM pragma_table_info('${m[1]}')` : null;
  };

  return {
    prepare(sql: string): DbStatement {
      return {
        async get(...params: SqlValue[]) {
          const row = await d1.prepare(sql).bind(...(params as any[])).first();
          return row ?? undefined;
        },
        async all(...params: SqlValue[]) {
          const res = await d1.prepare(sql).bind(...(params as any[])).all();
          return res.results;
        },
        async run(...params: SqlValue[]) {
          const res = await d1.prepare(sql).bind(...(params as any[])).run();
          return { changes: res.meta.changes, lastInsertRowid: res.meta.last_row_id };
        },
      };
    },
    exec(sql: string) {
      return d1.exec(sql);
    },
    async pragma(source: string) {
      const translated = pragmaTableInfo(source);
      if (translated) {
        const res = await d1.prepare(translated).bind().all();
        return res.results;
      }
      // Unsupported pragmas are no-ops on D1 (WAL, cache_size, ...)
      return [];
    },
    transaction(fn: any) {
      // D1 has no interactive transactions: statements run sequentially.
      return async (...args: any[]) => fn(...args);
    },
  };
}

// ---------------------------------------------------------------------------
// Local backend (better-sqlite3, loaded lazily so it is never bundled for the Worker)
// ---------------------------------------------------------------------------

interface BetterSqlite3Db {
  prepare(sql: string): {
    get(...params: any[]): any;
    all(...params: any[]): any[];
    run(...params: any[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
  exec(sql: string): unknown;
  pragma(source: string, options?: any): any[];
}

async function loadBetterSqlite3(): Promise<any> {
  // Hidden from bundlers: better-sqlite3 is a native module that only exists
  // in the local Node runtime (dev / Electron), never in the Cloudflare Worker.
  try {
    const req = eval('require') as NodeRequire;
    return req('better-sqlite3');
  } catch {
    const mod: any = await import(/* webpackIgnore: true */ 'better-sqlite3');
    return mod.default ?? mod;
  }
}

async function createLocalAdapter(): Promise<DbAdapter> {
  const Database = await loadBetterSqlite3();

  const fs = await import('fs');
  const path = await import('path');
  const os = await import('os');

  let dbDir = process.env.APP_DATA_DIR
    ? path.resolve(process.env.APP_DATA_DIR)
    : path.join(process.cwd(), 'data');
  let dbPath = path.join(dbDir, 'vente-en-ligne.db');

  if (!fs.existsSync(dbDir)) {
    try {
      fs.mkdirSync(dbDir, { recursive: true });
    } catch (error: unknown) {
      console.error('Failed to create DB directory:', error);
      if (!process.env.APP_DATA_DIR) {
        dbDir = path.join(os.tmpdir(), 'vente-en-ligne-data');
        if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
        dbPath = path.join(dbDir, 'vente-en-ligne.db');
      }
    }
  }

  let raw: BetterSqlite3Db;
  try {
    raw = new Database(dbPath);
  } catch (e: unknown) {
    console.error('Failed to open database:', e);
    const fallbackPath = path.join(process.cwd(), 'vente-en-ligne.db');
    raw = new Database(fallbackPath);
  }

  try {
    raw.pragma('journal_mode = WAL');
    raw.pragma('synchronous = NORMAL');
    raw.pragma('foreign_keys = ON');
    raw.pragma('temp_store = MEMORY');
    raw.pragma('cache_size = -32768');
    raw.pragma('busy_timeout = 5000');
  } catch {}

  return {
    prepare(sql: string): DbStatement {
      return {
        async get(...params: SqlValue[]) {
          return raw.prepare(sql).get(...params);
        },
        async all(...params: SqlValue[]) {
          return raw.prepare(sql).all(...params);
        },
        async run(...params: SqlValue[]) {
          const res = raw.prepare(sql).run(...params);
          return { changes: Number(res.changes), lastInsertRowid: res.lastInsertRowid };
        },
      };
    },
    async exec(sql: string) {
      raw.exec(sql);
    },
    async pragma(source: string) {
      return raw.pragma(source) ?? [];
    },
    transaction(fn: any) {
      return async (...args: any[]) => fn(...args);
    },
  };
}

// ---------------------------------------------------------------------------
// Schema + migrations (identical for both backends, idempotent)
// ---------------------------------------------------------------------------

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'seller',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    facebookPseudo TEXT DEFAULT '',
    nif TEXT DEFAULT '',
    stat TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    address TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    totalPurchases INTEGER DEFAULT 0,
    totalSpent REAL DEFAULT 0,
    isActive INTEGER DEFAULT 1,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    code TEXT DEFAULT '',
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    category TEXT DEFAULT '',
    unit TEXT DEFAULT '',
    imageUrl TEXT DEFAULT '',
    isActive INTEGER DEFAULT 1,
    isSpecialOffer INTEGER DEFAULT 0,
    departmentId TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS product_variants (
    id TEXT PRIMARY KEY,
    productId TEXT NOT NULL,
    size TEXT DEFAULT '',
    color TEXT DEFAULT '',
    price REAL NOT NULL DEFAULT 0,
    purchasePrice REAL NOT NULL DEFAULT 0,
    stock INTEGER NOT NULL DEFAULT 0,
    sku TEXT DEFAULT '',
    FOREIGN KEY (productId) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS live_sessions (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    isActive INTEGER DEFAULT 1,
    startedAt TEXT NOT NULL DEFAULT (datetime('now')),
    endedAt TEXT,
    totalOrders INTEGER DEFAULT 0,
    totalRevenue REAL DEFAULT 0,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    orderNumber TEXT DEFAULT '',
    clientId TEXT NOT NULL,
    clientName TEXT NOT NULL,
    clientFacebook TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    paymentMethod TEXT DEFAULT NULL,
    paymentReference TEXT DEFAULT '',
    deliveryPerson TEXT DEFAULT '',
    totalAmount REAL NOT NULL DEFAULT 0,
    isLiveOrder INTEGER DEFAULT 0,
    liveSessionId TEXT,
    notes TEXT DEFAULT '',
    shippingAddress TEXT DEFAULT '',
    clientPhone TEXT DEFAULT '',
    deliveryDate TEXT DEFAULT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (clientId) REFERENCES clients(id),
    FOREIGN KEY (liveSessionId) REFERENCES live_sessions(id)
  );

  CREATE TABLE IF NOT EXISTS delivery_locations (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    placeName TEXT NOT NULL,
    deliveryPerson TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id TEXT PRIMARY KEY,
    orderId TEXT NOT NULL,
    productId TEXT NOT NULL,
    productName TEXT NOT NULL,
    variantId TEXT NOT NULL,
    variantSize TEXT DEFAULT '',
    variantColor TEXT DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    unitPrice REAL NOT NULL DEFAULT 0,
    totalPrice REAL NOT NULL DEFAULT 0,
    invoiceId TEXT DEFAULT '',
    FOREIGN KEY (orderId) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (productId) REFERENCES products(id),
    FOREIGN KEY (variantId) REFERENCES product_variants(id)
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id TEXT PRIMARY KEY,
    userId TEXT DEFAULT '',
    username TEXT DEFAULT 'system',
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entityId TEXT DEFAULT '',
    details TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS stock_movements (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    productId TEXT NOT NULL,
    variantId TEXT DEFAULT '',
    productCode TEXT DEFAULT '',
    productName TEXT NOT NULL,
    unit TEXT DEFAULT '',
    size TEXT DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 0,
    movementType TEXT NOT NULL DEFAULT 'in',
    reason TEXT DEFAULT '',
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (productId) REFERENCES products(id),
    FOREIGN KEY (variantId) REFERENCES product_variants(id)
  );

  CREATE TABLE IF NOT EXISTS product_serials (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    productId TEXT NOT NULL,
    variantId TEXT NOT NULL,
    serialNumber TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'in_stock',
    movementId TEXT DEFAULT '',
    branchName TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (productId) REFERENCES products(id),
    FOREIGN KEY (variantId) REFERENCES product_variants(id)
  );

  CREATE TABLE IF NOT EXISTS purchase_needs (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    requester TEXT DEFAULT '',
    description TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS purchase_invoices (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    supplier TEXT DEFAULT '',
    invoiceNumber TEXT DEFAULT '',
    invoiceDate TEXT DEFAULT '',
    reference TEXT DEFAULT '',
    departmentId TEXT DEFAULT '',
    paid INTEGER DEFAULT 0,
    paidAmount REAL NOT NULL DEFAULT 0,
    salePaymentAllocations TEXT NOT NULL DEFAULT '{}',
    laborUnitPrice REAL NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS purchase_invoice_items (
    id TEXT PRIMARY KEY,
    invoiceId TEXT NOT NULL,
    productId TEXT NOT NULL,
    variantId TEXT NOT NULL,
    productName TEXT NOT NULL,
    category TEXT DEFAULT '',
    variantSize TEXT DEFAULT '',
    unit TEXT DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 0,
    unitCost REAL NOT NULL DEFAULT 0,
    totalCost REAL NOT NULL DEFAULT 0,
    pricePerMeter REAL DEFAULT NULL,
    lengthMeters REAL DEFAULT NULL,
    description TEXT DEFAULT '',
    FOREIGN KEY (invoiceId) REFERENCES purchase_invoices(id) ON DELETE CASCADE,
    FOREIGN KEY (productId) REFERENCES products(id),
    FOREIGN KEY (variantId) REFERENCES product_variants(id)
  );

  CREATE TABLE IF NOT EXISTS production_needs (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    source TEXT DEFAULT '',
    description TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS production_print_orders (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    requestDate TEXT DEFAULT '',
    requester TEXT DEFAULT '',
    description TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    status TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS production_sewing_entries (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    productId TEXT NOT NULL,
    variantId TEXT NOT NULL,
    productName TEXT NOT NULL,
    variantSize TEXT DEFAULT '',
    productionNumber TEXT DEFAULT '',
    movementId TEXT DEFAULT '',
    chainName TEXT DEFAULT '',
    chiefName TEXT DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (productId) REFERENCES products(id),
    FOREIGN KEY (variantId) REFERENCES product_variants(id)
  );

  CREATE TABLE IF NOT EXISTS pending_deliveries (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    orderId TEXT NOT NULL,
    orderNumber TEXT DEFAULT '',
    clientName TEXT NOT NULL DEFAULT '',
    pendingQuantity INTEGER NOT NULL DEFAULT 0,
    paidAmount REAL NOT NULL DEFAULT 0,
    paymentStatus TEXT NOT NULL DEFAULT 'unpaid',
    limitDate TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (orderId) REFERENCES orders(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS special_offers (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    productId TEXT NOT NULL,
    variantId TEXT NOT NULL,
    name TEXT NOT NULL,
    sourceInvoiceId TEXT NOT NULL DEFAULT '',
    subtotalAmount REAL NOT NULL DEFAULT 0,
    discountAmount REAL NOT NULL DEFAULT 0,
    finalAmount REAL NOT NULL DEFAULT 0,
    createdBy TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (productId) REFERENCES products(id) ON DELETE CASCADE,
    FOREIGN KEY (variantId) REFERENCES product_variants(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS special_offer_items (
    id TEXT PRIMARY KEY,
    offerId TEXT NOT NULL,
    productId TEXT NOT NULL,
    productName TEXT NOT NULL,
    variantId TEXT NOT NULL,
    variantSize TEXT DEFAULT '',
    variantColor TEXT DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 1,
    unitPrice REAL NOT NULL DEFAULT 0,
    totalPrice REAL NOT NULL DEFAULT 0,
    FOREIGN KEY (offerId) REFERENCES special_offers(id) ON DELETE CASCADE,
    FOREIGN KEY (productId) REFERENCES products(id),
    FOREIGN KEY (variantId) REFERENCES product_variants(id)
  );

  CREATE TABLE IF NOT EXISTS enterprises (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    logoUrl TEXT DEFAULT '',
    themeColor TEXT DEFAULT 'teal',
    receiptTemplate TEXT DEFAULT 'clean-light',
    receiptAccentColor TEXT DEFAULT '#4F46E5',
    ownerId TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_form_entries (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    departmentId TEXT DEFAULT '',
    productName TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    unitPrice REAL NOT NULL DEFAULT 0,
    totalAmount REAL NOT NULL DEFAULT 0,
    entryDate TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_form_pending (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    departmentId TEXT DEFAULT '',
    productName TEXT DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 0,
    unitPrice REAL NOT NULL DEFAULT 0,
    totalAmount REAL NOT NULL DEFAULT 0,
    pendingDate TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_form_departments (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    activity TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_form_payments (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    departmentId TEXT DEFAULT '',
    departmentName TEXT DEFAULT '',
    amount REAL NOT NULL DEFAULT 0,
    paymentDate TEXT DEFAULT '',
    note TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS cash_entries (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL DEFAULT '',
    amount REAL NOT NULL DEFAULT 0,
    paymentMethod TEXT NOT NULL DEFAULT 'espece',
    entryDate TEXT NOT NULL DEFAULT '',
    note TEXT DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
`;

const INDEXES_SQL = `
  CREATE INDEX IF NOT EXISTS idx_clients_facebook ON clients(facebookPseudo);
  CREATE INDEX IF NOT EXISTS idx_clients_name ON clients(name);
  CREATE INDEX IF NOT EXISTS idx_clients_user ON clients(userId);
  CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
  CREATE INDEX IF NOT EXISTS idx_products_active ON products(isActive);
  CREATE INDEX IF NOT EXISTS idx_products_user ON products(userId);
  CREATE INDEX IF NOT EXISTS idx_products_department ON products(departmentId);
  CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(productId);
  CREATE INDEX IF NOT EXISTS idx_variants_sku ON product_variants(sku);
  CREATE INDEX IF NOT EXISTS idx_variants_stock ON product_variants(stock) WHERE stock <= 5;
  CREATE INDEX IF NOT EXISTS idx_orders_number ON orders(orderNumber);
  CREATE INDEX IF NOT EXISTS idx_orders_delivery_date ON orders(deliveryDate);
  CREATE INDEX IF NOT EXISTS idx_orders_client ON orders(clientId);
  CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
  CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(createdAt);
  CREATE INDEX IF NOT EXISTS idx_orders_live ON orders(liveSessionId);
  CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(userId);
  CREATE INDEX IF NOT EXISTS idx_orders_status_date ON orders(status, createdAt);
  CREATE INDEX IF NOT EXISTS idx_orders_live_session ON orders(isLiveOrder, liveSessionId);
  CREATE INDEX IF NOT EXISTS idx_delivery_locations_user ON delivery_locations(userId);
  CREATE INDEX IF NOT EXISTS idx_delivery_locations_place ON delivery_locations(placeName);
  CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(orderId);
  CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(productId);
  CREATE INDEX IF NOT EXISTS idx_order_items_variant ON order_items(variantId);
  CREATE INDEX IF NOT EXISTS idx_activity_logs_date ON activity_logs(createdAt);
  CREATE INDEX IF NOT EXISTS idx_activity_logs_entity ON activity_logs(entity);
  CREATE INDEX IF NOT EXISTS idx_live_sessions_active ON live_sessions(isActive);
  CREATE INDEX IF NOT EXISTS idx_live_sessions_user ON live_sessions(userId);
  CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(productId);
  CREATE INDEX IF NOT EXISTS idx_stock_movements_user ON stock_movements(userId);
  CREATE INDEX IF NOT EXISTS idx_stock_movements_date ON stock_movements(createdAt);
  CREATE INDEX IF NOT EXISTS idx_product_serials_user ON product_serials(userId);
  CREATE INDEX IF NOT EXISTS idx_product_serials_status ON product_serials(status);
  CREATE INDEX IF NOT EXISTS idx_product_serials_product ON product_serials(productId);
  CREATE INDEX IF NOT EXISTS idx_product_serials_variant ON product_serials(variantId);
  CREATE INDEX IF NOT EXISTS idx_product_serials_serial ON product_serials(serialNumber);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_product_serials_user_serial ON product_serials(userId, serialNumber);
  CREATE INDEX IF NOT EXISTS idx_purchase_needs_user ON purchase_needs(userId);
  CREATE INDEX IF NOT EXISTS idx_purchase_needs_date ON purchase_needs(createdAt);
  CREATE INDEX IF NOT EXISTS idx_purchase_invoices_user ON purchase_invoices(userId);
  CREATE INDEX IF NOT EXISTS idx_purchase_invoices_date ON purchase_invoices(invoiceDate);
  CREATE INDEX IF NOT EXISTS idx_purchase_invoice_items_invoice ON purchase_invoice_items(invoiceId);
  CREATE INDEX IF NOT EXISTS idx_production_needs_user ON production_needs(userId);
  CREATE INDEX IF NOT EXISTS idx_production_needs_date ON production_needs(createdAt);
  CREATE INDEX IF NOT EXISTS idx_production_print_user ON production_print_orders(userId);
  CREATE INDEX IF NOT EXISTS idx_production_print_date ON production_print_orders(requestDate);
  CREATE INDEX IF NOT EXISTS idx_production_sewing_user ON production_sewing_entries(userId);
  CREATE INDEX IF NOT EXISTS idx_production_sewing_date ON production_sewing_entries(createdAt);
  CREATE INDEX IF NOT EXISTS idx_pending_deliveries_user ON pending_deliveries(userId);
  CREATE INDEX IF NOT EXISTS idx_pending_deliveries_order ON pending_deliveries(orderId);
  CREATE INDEX IF NOT EXISTS idx_pending_deliveries_payment ON pending_deliveries(paymentStatus);
  CREATE INDEX IF NOT EXISTS idx_pending_deliveries_limit_date ON pending_deliveries(limitDate);
  CREATE INDEX IF NOT EXISTS idx_pending_deliveries_created ON pending_deliveries(createdAt);
  CREATE INDEX IF NOT EXISTS idx_special_offers_user ON special_offers(userId);
  CREATE INDEX IF NOT EXISTS idx_special_offers_product ON special_offers(productId);
  CREATE INDEX IF NOT EXISTS idx_special_offer_items_offer ON special_offer_items(offerId);
  CREATE INDEX IF NOT EXISTS idx_order_form_entries_user ON order_form_entries(userId);
  CREATE INDEX IF NOT EXISTS idx_order_form_entries_date ON order_form_entries(entryDate);
  CREATE INDEX IF NOT EXISTS idx_order_form_entries_department ON order_form_entries(departmentId);
  CREATE INDEX IF NOT EXISTS idx_order_form_pending_user ON order_form_pending(userId);
  CREATE INDEX IF NOT EXISTS idx_order_form_pending_date ON order_form_pending(pendingDate);
  CREATE INDEX IF NOT EXISTS idx_order_form_pending_department ON order_form_pending(departmentId);
  CREATE INDEX IF NOT EXISTS idx_order_form_departments_user ON order_form_departments(userId);
  CREATE INDEX IF NOT EXISTS idx_order_form_payments_user ON order_form_payments(userId);
  CREATE INDEX IF NOT EXISTS idx_order_form_payments_department ON order_form_payments(departmentId);
`;

// Columns added by historical migrations on legacy local databases.
const LEGACY_COLUMNS: Record<string, Array<[string, string]>> = {
  clients: [
    ['userId', "TEXT NOT NULL DEFAULT ''"],
    ['nif', "TEXT DEFAULT ''"],
    ['stat', "TEXT DEFAULT ''"],
    ['isActive', 'INTEGER DEFAULT 1'],
    ['createdAt', "TEXT NOT NULL DEFAULT ''"],
    ['updatedAt', "TEXT NOT NULL DEFAULT ''"],
  ],
  products: [
    ['userId', "TEXT NOT NULL DEFAULT ''"],
    ['code', "TEXT DEFAULT ''"],
    ['description', "TEXT DEFAULT ''"],
    ['category', "TEXT DEFAULT ''"],
    ['unit', "TEXT DEFAULT ''"],
    ['imageUrl', "TEXT DEFAULT ''"],
    ['isActive', 'INTEGER DEFAULT 1'],
    ['isSpecialOffer', 'INTEGER DEFAULT 0'],
    ['departmentId', "TEXT DEFAULT ''"],
    ['createdAt', "TEXT NOT NULL DEFAULT ''"],
    ['updatedAt', "TEXT NOT NULL DEFAULT ''"],
  ],
  product_variants: [
    ['productId', "TEXT NOT NULL DEFAULT ''"],
    ['size', "TEXT DEFAULT ''"],
    ['color', "TEXT DEFAULT ''"],
    ['price', 'REAL NOT NULL DEFAULT 0'],
    ['purchasePrice', 'REAL NOT NULL DEFAULT 0'],
    ['stock', 'INTEGER NOT NULL DEFAULT 0'],
    ['sku', "TEXT DEFAULT ''"],
  ],
  orders: [
    ['userId', "TEXT NOT NULL DEFAULT ''"],
    ['orderNumber', "TEXT DEFAULT ''"],
    ['clientName', "TEXT NOT NULL DEFAULT ''"],
    ['clientFacebook', "TEXT DEFAULT ''"],
    ['status', "TEXT NOT NULL DEFAULT 'pending'"],
    ['paymentMethod', 'TEXT DEFAULT NULL'],
    ['paymentReference', "TEXT DEFAULT ''"],
    ['deliveryPerson', "TEXT DEFAULT ''"],
    ['totalAmount', 'REAL NOT NULL DEFAULT 0'],
    ['isLiveOrder', 'INTEGER DEFAULT 0'],
    ['liveSessionId', 'TEXT DEFAULT NULL'],
    ['notes', "TEXT DEFAULT ''"],
    ['shippingAddress', "TEXT DEFAULT ''"],
    ['clientPhone', "TEXT DEFAULT ''"],
    ['deliveryDate', 'TEXT DEFAULT NULL'],
    ['createdAt', "TEXT NOT NULL DEFAULT ''"],
    ['updatedAt', "TEXT NOT NULL DEFAULT ''"],
  ],
  order_items: [
    ['productName', "TEXT NOT NULL DEFAULT ''"],
    ['variantSize', "TEXT DEFAULT ''"],
    ['variantColor', "TEXT DEFAULT ''"],
    ['unitPrice', 'REAL NOT NULL DEFAULT 0'],
    ['totalPrice', 'REAL NOT NULL DEFAULT 0'],
    ['quantity', 'INTEGER NOT NULL DEFAULT 1'],
    ['invoiceId', "TEXT DEFAULT ''"],
  ],
  live_sessions: [
    ['userId', "TEXT NOT NULL DEFAULT ''"],
    ['createdAt', "TEXT NOT NULL DEFAULT ''"],
    ['updatedAt', "TEXT NOT NULL DEFAULT ''"],
  ],
  delivery_locations: [
    ['userId', "TEXT NOT NULL DEFAULT ''"],
    ['deliveryPerson', "TEXT NOT NULL DEFAULT ''"],
    ['createdAt', "TEXT NOT NULL DEFAULT ''"],
    ['updatedAt', "TEXT NOT NULL DEFAULT ''"],
  ],
  enterprises: [
    ['description', "TEXT DEFAULT ''"],
    ['logoUrl', "TEXT DEFAULT ''"],
    ['themeColor', "TEXT DEFAULT 'teal'"],
    ['receiptTemplate', "TEXT DEFAULT 'clean-light'"],
    ['receiptAccentColor', "TEXT DEFAULT '#4F46E5'"],
  ],
  order_form_entries: [['departmentId', "TEXT DEFAULT ''"]],
  order_form_pending: [['departmentId', "TEXT DEFAULT ''"]],
  production_sewing_entries: [
    ['productionNumber', "TEXT DEFAULT ''"],
    ['movementId', "TEXT DEFAULT ''"],
  ],
  pending_deliveries: [['paidAmount', 'REAL NOT NULL DEFAULT 0']],
  special_offers: [['sourceInvoiceId', "TEXT NOT NULL DEFAULT ''"]],
  purchase_invoices: [
    ['reference', "TEXT DEFAULT ''"],
    ['departmentId', "TEXT DEFAULT ''"],
    ['paid', 'INTEGER DEFAULT 0'],
    ['paidAmount', 'REAL NOT NULL DEFAULT 0'],
    ['salePaymentAllocations', "TEXT NOT NULL DEFAULT '{}'"],
    ['laborUnitPrice', 'REAL NOT NULL DEFAULT 0'],
  ],
  purchase_invoice_items: [['description', "TEXT DEFAULT ''"], ['category', "TEXT DEFAULT ''"], ['pricePerMeter', 'REAL DEFAULT NULL'], ['lengthMeters', 'REAL DEFAULT NULL']],
};

async function runSqlScript(db: DbAdapter, sql: string) {
  // Split on ';' outside single quotes and run each statement separately.
  // D1's exec() mangles multi-statement SQL, so we never rely on it here.
  let current = '';
  let inQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inQuote && sql[i + 1] === "'") {
        current += "''";
        i++;
        continue;
      }
      inQuote = !inQuote;
    }
    if (ch === ';' && !inQuote) {
      const stmt = current.trim();
      if (stmt) await db.prepare(stmt).run();
      current = '';
      continue;
    }
    current += ch;
  }
  const rest = current.trim();
  if (rest) await db.prepare(rest).run();
}

async function initializeAndMigrate(db: DbAdapter) {
  await runSqlScript(db, SCHEMA_SQL);

  // Seed default admin user if none exists
  const userCount = (await db.prepare('SELECT COUNT(*) as count FROM users').get()) as { count: number };
  if (userCount.count === 0) {
    const hashedPassword = bcrypt.hashSync('admin123', 10);
    await db.prepare('INSERT INTO users (id, username, password, role) VALUES (?, ?, ?, ?)').run('usr_admin', 'admin', hashedPassword, 'admin');
  }
  const adminUser = (await db.prepare('SELECT id FROM users WHERE username = ?').get('admin')) as { id: string } | undefined;
  if (!adminUser) {
    const hashedPassword = bcrypt.hashSync('admin123', 10);
    await db.prepare('INSERT INTO users (id, username, password, role) VALUES (?, ?, ?, ?)').run('usr_admin', 'admin', hashedPassword, 'admin');
  }

  // Add missing columns on legacy databases
  for (const [table, columns] of Object.entries(LEGACY_COLUMNS)) {
    try {
      const info = (await db.pragma(`table_info(${table})`)) as Array<{ name: string }>;
      if (info.length === 0) continue; // table does not exist yet
      const names = new Set(info.map((c) => c.name));
      for (const [col, ddl] of columns) {
        if (!names.has(col)) {
          await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`).run();
        }
      }
    } catch (e) {
      console.error(`Column migration error for ${table}:`, e);
    }
  }

  // Backfill defaults on legacy databases
  await runSqlScript(db, `
    UPDATE clients SET userId = 'usr_admin' WHERE userId IS NULL OR userId = '';
    UPDATE clients SET createdAt = datetime('now') WHERE createdAt IS NULL OR createdAt = '';
    UPDATE clients SET updatedAt = datetime('now') WHERE updatedAt IS NULL OR updatedAt = '';
    UPDATE products SET userId = 'usr_admin' WHERE userId IS NULL OR userId = '';
    UPDATE products SET createdAt = datetime('now') WHERE createdAt IS NULL OR createdAt = '';
    UPDATE products SET updatedAt = datetime('now') WHERE updatedAt IS NULL OR updatedAt = '';
    UPDATE orders SET userId = 'usr_admin' WHERE userId IS NULL OR userId = '';
    UPDATE orders SET createdAt = datetime('now') WHERE createdAt IS NULL OR createdAt = '';
    UPDATE orders SET updatedAt = datetime('now') WHERE updatedAt IS NULL OR updatedAt = '';
    UPDATE live_sessions SET userId = 'usr_admin' WHERE userId IS NULL OR userId = '';
    UPDATE live_sessions SET createdAt = datetime('now') WHERE createdAt IS NULL OR createdAt = '';
    UPDATE live_sessions SET updatedAt = datetime('now') WHERE updatedAt IS NULL OR updatedAt = '';
    UPDATE delivery_locations SET userId = 'usr_admin' WHERE userId IS NULL OR userId = '';
    UPDATE delivery_locations SET createdAt = datetime('now') WHERE createdAt IS NULL OR createdAt = '';
    UPDATE delivery_locations SET updatedAt = datetime('now') WHERE updatedAt IS NULL OR updatedAt = '';
    UPDATE activity_logs SET userId = 'usr_admin' WHERE userId IS NULL OR userId = '';
  `);

  await runSqlScript(db, INDEXES_SQL);

  // Multi-enterprise migration: ensure each user owns a default enterprise
  try {
    const users = (await db.prepare('SELECT id, username FROM users').all()) as Array<{ id: string; username: string }>;
    const userTables = [
      'clients', 'products', 'orders', 'live_sessions', 'stock_movements',
      'activity_logs', 'product_serials', 'purchase_needs', 'purchase_invoices',
      'production_needs', 'production_print_orders', 'production_sewing_entries',
      'pending_deliveries', 'special_offers',
    ];
    for (const user of users) {
      const entCount = (await db.prepare('SELECT COUNT(*) as count FROM enterprises WHERE ownerId = ?').get(user.id)) as { count: number };
      if (entCount.count === 0) {
        const entId = 'ent_' + user.id;
        console.log(`Creating default enterprise for user ${user.username}`);
        await db.prepare('INSERT INTO enterprises (id, name, description, ownerId) VALUES (?, ?, ?, ?)').run(entId, 'Principale', 'Mon entreprise principale', user.id);
        for (const table of userTables) {
          try {
            await db.prepare(`UPDATE ${table} SET userId = ? WHERE userId = ?`).run(entId, user.id);
          } catch {
            // Ignore: table may be missing or empty
          }
        }
      }
    }
  } catch (e) {
    console.error('Enterprise migration error:', e);
  }
}

// ---------------------------------------------------------------------------
// Singleton access
// ---------------------------------------------------------------------------

let cachedDb: Promise<DbAdapter> | null = null;

async function resolveD1(): Promise<D1Like | null> {
  // @opennextjs/cloudflare stores the request context on a global symbol
  // (see .open-next/cloudflare/init.js). Reading the symbol directly avoids
  // importing the package at runtime (which would create a second module
  // instance inside the Next server bundle).
  try {
    const ctx = (globalThis as any)[Symbol.for('__cloudflare-context__')];
    const env = ctx?.env ?? ctx?.data?.env;
    return env?.DB ?? null;
  } catch {
    return null;
  }
}

async function createDb(): Promise<DbAdapter> {
  const d1 = await resolveD1();
  const adapter = d1 ? createD1Adapter(d1) : await createLocalAdapter();
  await initializeAndMigrate(adapter);
  return adapter;
}

export default function getDb(): Promise<DbAdapter> {
  if (!cachedDb) {
    cachedDb = createDb().catch((e) => {
      cachedDb = null;
      throw e;
    });
  }
  return cachedDb;
}

export function closeDb() {
  // Kept for compatibility; both backends manage their own lifecycle.
}
