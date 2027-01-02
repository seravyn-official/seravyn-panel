
"use strict";

import { db } from "../config/database.js";

/* =====================================
   SERAVYN PANEL
   DATABASE SCHEMA
===================================== */

const schema = [

  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    mobile TEXT,
    password_hash TEXT NOT NULL,
    balance REAL NOT NULL DEFAULT 0,
    is_blocked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    username TEXT NOT NULL UNIQUE,
    email TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    provider_price REAL NOT NULL DEFAULT 0,
    selling_price REAL NOT NULL DEFAULT 0,
    profit REAL NOT NULL DEFAULT 0,
    min_qty INTEGER NOT NULL DEFAULT 1,
    max_qty INTEGER NOT NULL DEFAULT 1000,
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL,
    service_id INTEGER,
    service_name TEXT NOT NULL,
    link TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    charge REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Pending',
    main_provider_order_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE SET NULL
  )`,

  `CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    utr TEXT NOT NULL UNIQUE,
    method TEXT NOT NULL DEFAULT 'UPI',
    status TEXT NOT NULL DEFAULT 'Pending',
    approved_by INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS wallet_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    transaction_type TEXT NOT NULL,
    reference_type TEXT,
    reference_id INTEGER,
    description TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS otp_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    purpose TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    consumed_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,

  `CREATE TABLE IF NOT EXISTS daily_action_limits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    purpose TEXT NOT NULL,
    action_date TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    UNIQUE(account_id, purpose, action_date)
  )`,

  `CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    panel_name TEXT NOT NULL DEFAULT 'SERAVYN',
    upi_id TEXT,
    whatsapp TEXT,
    notice TEXT,
    logo TEXT,
    favicon TEXT,
    browser_title TEXT,
    meta_description TEXT,
    seo_keywords TEXT,
    min_add_funds REAL NOT NULL DEFAULT 1,
    max_add_funds REAL NOT NULL DEFAULT 10000,
    maintenance_mode INTEGER NOT NULL DEFAULT 0,
    maintenance_message TEXT,
    updated_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS customizations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customization_key TEXT NOT NULL UNIQUE,
    content_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS page_customizations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page_slug TEXT NOT NULL UNIQUE,
    page_name TEXT,
    content_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS translations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    language_code TEXT NOT NULL,
    translation_key TEXT NOT NULL,
    translation_value TEXT NOT NULL DEFAULT '',
    updated_at TEXT,
    UNIQUE(language_code, translation_key)
  )`
];


/* =====================================
   SAFE DATABASE MIGRATIONS
   Existing data will NOT be deleted.
===================================== */

async function ensureColumn(tableName, columnName, definition) {

  const result = await db.execute(
    `PRAGMA table_info("${tableName}")`
  );

  const exists = result.rows.some(
    row => row.name === columnName
  );

  if (!exists) {
    await db.execute(
      `ALTER TABLE "${tableName}"
       ADD COLUMN "${columnName}" ${definition}`
    );

    console.log(
      `SERAVYN: Added ${tableName}.${columnName}`
    );
  }
}


async function runMigrations() {

  /* Admin account migrations */

  await ensureColumn("admins", "name", "TEXT");
  await ensureColumn("admins", "username", "TEXT");
  await ensureColumn("admins", "email", "TEXT");
  await ensureColumn("admins", "password_hash", "TEXT");
  await ensureColumn("admins", "is_active", "INTEGER NOT NULL DEFAULT 1");
  await ensureColumn("admins", "created_at", "TEXT");
  await ensureColumn("admins", "updated_at", "TEXT");


  /* Customer account migrations */

  await ensureColumn("users", "name", "TEXT");
  await ensureColumn("users", "username", "TEXT");
  await ensureColumn("users", "email", "TEXT");
  await ensureColumn("users", "mobile", "TEXT");
  await ensureColumn("users", "password_hash", "TEXT");
  await ensureColumn("users", "balance", "REAL NOT NULL DEFAULT 0");
  await ensureColumn("users", "is_blocked", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("users", "created_at", "TEXT");
  await ensureColumn("users", "updated_at", "TEXT");


  /* OTP migrations */

  await ensureColumn("otp_codes", "account_id", "INTEGER");
  await ensureColumn("otp_codes", "purpose", "TEXT");
  await ensureColumn("otp_codes", "otp_hash", "TEXT");
  await ensureColumn("otp_codes", "expires_at", "TEXT");
  await ensureColumn("otp_codes", "attempts", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("otp_codes", "consumed_at", "TEXT");
  await ensureColumn("otp_codes", "created_at", "TEXT");


  /* Daily action limit migrations */

  await ensureColumn("daily_action_limits", "account_id", "INTEGER");
  await ensureColumn("daily_action_limits", "purpose", "TEXT");
  await ensureColumn("daily_action_limits", "action_date", "TEXT");
  await ensureColumn("daily_action_limits", "count", "INTEGER NOT NULL DEFAULT 0");


  /* Website settings migrations */

  await ensureColumn("settings", "panel_name", "TEXT NOT NULL DEFAULT 'SERAVYN'");
  await ensureColumn("settings", "upi_id", "TEXT");
  await ensureColumn("settings", "whatsapp", "TEXT");
  await ensureColumn("settings", "notice", "TEXT");
  await ensureColumn("settings", "logo", "TEXT");
  await ensureColumn("settings", "favicon", "TEXT");
  await ensureColumn("settings", "browser_title", "TEXT");
  await ensureColumn("settings", "meta_description", "TEXT");
  await ensureColumn("settings", "seo_keywords", "TEXT");
  await ensureColumn("settings", "min_add_funds", "REAL NOT NULL DEFAULT 1");
  await ensureColumn("settings", "max_add_funds", "REAL NOT NULL DEFAULT 10000");
  await ensureColumn("settings", "maintenance_mode", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("settings", "maintenance_message", "TEXT");
  await ensureColumn("settings", "updated_at", "TEXT");


  /* Page customization migrations */

  await ensureColumn("page_customizations", "page_name", "TEXT");
  await ensureColumn("page_customizations", "content_json", "TEXT NOT NULL DEFAULT '{}'");
  await ensureColumn("page_customizations", "updated_at", "TEXT");


  /* Translation migrations */

  await ensureColumn("translations", "language_code", "TEXT");
  await ensureColumn("translations", "translation_key", "TEXT");
  await ensureColumn("translations", "translation_value", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn("translations", "updated_at", "TEXT");


  /* Order and payment index column checks */

  await ensureColumn("orders", "user_id", "INTEGER");
  await ensureColumn("orders", "status", "TEXT");

  await ensureColumn("payments", "user_id", "INTEGER");
  await ensureColumn("payments", "status", "TEXT");

  await ensureColumn("wallet_transactions", "user_id", "INTEGER");
}


/* =====================================
   DATABASE INDEXES
===================================== */

const indexes = [

  `CREATE INDEX IF NOT EXISTS idx_users_email
    ON users(email)`,

  `CREATE INDEX IF NOT EXISTS idx_orders_user
    ON orders(user_id)`,

  `CREATE INDEX IF NOT EXISTS idx_orders_status
    ON orders(status)`,

  `CREATE INDEX IF NOT EXISTS idx_payments_user
    ON payments(user_id)`,

  `CREATE INDEX IF NOT EXISTS idx_payments_status
    ON payments(status)`,

  `CREATE INDEX IF NOT EXISTS idx_wallet_user
    ON wallet_transactions(user_id)`,

  `CREATE INDEX IF NOT EXISTS idx_otp_account
    ON otp_codes(account_id, purpose)`,

  `CREATE INDEX IF NOT EXISTS idx_translations_language
    ON translations(language_code)`
];


/* =====================================
   INITIAL DEFAULT DATA
===================================== */

async function insertDefaultData() {

  await db.execute(`
    INSERT OR IGNORE INTO settings (
      id,
      panel_name,
      min_add_funds,
      max_add_funds,
      maintenance_mode,
      maintenance_message
    )
    VALUES (
      1,
      'SERAVYN',
      1,
      10000,
      0,
      'আমাদের ওয়েবসাইট বর্তমানে রক্ষণাবেক্ষণের কাজ চলছে। অনুগ্রহ করে কিছুক্ষণ পরে আবার চেষ্টা করুন।'
    )
  `);


  const customizationKeys = [
    "header",
    "footer",
    "homepage",
    "login",
    "typography",
    "theme_light",
    "theme_dark",
    "whatsapp_button"
  ];

  for (const key of customizationKeys) {

    await db.execute({
      sql: `
        INSERT OR IGNORE INTO customizations (
          customization_key,
          content_json
        )
        VALUES (?, ?)
      `,
      args: [key, "{}"]
    });
  }


  const pages = [
    ["dashboard", "Dashboard"],
    ["services", "Services"],
    ["orders", "Orders"],
    ["wallet", "Wallet"],
    ["profile", "Profile"]
  ];

  for (const [slug, name] of pages) {

    await db.execute({
      sql: `
        INSERT OR IGNORE INTO page_customizations (
          page_slug,
          page_name,
          content_json
        )
        VALUES (?, ?, ?)
      `,
      args: [slug, name, "{}"]
    });
  }
}


/* =====================================
   DATABASE INITIALIZATION
===================================== */

export async function initializeDatabase() {

  console.log("SERAVYN: Initializing database...");

  try {

    // Create tables first.
    for (const query of schema) {
      await db.execute(query);
    }

    // Update older database tables.
    await runMigrations();

    // Create indexes after migrations.
    for (const query of indexes) {
      await db.execute(query);
    }

    // Insert default settings and pages.
    await insertDefaultData();

    console.log(
      "SERAVYN: Database initialized successfully."
    );

    return true;

  } catch (error) {

    console.error(
      "SERAVYN DATABASE INITIALIZATION ERROR:",
      error
    );

    throw error;
  }
}

export { schema };
