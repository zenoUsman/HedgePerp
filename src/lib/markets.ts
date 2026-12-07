import type { PerpAsset } from "./schemas";

export interface PerpMarketConfig {
  symbol: PerpAsset;
  baseAsset: "SOL" | "ETH" | "BTC";
  pythFeedId: string;
  fallbackPrice: number;
  maxLeverage: number;
  maintenanceMarginRate: number;
  fundingRateHourlyBps: number;
}

export const PERP_MARKETS: Record<PerpAsset, PerpMarketConfig> = {
  "SOL-PERP": {
    symbol: "SOL-PERP",
    baseAsset: "SOL",
    pythFeedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
    fallbackPrice: 214.5,
    maxLeverage: 50,
    maintenanceMarginRate: 0.0125,
    fundingRateHourlyBps: 0.42,
  },
  "ETH-PERP": {
    symbol: "ETH-PERP",
    baseAsset: "ETH",
    pythFeedId: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
    fallbackPrice: 3680.0,
    maxLeverage: 50,
    maintenanceMarginRate: 0.0125,
    fundingRateHourlyBps: 0.31,
  },
  "BTC-PERP": {
    symbol: "BTC-PERP",
    baseAsset: "BTC",
    pythFeedId: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
    fallbackPrice: 98450.0,
    maxLeverage: 50,
    maintenanceMarginRate: 0.01,
    fundingRateHourlyBps: 0.28,
  },
};

export interface PredictionEventMarket {
  id: string;
  title: string;
  category: "Macro" | "Crypto Price" | "Protocol";
  venue: "$PREDICT pm-AMM";
  correlatedAssets: PerpAsset[];
  recommendedForSide: "LONG" | "SHORT";
  yesProbability: number; // 0 to 1
  liquidityUsd: number;
  expiresAt: string;
  adverseMoveEstimatePct: number; // expected move if event triggers
  collateralMint?: string;
}

export const EVENT_MARKETS: PredictionEventMarket[] = [
  {
    id: "sol-below-195-fri",
    title: "SOL settles below $195 on Friday 16:00 UTC",
    category: "Crypto Price",
    venue: "$PREDICT pm-AMM",
    correlatedAssets: ["SOL-PERP"],
    recommendedForSide: "LONG",
    yesProbability: 0.28,
    liquidityUsd: 412000,
    expiresAt: "Dec 11, 16:00 UTC",
    adverseMoveEstimatePct: 11.5,
  },
  {
    id: "cpi-above-3-pct",
    title: "US CPI YoY prints above 3.0% (Hot Inflation)",
    category: "Macro",
    venue: "$PREDICT pm-AMM",
    correlatedAssets: ["SOL-PERP", "ETH-PERP", "BTC-PERP"],
    recommendedForSide: "LONG",
    yesProbability: 0.34,
    liquidityUsd: 890000,
    expiresAt: "Dec 12, 13:30 UTC",
    adverseMoveEstimatePct: 9.0,
  },
  {
    id: "fomc-hawkish-hold",
    title: "FOMC signals pause on rate cuts in Q1",
    category: "Macro",
    venue: "$PREDICT pm-AMM",
    correlatedAssets: ["SOL-PERP", "ETH-PERP", "BTC-PERP"],
    recommendedForSide: "LONG",
    yesProbability: 0.41,
    liquidityUsd: 1240000,
    expiresAt: "Dec 18, 19:00 UTC",
    adverseMoveEstimatePct: 12.0,
  },
  {
    id: "btc-above-105k",
    title: "BTC breaks above $105,000 before weekly close",
    category: "Crypto Price",
    venue: "$PREDICT pm-AMM",
    correlatedAssets: ["BTC-PERP", "ETH-PERP", "SOL-PERP"],
    recommendedForSide: "SHORT",
    yesProbability: 0.36,
    liquidityUsd: 675000,
    expiresAt: "Dec 14, 00:00 UTC",
    adverseMoveEstimatePct: 8.5,
  },
];

export async function fetchPythPrices(): Promise<Record<PerpAsset, number>> {
  const result: Record<PerpAsset, number> = {
    "SOL-PERP": PERP_MARKETS["SOL-PERP"].fallbackPrice,
    "ETH-PERP": PERP_MARKETS["ETH-PERP"].fallbackPrice,
    "BTC-PERP": PERP_MARKETS["BTC-PERP"].fallbackPrice,
  };

  // Primary: CoinGecko live spot prices (no auth required)
  try {
    const res = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=solana,ethereum,bitcoin&vs_currencies=usd",
      { cache: "no-store" }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        solana?: { usd?: number };
        ethereum?: { usd?: number };
        bitcoin?: { usd?: number };
      };
      if (json.solana?.usd) result["SOL-PERP"] = Number(json.solana.usd.toFixed(2));
      if (json.ethereum?.usd) result["ETH-PERP"] = Number(json.ethereum.usd.toFixed(2));
      if (json.bitcoin?.usd) result["BTC-PERP"] = Number(json.bitcoin.usd.toFixed(2));
      return result;
    }
  } catch {
    // Fall through to Coinbase
  }

  // Secondary: Coinbase public spot prices
  try {
    const pairs: Array<{ asset: PerpAsset; pair: string }> = [
      { asset: "SOL-PERP", pair: "SOL-USD" },
      { asset: "ETH-PERP", pair: "ETH-USD" },
      { asset: "BTC-PERP", pair: "BTC-USD" },
    ];
    await Promise.all(
      pairs.map(async ({ asset, pair }) => {
        const res = await fetch(`https://api.coinbase.com/v2/prices/${pair}/spot`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as { data?: { amount?: string } };
        const amt = Number(json.data?.amount);
        if (Number.isFinite(amt) && amt > 0) {
          result[asset] = Number(amt.toFixed(2));
        }
      })
    );
  } catch {
    // Keep fallback if completely offline
  }

  return result;
}
