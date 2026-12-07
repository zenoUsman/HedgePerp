import { NextRequest, NextResponse } from "next/server";
import { EVENT_MARKETS, PERP_MARKETS, fetchPythPrices, type PredictionEventMarket } from "@/lib/markets";
import { fetchLivePmAmmMarkets } from "@/lib/pm-amm";
import type { PerpAsset } from "@/lib/schemas";

const COINBASE_PAIR_MAP: Record<PerpAsset, string> = {
  "SOL-PERP": "SOL-USD",
  "ETH-PERP": "ETH-USD",
  "BTC-PERP": "BTC-USD",
};

const GRANULARITY_MAP: Record<string, number> = {
  "15": 900,
  "60": 3600,
  "240": 14400,
};

interface PricePoint {
  time: string;
  price: number;
}

interface CandleResult {
  points: PricePoint[];
  high24h: number;
  low24h: number;
}

// Fast in-memory caches to make timeframe & pair switching near-instant
const priceCache: { data: Record<PerpAsset, number> | null; ts: number } = { data: null, ts: 0 };
const candleCache = new Map<string, { data: CandleResult; ts: number }>();
const pmAmmCache: { data: PredictionEventMarket[] | null; ts: number } = { data: null, ts: 0 };

const PRICE_TTL_MS = 8_000;
const CANDLE_TTL_MS = 20_000;
const PM_AMM_TTL_MS = 60_000;

async function getCachedPrices(force: boolean): Promise<Record<PerpAsset, number>> {
  if (!force && priceCache.data && Date.now() - priceCache.ts < PRICE_TTL_MS) {
    return priceCache.data;
  }
  const fresh = await fetchPythPrices();
  priceCache.data = fresh;
  priceCache.ts = Date.now();
  return fresh;
}

async function fetchLiveCandles(
  asset: PerpAsset,
  resolution: string,
  force: boolean
): Promise<CandleResult> {
  const key = `${asset}:${resolution}`;
  const cached = candleCache.get(key);
  if (!force && cached && Date.now() - cached.ts < CANDLE_TTL_MS) {
    return cached.data;
  }

  try {
    const pair = COINBASE_PAIR_MAP[asset];
    const granularity = GRANULARITY_MAP[resolution] ?? 3600;
    const url = `https://api.exchange.coinbase.com/products/${pair}/candles?granularity=${granularity}`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: { "User-Agent": "HedgePerp/1.0" },
    });
    if (!res.ok) return cached?.data ?? { points: [], high24h: 0, low24h: 0 };

    const raw = (await res.json()) as Array<[number, number, number, number, number, number]>;
    if (!Array.isArray(raw) || raw.length === 0) {
      return cached?.data ?? { points: [], high24h: 0, low24h: 0 };
    }

    const slice = raw.slice(0, 48).reverse();
    const points = slice.map(([ts, , , , close]) => ({
      time: new Date(ts * 1000).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }),
      price: Number(close.toFixed(2)),
    }));

    const highs = slice.map((c) => c[2]);
    const lows = slice.map((c) => c[1]);

    const result: CandleResult = {
      points,
      high24h: Number(Math.max(...highs).toFixed(2)),
      low24h: Number(Math.min(...lows).toFixed(2)),
    };
    candleCache.set(key, { data: result, ts: Date.now() });
    return result;
  } catch {
    return cached?.data ?? { points: [], high24h: 0, low24h: 0 };
  }
}

async function fetchLivePredictionMarkets(force: boolean): Promise<PredictionEventMarket[]> {
  if (!force && pmAmmCache.data && Date.now() - pmAmmCache.ts < PM_AMM_TTL_MS) {
    return pmAmmCache.data;
  }
  try {
    const onChainMarkets = await fetchLivePmAmmMarkets();
    if (onChainMarkets.length > 0) {
      pmAmmCache.data = onChainMarkets;
      pmAmmCache.ts = Date.now();
      return onChainMarkets;
    }
    return pmAmmCache.data ?? EVENT_MARKETS;
  } catch {
    return pmAmmCache.data ?? EVENT_MARKETS;
  }
}

export async function GET(req: NextRequest) {
  const assetParam = (req.nextUrl.searchParams.get("asset") ?? "SOL-PERP") as PerpAsset;
  const resolutionParam = req.nextUrl.searchParams.get("resolution") ?? "60";
  const includeMarkets = req.nextUrl.searchParams.get("includeMarkets") !== "0";
  const force = req.nextUrl.searchParams.get("force") === "1";

  const resolution = ["15", "60", "240"].includes(resolutionParam) ? resolutionParam : "60";
  const asset: PerpAsset = PERP_MARKETS[assetParam] ? assetParam : "SOL-PERP";

  const [prices, historyData, eventMarkets] = await Promise.all([
    getCachedPrices(force),
    fetchLiveCandles(asset, resolution, force),
    includeMarkets ? fetchLivePredictionMarkets(force) : Promise.resolve(undefined),
  ]);

  return NextResponse.json({
    asset,
    resolution,
    prices,
    history: historyData.points,
    high24h: historyData.high24h,
    low24h: historyData.low24h,
    ...(eventMarkets ? { eventMarkets } : {}),
    updatedAt: new Date().toISOString(),
  });
}
