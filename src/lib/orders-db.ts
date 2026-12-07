import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import type { PerpAsset, PerpSide } from "./schemas";

export interface StoredOrder {
  orderId: string;
  createdAt: string;
  asset: PerpAsset;
  side: PerpSide;
  entryPrice: number;
  collateralUsd: number;
  leverage: number;
  eventMarketTitle: string;
  eventVenue: string;
  hedgeOutcome: "YES" | "NO";
  hedgeStakeUsd: number;
  downsideProtectionPct: number;
  walletAddress: string;
  txSignature?: string;
}

const DATA_DIR = path.join(process.cwd(), "data");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");

async function ensureDbFile(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  try {
    await readFile(ORDERS_FILE, "utf-8");
  } catch {
    await writeFile(ORDERS_FILE, "[]", "utf-8");
  }
}

export async function getAllOrders(): Promise<StoredOrder[]> {
  await ensureDbFile();
  try {
    const raw = await readFile(ORDERS_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredOrder[]) : [];
  } catch {
    return [];
  }
}

export async function saveOrder(order: StoredOrder): Promise<StoredOrder> {
  const existing = await getAllOrders();
  const updated = [order, ...existing];
  await writeFile(ORDERS_FILE, JSON.stringify(updated, null, 2), "utf-8");
  return order;
}

export async function deleteOrder(orderId: string): Promise<boolean> {
  const existing = await getAllOrders();
  const filtered = existing.filter((o) => o.orderId !== orderId);
  if (filtered.length === existing.length) return false;
  await writeFile(ORDERS_FILE, JSON.stringify(filtered, null, 2), "utf-8");
  return true;
}
