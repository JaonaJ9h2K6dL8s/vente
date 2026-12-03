PRAGMA foreign_keys = OFF;
CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'seller',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE TABLE clients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      facebookPseudo TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      totalPurchases INTEGER DEFAULT 0,
      totalSpent REAL DEFAULT 0,
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
    , userId TEXT NOT NULL DEFAULT '', nif TEXT DEFAULT '', stat TEXT DEFAULT '', isActive INTEGER DEFAULT 1, boutiqueId TEXT DEFAULT '');

CREATE TABLE products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      category TEXT DEFAULT '',
      imageUrl TEXT DEFAULT '',
      isActive INTEGER DEFAULT 1,
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
    , userId TEXT NOT NULL DEFAULT '', code TEXT DEFAULT '', unit TEXT DEFAULT '', isSpecialOffer INTEGER DEFAULT 0, boutiqueId TEXT DEFAULT '', departmentId TEXT DEFAULT '');

CREATE TABLE product_variants (
      id TEXT PRIMARY KEY,
      productId TEXT NOT NULL,
      size TEXT DEFAULT '',
      color TEXT DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0,
      sku TEXT DEFAULT '', purchasePrice REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (productId) REFERENCES products(id) ON DELETE CASCADE
    );

CREATE TABLE live_sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      isActive INTEGER DEFAULT 1,
      startedAt TEXT NOT NULL DEFAULT (datetime('now')),
      endedAt TEXT,
      totalOrders INTEGER DEFAULT 0,
      totalRevenue REAL DEFAULT 0
    , userId TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL DEFAULT '', updatedAt TEXT NOT NULL DEFAULT '');

CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      orderNumber TEXT DEFAULT '',
      clientId TEXT NOT NULL,
      clientName TEXT NOT NULL,
      clientFacebook TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      totalAmount REAL NOT NULL DEFAULT 0,
      isLiveOrder INTEGER DEFAULT 0,
      liveSessionId TEXT,
      notes TEXT DEFAULT '',
      shippingAddress TEXT DEFAULT '',
      clientPhone TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now')), deliveryDate TEXT DEFAULT NULL, userId TEXT NOT NULL DEFAULT '', paymentMethod TEXT DEFAULT NULL, deliveryPerson TEXT DEFAULT '', paymentReference TEXT DEFAULT '', boutiqueId TEXT DEFAULT '',
      FOREIGN KEY (clientId) REFERENCES clients(id),
      FOREIGN KEY (liveSessionId) REFERENCES live_sessions(id)
    );

CREATE TABLE order_items (
      id TEXT PRIMARY KEY,
      orderId TEXT NOT NULL,
      productId TEXT NOT NULL,
      productName TEXT NOT NULL,
      variantId TEXT NOT NULL,
      variantSize TEXT DEFAULT '',
      variantColor TEXT DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1,
      unitPrice REAL NOT NULL DEFAULT 0,
      totalPrice REAL NOT NULL DEFAULT 0, invoiceId TEXT DEFAULT '',
      FOREIGN KEY (orderId) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (productId) REFERENCES products(id),
      FOREIGN KEY (variantId) REFERENCES product_variants(id)
    );

CREATE TABLE activity_logs (
      id TEXT PRIMARY KEY,
      userId TEXT DEFAULT '',
      username TEXT DEFAULT 'system',
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entityId TEXT DEFAULT '',
      details TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE INDEX idx_clients_facebook ON clients(facebookPseudo);

CREATE INDEX idx_clients_name ON clients(name);

CREATE INDEX idx_products_category ON products(category);

CREATE INDEX idx_products_active ON products(isActive);

CREATE INDEX idx_variants_product ON product_variants(productId);

CREATE INDEX idx_variants_sku ON product_variants(sku);

CREATE INDEX idx_orders_client ON orders(clientId);

CREATE INDEX idx_orders_status ON orders(status);

CREATE INDEX idx_orders_date ON orders(createdAt);

CREATE INDEX idx_orders_live ON orders(liveSessionId);

CREATE INDEX idx_order_items_order ON order_items(orderId);

CREATE INDEX idx_activity_logs_date ON activity_logs(createdAt);

CREATE INDEX idx_activity_logs_entity ON activity_logs(entity);

CREATE INDEX idx_orders_status_date ON orders(status, createdAt);

CREATE INDEX idx_orders_live_session ON orders(isLiveOrder, liveSessionId);

CREATE INDEX idx_order_items_product ON order_items(productId);

CREATE INDEX idx_order_items_variant ON order_items(variantId);

CREATE INDEX idx_variants_stock ON product_variants(stock) WHERE stock <= 5;

CREATE INDEX idx_live_sessions_active ON live_sessions(isActive);

CREATE INDEX idx_orders_number ON orders(orderNumber);

CREATE INDEX idx_orders_delivery_date ON orders(deliveryDate);

CREATE INDEX idx_clients_user ON clients(userId);

CREATE INDEX idx_products_user ON products(userId);

CREATE INDEX idx_orders_user ON orders(userId);

CREATE INDEX idx_live_sessions_user ON live_sessions(userId);

CREATE TABLE stock_movements (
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

CREATE TABLE purchase_needs (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      requester TEXT DEFAULT '',
      description TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE TABLE purchase_invoices (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      supplier TEXT DEFAULT '',
      invoiceNumber TEXT DEFAULT '',
      invoiceDate TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    , reference TEXT DEFAULT '', departmentId TEXT DEFAULT '', paid INTEGER DEFAULT 0, paidAmount REAL NOT NULL DEFAULT 0);

CREATE TABLE purchase_invoice_items (
      id TEXT PRIMARY KEY,
      invoiceId TEXT NOT NULL,
      productId TEXT NOT NULL,
      variantId TEXT NOT NULL,
      productName TEXT NOT NULL,
      variantSize TEXT DEFAULT '',
      unit TEXT DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 0,
      unitCost REAL NOT NULL DEFAULT 0,
      totalCost REAL NOT NULL DEFAULT 0, description TEXT DEFAULT '',
      FOREIGN KEY (invoiceId) REFERENCES purchase_invoices(id) ON DELETE CASCADE,
      FOREIGN KEY (productId) REFERENCES products(id),
      FOREIGN KEY (variantId) REFERENCES product_variants(id)
    );

CREATE TABLE production_needs (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      source TEXT DEFAULT '',
      description TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      createdBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE TABLE production_print_orders (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      requestDate TEXT DEFAULT '',
      requester TEXT DEFAULT '',
      description TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      status TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE INDEX idx_stock_movements_product ON stock_movements(productId);

CREATE INDEX idx_stock_movements_user ON stock_movements(userId);

CREATE INDEX idx_stock_movements_date ON stock_movements(createdAt);

CREATE INDEX idx_purchase_needs_user ON purchase_needs(userId);

CREATE INDEX idx_purchase_needs_date ON purchase_needs(createdAt);

CREATE INDEX idx_purchase_invoices_user ON purchase_invoices(userId);

CREATE INDEX idx_purchase_invoices_date ON purchase_invoices(invoiceDate);

CREATE INDEX idx_purchase_invoice_items_invoice ON purchase_invoice_items(invoiceId);

CREATE INDEX idx_production_needs_user ON production_needs(userId);

CREATE INDEX idx_production_needs_date ON production_needs(createdAt);

CREATE INDEX idx_production_print_user ON production_print_orders(userId);

CREATE INDEX idx_production_print_date ON production_print_orders(requestDate);

CREATE TABLE production_sewing_entries (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      productId TEXT NOT NULL,
      variantId TEXT NOT NULL,
      productName TEXT NOT NULL,
      variantSize TEXT DEFAULT '',
      chainName TEXT DEFAULT '',
      chiefName TEXT DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      createdBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now')), productionNumber TEXT DEFAULT '', movementId TEXT DEFAULT '',
      FOREIGN KEY (productId) REFERENCES products(id),
      FOREIGN KEY (variantId) REFERENCES product_variants(id)
    );

CREATE INDEX idx_production_sewing_user ON production_sewing_entries(userId);

CREATE INDEX idx_production_sewing_date ON production_sewing_entries(createdAt);

CREATE TABLE product_serials (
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

CREATE INDEX idx_product_serials_user ON product_serials(userId);

CREATE INDEX idx_product_serials_status ON product_serials(status);

CREATE INDEX idx_product_serials_product ON product_serials(productId);

CREATE INDEX idx_product_serials_variant ON product_serials(variantId);

CREATE INDEX idx_product_serials_serial ON product_serials(serialNumber);

CREATE UNIQUE INDEX idx_product_serials_user_serial ON product_serials(userId, serialNumber);

CREATE TABLE delivery_locations (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      placeName TEXT NOT NULL,
      deliveryPerson TEXT NOT NULL DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE INDEX idx_delivery_locations_user ON delivery_locations(userId);

CREATE INDEX idx_delivery_locations_place ON delivery_locations(placeName);

CREATE TABLE pending_deliveries (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      orderId TEXT NOT NULL,
      orderNumber TEXT DEFAULT '',
      clientName TEXT NOT NULL DEFAULT '',
      pendingQuantity INTEGER NOT NULL DEFAULT 0,
      paymentStatus TEXT NOT NULL DEFAULT 'unpaid',
      limitDate TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now')), paidAmount REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (orderId) REFERENCES orders(id) ON DELETE CASCADE
    );

CREATE INDEX idx_pending_deliveries_user ON pending_deliveries(userId);

CREATE INDEX idx_pending_deliveries_order ON pending_deliveries(orderId);

CREATE INDEX idx_pending_deliveries_payment ON pending_deliveries(paymentStatus);

CREATE INDEX idx_pending_deliveries_limit_date ON pending_deliveries(limitDate);

CREATE INDEX idx_pending_deliveries_created ON pending_deliveries(createdAt);

CREATE TABLE client_coordinate_images (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      clientName TEXT NOT NULL DEFAULT '',
      fileName TEXT NOT NULL DEFAULT '',
      mimeType TEXT NOT NULL DEFAULT 'image/jpeg',
      imageData TEXT NOT NULL DEFAULT '',
      orderIndex INTEGER NOT NULL DEFAULT 0,
      source TEXT DEFAULT 'mobile',
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE INDEX idx_client_coordinate_images_user ON client_coordinate_images(userId);

CREATE INDEX idx_client_coordinate_images_client ON client_coordinate_images(clientName);

CREATE TABLE special_offers (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      productId TEXT NOT NULL,
      variantId TEXT NOT NULL,
      name TEXT NOT NULL,
      subtotalAmount REAL NOT NULL DEFAULT 0,
      discountAmount REAL NOT NULL DEFAULT 0,
      finalAmount REAL NOT NULL DEFAULT 0,
      createdBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (productId) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (variantId) REFERENCES product_variants(id) ON DELETE CASCADE
    );

CREATE TABLE special_offer_items (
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

CREATE INDEX idx_special_offers_user ON special_offers(userId);

CREATE INDEX idx_special_offers_product ON special_offers(productId);

CREATE INDEX idx_special_offer_items_offer ON special_offer_items(offerId);

CREATE TABLE boutiques (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      color TEXT DEFAULT '',
      isDefault INTEGER DEFAULT 0,
      isActive INTEGER DEFAULT 1,
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE INDEX idx_boutiques_user ON boutiques(userId);

CREATE INDEX idx_boutiques_active ON boutiques(isActive);

CREATE INDEX idx_boutiques_default ON boutiques(isDefault);

CREATE INDEX idx_clients_boutique ON clients(boutiqueId);

CREATE INDEX idx_products_boutique ON products(boutiqueId);

CREATE INDEX idx_orders_boutique ON orders(boutiqueId);

CREATE TABLE enterprises (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      ownerId TEXT NOT NULL,
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    , description TEXT DEFAULT '', logoUrl TEXT DEFAULT '', themeColor TEXT DEFAULT 'teal', receiptTemplate TEXT DEFAULT 'clean-light', receiptAccentColor TEXT DEFAULT '#4F46E5');

CREATE TABLE order_form_entries (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      productName TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      unitPrice REAL NOT NULL DEFAULT 0,
      totalAmount REAL NOT NULL DEFAULT 0,
      entryDate TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    , departmentId TEXT DEFAULT '');

CREATE TABLE order_form_pending (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      productName TEXT DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 0,
      unitPrice REAL NOT NULL DEFAULT 0,
      totalAmount REAL NOT NULL DEFAULT 0,
      pendingDate TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    , departmentId TEXT DEFAULT '');

CREATE TABLE order_form_departments (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      activity TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE TABLE order_form_payments (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      departmentId TEXT DEFAULT '',
      departmentName TEXT DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      paymentDate TEXT DEFAULT '',
      note TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

CREATE INDEX idx_order_form_entries_user ON order_form_entries(userId);

CREATE INDEX idx_order_form_entries_date ON order_form_entries(entryDate);

CREATE INDEX idx_order_form_pending_user ON order_form_pending(userId);

CREATE INDEX idx_order_form_pending_date ON order_form_pending(pendingDate);

CREATE INDEX idx_order_form_departments_user ON order_form_departments(userId);

CREATE INDEX idx_order_form_payments_user ON order_form_payments(userId);

CREATE INDEX idx_order_form_payments_department ON order_form_payments(departmentId);

CREATE INDEX idx_order_form_entries_department ON order_form_entries(departmentId);

CREATE INDEX idx_order_form_pending_department ON order_form_pending(departmentId);

CREATE INDEX idx_products_department ON products(departmentId);

CREATE TABLE cash_entries (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      paymentMethod TEXT NOT NULL DEFAULT 'espece',
      entryDate TEXT NOT NULL DEFAULT '',
      note TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );
