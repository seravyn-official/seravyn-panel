import express from "express";
import { createClient } from "@libsql/client";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use(express.static(__dirname));

// Turso Database Connect
const db = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

// Tables - Supabase এর মতো, Turso তে - সব তথ্য এখানে জমা থাকবে
await db.execute(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,
  email TEXT UNIQUE,
  mobile TEXT UNIQUE,
  password TEXT,
  balance REAL DEFAULT 0,
  total_spent REAL DEFAULT 0,
  referral_code TEXT,
  referred_by TEXT,
  is_verified INTEGER DEFAULT 0,
  is_blocked INTEGER DEFAULT 0,
  admin_note TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);

await db.execute(`CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id TEXT UNIQUE,
  name TEXT,
  category TEXT,
  provider_price REAL,
  selling_price REAL,
  profit REAL,
  min_qty INTEGER,
  max_qty INTEGER,
  avg_time TEXT,
  rating REAL DEFAULT 4.8,
  has_refill INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1
)`);

await db.execute(`CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT UNIQUE,
  user_id INTEGER,
  service_id TEXT,
  service_name TEXT,
  link TEXT,
  quantity INTEGER,
  charge REAL,
  provider_cost REAL,
  profit REAL,
  status TEXT DEFAULT 'Pending',
  cancel_reason TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);

await db.execute(`CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_no TEXT UNIQUE,
  user_id INTEGER,
  amount REAL,
  method TEXT,
  utr TEXT UNIQUE,
  status TEXT DEFAULT 'Pending',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);

await db.execute(`CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  subject TEXT,
  message TEXT,
  image TEXT DEFAULT '',
  status TEXT DEFAULT 'Open',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);

await db.execute(`CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE,
  discount REAL,
  is_active INTEGER DEFAULT 1
)`);

await db.execute(`CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  panel_name TEXT DEFAULT 'SERAVYN',
  upi_id TEXT DEFAULT '',
  qr_code TEXT DEFAULT '',
  whatsapp TEXT DEFAULT '',
  notice TEXT DEFAULT ''
)`);

// Health Check - Panel চলছে কিনা দেখার জন্য
app.get("/api/health", (req, res) => {
  res.json({ status: "SERAVYN Panel Running" });
});

// Home Page
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("SERAVYN Running on " + PORT);
});

export { db };
