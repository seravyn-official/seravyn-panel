
import { createClient } from "@libsql/client";

// Database configuration
const databaseUrl =
  process.env.TURSO_DATABASE_URL || "file:local.db";

const databaseConfig = {
  url: databaseUrl,
};

// Add authentication token when available
if (process.env.TURSO_AUTH_TOKEN) {
  databaseConfig.authToken = process.env.TURSO_AUTH_TOKEN;
}

// Create database client
const db = createClient(databaseConfig);

// Check database connection
export async function checkDatabaseConnection() {
  try {
    await db.execute("SELECT 1");
    console.log("SERAVYN Database Connected Successfully");
    return true;
  } catch (error) {
    console.error("Database Connection Failed:", error.message);
    throw error;
  }
}

export { db };
