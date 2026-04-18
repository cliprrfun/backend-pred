import Database from 'better-sqlite3'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dbPath = process.env.DB_PATH || path.join(__dirname, 'data.db')

export const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

// ---- Schema ----
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  wallet TEXT UNIQUE,
  is_demo INTEGER NOT NULL DEFAULT 0,
  display_name TEXT,
  balance REAL NOT NULL DEFAULT 0,
  last_faucet_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS nonces (
  wallet TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS markets (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  question TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  emoji TEXT,
  closes_at TEXT NOT NULL,
  resolved_at TEXT,
  resolution TEXT CHECK(resolution IN ('YES','NO','INVALID') OR resolution IS NULL),
  yes_reserve REAL NOT NULL DEFAULT 1000,
  no_reserve REAL NOT NULL DEFAULT 1000,
  volume REAL NOT NULL DEFAULT 0,
  trader_count INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_markets_category ON markets(category);
CREATE INDEX IF NOT EXISTS idx_markets_closes_at ON markets(closes_at);

CREATE TABLE IF NOT EXISTS trades (
  id TEXT PRIMARY KEY,
  market_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('YES','NO')),
  action TEXT NOT NULL CHECK(action IN ('BUY','SELL')),
  amount REAL NOT NULL,
  shares REAL NOT NULL,
  price REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (market_id) REFERENCES markets(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_trades_market ON trades(market_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trades_user ON trades(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS positions (
  user_id TEXT NOT NULL,
  market_id TEXT NOT NULL,
  yes_shares REAL NOT NULL DEFAULT 0,
  no_shares REAL NOT NULL DEFAULT 0,
  invested REAL NOT NULL DEFAULT 0,
  realized_pnl REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, market_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (market_id) REFERENCES markets(id)
);
`)

export function txn(fn) {
  return db.transaction(fn)
}
