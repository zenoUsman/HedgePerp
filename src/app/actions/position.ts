"use server";

import { z } from "zod";
import { authActionClient } from "@/lib/safe-action";
import { openHedgedPositionSchema } from "@/lib/schemas";
import { EVENT_MARKETS, fetchPythPrices } from "@/lib/markets";
import { calculateHedgeSummary } from "@/lib/hedge-math";
import { closeUserOrder, getUserOrders, insertOrder } from "@/lib/sqlite-db";

export const createHedgedPositionAction = authActionClient
  .inputSchema(openHedgedPositionSchema)
  .action(async ({ parsedInput, ctx }) => {
    const fallbackMarket = EVENT_MARKETS.find((m) => m.id === parsedInput.eventMarketId);
    const eventMarketTitle =
      parsedInput.eventMarketTitle ?? fallbackMarket?.title ?? "Event Hedge Market";
    const yesProbability =
      parsedInput.eventProbability ?? fallbackMarket?.yesProbability ?? 0.35;
    const adverseMoveEstimatePct = fallbackMarket?.adverseMoveEstimatePct ?? 10.0;

    const prices = await fetchPythPrices();
    const entryPrice = prices[parsedInput.asset];

    const summary = calculateHedgeSummary({
      entryPrice,
      collateralUsd: parsedInput.collateralUsd,
      leverage: parsedInput.leverage,
      side: parsedInput.side,
      hedgeStakeUsd: parsedInput.hedgeStakeUsd,
      yesProbability,
      hedgeOutcome: parsedInput.hedgeOutcome,
      adverseMoveEstimatePct,
    });

    const orderId = `HP-${Date.now().toString(36).toUpperCase()}`;
    const createdAt = new Date().toISOString();

    const saved = insertOrder({
      orderId,
      walletAddress: ctx.walletAddress,
      asset: parsedInput.asset,
      side: parsedInput.side,
      entryPrice,
      collateralUsd: parsedInput.collateralUsd,
      leverage: parsedInput.leverage,
      eventMarketTitle,
      eventMarketId: parsedInput.eventMarketId,
      onchainPositionId: parsedInput.onchainPositionId ?? null,
      eventVenue: "$PREDICT pm-AMM",
      hedgeOutcome: parsedInput.hedgeOutcome,
      hedgeStakeUsd: parsedInput.hedgeStakeUsd,
      downsideProtectionPct: summary.downsideProtectionPct,
      txSignature: parsedInput.txSignature ?? null,
      status: "ACTIVE",
      createdAt,
    });

    return {
      ...saved,
      summary,
      perpProgramId:
        process.env.NEXT_PUBLIC_JUPITER_PERPS_PROGRAM_ID ||
        "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu",
      pmAmmProgramId:
        process.env.NEXT_PUBLIC_PREDICT_PM_AMM_PROGRAM_ID ||
        "EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV",
    };
  });

export const getUserOrdersAction = authActionClient.action(async ({ ctx }) => {
  const orders = getUserOrders(ctx.walletAddress);
  return { orders };
});

export const closeOrderAction = authActionClient
  .inputSchema(
    z.object({
      orderId: z.string().min(1),
      closeTxSignature: z.string().optional(),
      realizedPnl: z.number().optional(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const closed = closeUserOrder(
      ctx.walletAddress,
      parsedInput.orderId,
      parsedInput.closeTxSignature ?? null,
      parsedInput.realizedPnl ?? null
    );
    if (!closed) {
      throw new Error("Order not found or unauthorized.");
    }
    return {
      orderId: parsedInput.orderId,
      status: "CLOSED" as const,
      closeTxSignature: parsedInput.closeTxSignature ?? null,
      realizedPnl: parsedInput.realizedPnl ?? null,
    };
  });
