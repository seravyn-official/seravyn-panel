
import { db } from "../config/database.js";

// SERAVYN PANEL Database Schema

async function createTable(sql) {
  await db.execute(sql);
}

async function ensureColumn(table, column, definition) {
  const result = await db.execute(`PRAGMA table_info(${table})`);

  const exists = result.rows.some(
    (row) => row.name === column
  );

  if (!exists) {
    await db.execute(
      `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`
    );
  }
}

export async function initializeDatabase() {
  try {
    // 1. Customers
    await createTable(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT DEFAULT '',
        username TEXT UNIQUE,
        email TEXT UNIQUE,
        mobile TEXT UNIQUE,
        password TEXT,
        balance REAL DEFAULT 0,
        is_blocked INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 2. Admin Accounts
    await createTable(`
      CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        email TEXT UNIQUE,
        password TEXT NOT NULL,
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 3. Services
    await createTable(`
      CREATE TABLE IF NOT EXISTS services (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category TEXT,
        provider_price REAL DEFAULT 0,
        selling_price REAL DEFAULT 0,
        profit REAL DEFAULT 0,
        min_qty INTEGER DEFAULT 1,
        max_qty INTEGER DEFAULT 1000,
        description TEXT,
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 4. Orders
    await createTable(`
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT UNIQUE,
        user_id INTEGER NOT NULL,
        service_name TEXT,
        link TEXT,
        quantity INTEGER,
        charge REAL DEFAULT 0,
        status TEXT DEFAULT 'Pending',
        main_provider_order_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 5. Payments
    await createTable(`
      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        receipt TEXT UNIQUE,
        user_id INTEGER NOT NULL,
        amount REAL NOT NULL,
        utr TEXT,
        method TEXT,
        status TEXT DEFAULT 'Pending',
        approved_at TEXT,
        approved_by INTEGER,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 6. Wallet Transaction History
    await createTable(`
      CREATE TABLE IF NOT EXISTS wallet_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        amount REAL NOT NULL,
        balance_before REAL,
        balance_after REAL,
        reference_type TEXT,
        reference_id INTEGER,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 7. Website Settings
    await createTable(`
      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        panel_name TEXT DEFAULT 'SERAVYN',
        upi_id TEXT DEFAULT '',
        whatsapp TEXT DEFAULT '',
        notice TEXT DEFAULT '',
        logo TEXT DEFAULT '',
        favicon TEXT DEFAULT '',
        browser_title TEXT DEFAULT '',
        meta_description TEXT DEFAULT '',
        seo_keywords TEXT DEFAULT '',
        min_add_funds REAL NOT NULL DEFAULT 100,
        max_add_funds REAL NOT NULL DEFAULT 10000,
        maintenance_mode INTEGER NOT NULL DEFAULT 0,
        maintenance_message TEXT DEFAULT 'We are currently performing maintenance. Please check back soon.'
      )
    `);

    // 8. Additional Website Settings
    await createTable(`
      CREATE TABLE IF NOT EXISTS website_settings (
        setting_key TEXT PRIMARY KEY,
        setting_value TEXT DEFAULT ''
      )
    `);

    // 9. Individual Page Customization
    await createTable(`
      CREATE TABLE IF NOT EXISTS page_customizations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        page_slug TEXT NOT NULL UNIQUE,
        content_json TEXT DEFAULT '{}',
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 10. Language Management
    await createTable(`
      CREATE TABLE IF NOT EXISTS language_translations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        language_code TEXT NOT NULL,
        translation_key TEXT NOT NULL,
        translation_value TEXT DEFAULT '',
        UNIQUE(language_code, translation_key)
      )
    `);

    // 11. OTP Verification Records
    await createTable(`
      CREATE TABLE IF NOT EXISTS otp_verifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_type TEXT NOT NULL,
        account_id INTEGER NOT NULL,
        purpose TEXT NOT NULL,
        target_email TEXT NOT NULL,
        otp_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER NOT NULL,
        last_sent_at INTEGER NOT NULL,
        consumed_at INTEGER,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // 12. Daily OTP Action Limits
    await createTable(`
      CREATE TABLE IF NOT EXISTS otp_daily_limits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_type TEXT NOT NULL,
        account_id INTEGER NOT NULL,
        purpose TEXT NOT NULL,
        action_date TEXT NOT NULL,
        successful_changes INTEGER NOT NULL DEFAULT 0,
        UNIQUE(account_type, account_id, purpose, action_date)
      )
    `);

    // Compatibility with existing databases
    const existingColumns = [
      ["users", "name", "TEXT DEFAULT ''"],
      ["users", "updated_at", "TEXT"],

      ["services", "created_at", "TEXT"],
      ["services", "updated_at", "TEXT"],

      ["orders", "main_provider_order_id", "TEXT"],
      ["orders", "updated_at", "TEXT"],

      ["payments", "approved_at", "TEXT"],
      ["payments", "approved_by", "INTEGER"],

      ["settings", "logo", "TEXT DEFAULT ''"],
      ["settings", "favicon", "TEXT DEFAULT ''"],
      ["settings", "browser_title", "TEXT DEFAULT ''"],
      ["settings", "meta_description", "TEXT DEFAULT ''"],
      ["settings", "seo_keywords", "TEXT DEFAULT ''"],
      ["settings", "min_add_funds", "REAL NOT NULL DEFAULT 100"],
      ["settings", "max_add_funds", "REAL NOT NULL DEFAULT 10000"],
      ["settings", "maintenance_mode", "INTEGER NOT NULL DEFAULT 0"],
      ["settings", "maintenance_message", "TEXT DEFAULT 'We are currently performing maintenance. Please check back soon.'"]
    ];

    for (const [table, column, definition] of existingColumns) {
      await ensureColumn(table, column, definition);
    }

    // Ensure the main settings row exists
    await db.execute(`
      INSERT INTO settings (id)
      SELECT 1
      WHERE NOT EXISTS (
        SELECT 1 FROM settings WHERE id = 1
      )
    `);

    // Prevent duplicate UTR numbers across customers
    const duplicates = await db.execute(`
      SELECT utr
      FROM payments
      WHERE utr IS NOT NULL AND TRIM(utr) != ''
      GROUP BY utr
      HAVING COUNT(*) > 1
      LIMIT 1
    `);

    if (duplicates.rows.length > 0) {
      throw new Error(
        "Duplicate UTR found in existing payment records. Resolve duplicates before enabling UTR protection."
      );
    }

    await db.execute(`
      CREATE UNIQUE INDEX IF NOT EXISTS
      unique_payment_utr
      ON payments(utr)
      WHERE utr IS NOT NULL AND TRIM(utr) != ''
    `);

    // OTP lookup index
    await db.execute(`
      CREATE INDEX IF NOT EXISTS idx_otp_account_purpose
      ON otp_verifications(account_type, account_id, purpose, created_at)
    `);

    // OTP expiry lookup index
    await db.execute(`
      CREATE INDEX IF NOT EXISTS idx_otp_expiry
      ON otp_verifications(expires_at)
    `);

    // Customer and Order indexes
    await db.execute(`
      CREATE INDEX IF NOT EXISTS idx_orders_user_id
      ON orders(user_id)
    `);

    await db.execute(`
      CREATE INDEX IF NOT EXISTS idx_payments_user_id
      ON payments(user_id)
    `);

    await db.execute(`
      CREATE INDEX IF NOT EXISTS idx_wallet_user_id
      ON wallet_transactions(user_id)
    `);

    console.log("SERAVYN Database Schema Ready");

  } catch (error) {
    console.error(
      "SERAVYN Database Schema Error:",
      error.message
    );

    throw error;
  }
}
