import express from "express";
import { createClient } from "@libsql/client";

const app = express();
app.use(express.json());
app.use(express.static("."));

const db = createClient({
  url: process.env.TURSO_DATABASE_URL || "file:local.db",
  authToken: process.env.TURSO_AUTH_TOKEN
});

await db.execute(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  phone TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);

app.get("/api/health", (req, res) => {
  res.json({ status: "Seravyn Panel Running" });
});

app.get("/api/users", async (req, res) => {
  const r = await db.execute("SELECT * FROM users ORDER BY id DESC");
  res.json(r.rows);
});

app.post("/api/users", async (req, res) => {
  const { name, phone } = req.body;
  await db.execute({ sql: "INSERT INTO users (name, phone) VALUES (?, ?)", args: [name, phone] });
  res.json({ ok: true });
});

app.get("/", (req, res) => {
  res.sendFile(process.cwd() + "/index.html");
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Seravyn running on " + PORT));
