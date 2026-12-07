import { mkdirSync } from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";
import type { PerpAsset, PerpSide } from "./schemas";

export interface UserProfile {
  walletAddress: string;
  displayName: string;
  defaultLeverage: number;
  createdAt: string;
  lastLoginAt: string;
}

export interface DbOrder {
  orderId: string;
  walletAddress: string;
  asset: PerpAsset;
  side: PerpSide;
  entryPrice: number;
  collateralUsd: number;
  leverage: number;
  eventMarketTitle: string;
  eventMarketId?: string | null;
  onchainPositionId?: string | null;
  eventVenue: string;
  hedgeOutcome: "YES" | "NO";
  hedgeStakeUsd: number;
  downsideProtectionPct: number;
  txSignature: string | null;
  closeTxSignature?: string | null;
  realizedPnl?: number | null;
  status: "ACTIVE" | "CLOSED";
  createdAt: string;
}

let dbInstance: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dataDir = process.env.VERCEL
    ? path.join("/tmp", "hedgeperp-data")
    : path.join(process.cwd(), "data");
  mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "hedgeperp.sqlite");

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS users (
      wallet_address TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      default_leverage INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL,
      last_login_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      order_id TEXT PRIMARY KEY,
      wallet_address TEXT NOT NULL,
      asset TEXT NOT NULL,
      side TEXT NOT NULL,
      entry_price REAL NOT NULL,
      collateral_usd REAL NOT NULL,
      leverage INTEGER NOT NULL,
      event_market_title TEXT NOT NULL,
      event_market_id TEXT,
      event_venue TEXT NOT NULL,
      hedge_outcome TEXT NOT NULL,
      hedge_stake_usd REAL NOT NULL,
      downside_protection_pct REAL NOT NULL,
      tx_signature TEXT,
      close_tx_signature TEXT,
      realized_pnl REAL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      FOREIGN KEY (wallet_address) REFERENCES users(wallet_address)
    );
  `);

  // Safe schema migrations for existing SQLite files
  const migrations = [
    "ALTER TABLE orders ADD COLUMN event_market_id TEXT",
    "ALTER TABLE orders ADD COLUMN onchain_position_id TEXT",
    "ALTER TABLE orders ADD COLUMN close_tx_signature TEXT",
    "ALTER TABLE orders ADD COLUMN realized_pnl REAL",
  ];
  for (const sql of migrations) {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  }

  dbInstance = db;
  return db;
}

export function upsertUser(walletAddress: string): UserProfile {
  const db = getDb();
  const now = new Date().toISOString();
  const shortName = `Trader ${walletAddress.slice(0, 4)}..${walletAddress.slice(-4)}`;

  db.prepare(`
    INSERT INTO users (wallet_address, display_name, default_leverage, created_at, last_login_at)
    VALUES (?, ?, 10, ?, ?)
    ON CONFLICT(wallet_address) DO UPDATE SET last_login_at = excluded.last_login_at
  `).run(walletAddress, shortName, now, now);

  return getUserProfile(walletAddress)!;
}

export function getUserProfile(walletAddress: string): UserProfile | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT wallet_address, display_name, default_leverage, created_at, last_login_at
       FROM users WHERE wallet_address = ?`
    )
    .get(walletAddress) as
    | {
        wallet_address: string;
        display_name: string;
        default_leverage: number;
        created_at: string;
        last_login_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    walletAddress: row.wallet_address,
    displayName: row.display_name,
    defaultLeverage: row.default_leverage,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

export function updateUserProfile(
  walletAddress: string,
  displayName: string,
  defaultLeverage: number
): UserProfile | null {
  const db = getDb();
  db.prepare(
    `UPDATE users SET display_name = ?, default_leverage = ? WHERE wallet_address = ?`
  ).run(displayName, defaultLeverage, walletAddress);
  return getUserProfile(walletAddress);
}

export function insertOrder(order: DbOrder): DbOrder {
  const db = getDb();
  db.prepare(`
    INSERT INTO orders (
      order_id, wallet_address, asset, side, entry_price, collateral_usd,
      leverage, event_market_title, event_market_id, onchain_position_id, event_venue, hedge_outcome, hedge_stake_usd,
      downside_protection_pct, tx_signature, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    order.orderId,
    order.walletAddress,
    order.asset,
    order.side,
    order.entryPrice,
    order.collateralUsd,
    order.leverage,
    order.eventMarketTitle,
    order.eventMarketId ?? null,
    order.onchainPositionId ?? null,
    order.eventVenue,
    order.hedgeOutcome,
    order.hedgeStakeUsd,
    order.downsideProtectionPct,
    order.txSignature,
    order.status,
    order.createdAt
  );
  return order;
}

export function getUserOrders(walletAddress: string): DbOrder[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM orders WHERE wallet_address = ? ORDER BY created_at DESC`
    )
    .all(walletAddress) as Array<{
    order_id: string;
    wallet_address: string;
    asset: PerpAsset;
    side: PerpSide;
    entry_price: number;
    collateral_usd: number;
    leverage: number;
    event_market_title: string;
    event_market_id?: string | null;
    onchain_position_id?: string | null;
    event_venue: string;
    hedge_outcome: "YES" | "NO";
    hedge_stake_usd: number;
    downside_protection_pct: number;
    tx_signature: string | null;
    close_tx_signature?: string | null;
    realized_pnl?: number | null;
    status: "ACTIVE" | "CLOSED";
    created_at: string;
  }>;

  return rows.map((r) => ({
    orderId: r.order_id,
    walletAddress: r.wallet_address,
    asset: r.asset,
    side: r.side,
    entryPrice: r.entry_price,
    collateralUsd: r.collateral_usd,
    leverage: r.leverage,
    eventMarketTitle: r.event_market_title,
    eventMarketId: r.event_market_id ?? null,
    onchainPositionId: r.onchain_position_id ?? null,
    eventVenue: r.event_venue,
    hedgeOutcome: r.hedge_outcome,
    hedgeStakeUsd: r.hedge_stake_usd,
    downsideProtectionPct: r.downside_protection_pct,
    txSignature: r.tx_signature,
    closeTxSignature: r.close_tx_signature ?? null,
    realizedPnl: r.realized_pnl ?? null,
    status: r.status,
    createdAt: r.created_at,
  }));
}

export function closeUserOrder(
  walletAddress: string,
  orderId: string,
  closeTxSignature?: string | null,
  realizedPnl?: number | null
): boolean {
  const db = getDb();
  const res = db
    .prepare(
      `UPDATE orders
       SET status = 'CLOSED', close_tx_signature = COALESCE(?, close_tx_signature), realized_pnl = COALESCE(?, realized_pnl)
       WHERE order_id = ? AND wallet_address = ?`
    )
    .run(closeTxSignature ?? null, realizedPnl ?? null, orderId, walletAddress);
  return Number(res.changes) > 0;
}
