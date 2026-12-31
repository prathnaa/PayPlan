
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database(
  path.join(__dirname, "decivio.db")
);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// USERS TABLE
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// USER DATA TABLE
db.exec(`
  CREATE TABLE IF NOT EXISTS user_data (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    data_key TEXT NOT NULL,
    data_json TEXT NOT NULL DEFAULT '{}',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
      REFERENCES users(id)
      ON DELETE CASCADE,

    UNIQUE (user_id, data_key)
  );
`);

// INDEX FOR FASTER USER DATA LOOKUPS
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_user_data_user_id
  ON user_data(user_id);
`);

// GMAIL CONNECTIONS TABLE
db.exec(`
  CREATE TABLE IF NOT EXISTS gmail_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    user_id INTEGER NOT NULL UNIQUE,

    gmail_email TEXT NOT NULL,

    encrypted_refresh_token TEXT NOT NULL,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
      REFERENCES users(id)
      ON DELETE CASCADE
  );
`);

// INDEX FOR GMAIL CONNECTION LOOKUPS
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_gmail_connections_user_id
  ON gmail_connections(user_id);
`);

console.log("PayPlan database connected successfully!");
console.log("User-specific storage is ready!");
console.log("Gmail connection storage is ready!");

export default db;
