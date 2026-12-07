import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { createRequire } from "module";
import path from "path";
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

interface SqliteLike {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): { changes?: number | bigint };
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  };
}

interface JsonStoreShape {
  users: Record<string, UserProfile>;
  orders: DbOrder[];
}

let dbInstance: SqliteLike | null = null;
let sqliteUnavailable = false;

function getDataDir(): string {
  const dir = process.env.VERCEL
    ? path.join("/tmp", "hedgeperp-data")
    : path.join(process.cwd(), "data");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function getJsonStorePath(): string {
  return path.join(getDataDir(), "hedgeperp-store.json");
}

function readJsonStore(): JsonStoreShape {
  const filePath = getJsonStorePath();
  if (!existsSync(filePath)) {
    return { users: {}, orders: [] };
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf-8")) as Partial<JsonStoreShape>;
    return {
      users: parsed.users ?? {},
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
    };
  } catch {
    return { users: {}, orders: [] };
  }
}

function writeJsonStore(store: JsonStoreShape): void {
  writeFileSync(getJsonStorePath(), JSON.stringify(store, null, 2), "utf-8");
}

function getDb(): SqliteLike | null {
  if (sqliteUnavailable) return null;
  if (dbInstance) return dbInstance;

  try {
    const req = createRequire(import.meta.url);
    const mod = req("node:sqlite") as { DatabaseSync: new (p: string) => SqliteLike };
    const dbPath = path.join(getDataDir(), "hedgeperp.sqlite");
    const db = new mod.DatabaseSync(dbPath);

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
        onchain_position_id TEXT,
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
  } catch {
    sqliteUnavailable = true;
    return null;
  }
}

export function upsertUser(walletAddress: string): UserProfile {
  const now = new Date().toISOString();
  const shortName = `Trader ${walletAddress.slice(0, 4)}..${walletAddress.slice(-4)}`;
  const db = getDb();

  if (db) {
    db.prepare(`
      INSERT INTO users (wallet_address, display_name, default_leverage, created_at, last_login_at)
      VALUES (?, ?, 10, ?, ?)
      ON CONFLICT(wallet_address) DO UPDATE SET last_login_at = excluded.last_login_at
    `).run(walletAddress, shortName, now, now);
    return getUserProfile(walletAddress)!;
  }

  const store = readJsonStore();
  const existing = store.users[walletAddress];
  const profile: UserProfile = existing
    ? { ...existing, lastLoginAt: now }
    : {
        walletAddress,
        displayName: shortName,
        defaultLeverage: 10,
        createdAt: now,
        lastLoginAt: now,
      };
  store.users[walletAddress] = profile;
  writeJsonStore(store);
  return profile;
}

export function getUserProfile(walletAddress: string): UserProfile | null {
  const db = getDb();
  if (db) {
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

  const store = readJsonStore();
  return store.users[walletAddress] ?? null;
}

export function updateUserProfile(
  walletAddress: string,
  displayName: string,
  defaultLeverage: number
): UserProfile | null {
  const db = getDb();
  if (db) {
    db.prepare(
      `UPDATE users SET display_name = ?, default_leverage = ? WHERE wallet_address = ?`
    ).run(displayName, defaultLeverage, walletAddress);
    return getUserProfile(walletAddress);
  }

  const store = readJsonStore();
  const existing = store.users[walletAddress];
  if (!existing) return null;
  const updated: UserProfile = {
    ...existing,
    displayName,
    defaultLeverage,
  };
  store.users[walletAddress] = updated;
  writeJsonStore(store);
  return updated;
}

export function insertOrder(order: DbOrder): DbOrder {
  const db = getDb();
  if (db) {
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

  const store = readJsonStore();
  store.orders = [order, ...store.orders];
  writeJsonStore(store);
  return order;
}

export function getUserOrders(walletAddress: string): DbOrder[] {
  const db = getDb();
  if (db) {
    const rows = db
      .prepare(`SELECT * FROM orders WHERE wallet_address = ? ORDER BY created_at DESC`)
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

  const store = readJsonStore();
  return store.orders.filter((o) => o.walletAddress === walletAddress);
}

export function closeUserOrder(
  walletAddress: string,
  orderId: string,
  closeTxSignature?: string | null,
  realizedPnl?: number | null
): boolean {
  const db = getDb();
  if (db) {
    const res = db
      .prepare(
        `UPDATE orders
         SET status = 'CLOSED', close_tx_signature = COALESCE(?, close_tx_signature), realized_pnl = COALESCE(?, realized_pnl)
         WHERE order_id = ? AND wallet_address = ?`
      )
      .run(closeTxSignature ?? null, realizedPnl ?? null, orderId, walletAddress);
    return Number(res.changes) > 0;
  }

  const store = readJsonStore();
  let updated = false;
  store.orders = store.orders.map((o) => {
    if (o.orderId === orderId && o.walletAddress === walletAddress) {
      updated = true;
      return {
        ...o,
        status: "CLOSED",
        closeTxSignature: closeTxSignature ?? o.closeTxSignature ?? null,
        realizedPnl: realizedPnl ?? o.realizedPnl ?? null,
      };
    }
    return o;
  });
  if (updated) writeJsonStore(store);
  return updated;
}
