import { z } from "zod";

export const perpAssetSchema = z.enum(["SOL-PERP", "ETH-PERP", "BTC-PERP"]);
export const perpSideSchema = z.enum(["LONG", "SHORT"]);

export const openHedgedPositionSchema = z.object({
  asset: perpAssetSchema,
  side: perpSideSchema,
  collateralUsd: z
    .number({ error: "Enter a valid collateral amount" })
    .min(10, "Minimum collateral is $10")
    .max(250000, "Maximum single order collateral is $250,000"),
  leverage: z
    .number({ error: "Enter a valid leverage" })
    .min(1, "Minimum leverage is 1x")
    .max(50, "Maximum leverage is 50x"),
  eventMarketId: z.string().min(1, "Select an event market to hedge"),
  eventMarketTitle: z.string().optional(),
  eventProbability: z.number().min(0.01).max(0.99).optional(),
  hedgeOutcome: z.enum(["YES", "NO"]),
  hedgeStakeUsd: z
    .number({ error: "Enter a valid hedge stake" })
    .min(0, "Hedge stake cannot be negative")
    .max(100000, "Maximum hedge stake is $100,000"),
  walletAddress: z.string().optional(),
  txSignature: z.string().optional(),
  onchainPositionId: z.string().optional(),
});

export type OpenHedgedPositionInput = z.infer<typeof openHedgedPositionSchema>;
export type PerpAsset = z.infer<typeof perpAssetSchema>;
export type PerpSide = z.infer<typeof perpSideSchema>;
