import { estimateSwapOutput, phiInv } from "@pm-amm/sdk/math";
import type { PerpSide } from "./schemas";

export interface PayoffPoint {
  priceMovePct: number;
  label: string;
  unhedgedPnl: number;
  hedgedPnl: number;
}

export interface HedgeSummary {
  notionalUsd: number;
  liquidationPrice: number;
  liquidationDistancePct: number;
  hedgeImpliedPrice: number;
  hedgeMaxPayoutUsd: number;
  hedgeSharesOut: number;
  hedgePriceImpactPct: number;
  hedgeNetProfitIfTriggeredUsd: number;
  downsideProtectionPct: number;
  recommendedHedgeStakeUsd: number;
  totalCapitalRequiredUsd: number;
}

export function calculateLiquidationPrice(
  entryPrice: number,
  leverage: number,
  side: PerpSide,
  maintenanceMarginRate = 0.0125
): number {
  const initialMarginRate = 1 / leverage;
  const maxMove = Math.max(0.005, initialMarginRate - maintenanceMarginRate);
  if (side === "LONG") {
    return Number((entryPrice * (1 - maxMove)).toFixed(2));
  }
  return Number((entryPrice * (1 + maxMove)).toFixed(2));
}

export function calculateHedgeSummary(params: {
  entryPrice: number;
  collateralUsd: number;
  leverage: number;
  side: PerpSide;
  hedgeStakeUsd: number;
  yesProbability: number;
  hedgeOutcome: "YES" | "NO";
  adverseMoveEstimatePct: number;
  poolLiquidityUsd?: number;
}): HedgeSummary {
  const {
    entryPrice,
    collateralUsd,
    leverage,
    side,
    hedgeStakeUsd,
    yesProbability,
    hedgeOutcome,
    adverseMoveEstimatePct,
    poolLiquidityUsd = 250000,
  } = params;

  const notionalUsd = collateralUsd * leverage;
  const liquidationPrice = calculateLiquidationPrice(entryPrice, leverage, side);
  const liquidationDistancePct = (Math.abs(entryPrice - liquidationPrice) / entryPrice) * 100;

  const safeYes = Math.min(0.95, Math.max(0.05, yesProbability));
  const outcomeProb = hedgeOutcome === "YES" ? safeYes : 1 - safeYes;

  // Apply 2% $PREDICT pm-AMM protocol fee and clamp lEff to realistic human USDC liquidity
  const effectiveStake = Math.max(0, hedgeStakeUsd * 0.98);
  const lEff = Math.min(10_000_000, Math.max(1_000, Number.isFinite(poolLiquidityUsd) ? poolLiquidityUsd : 50_000));
  const z = phiInv(safeYes);
  const baseReserve = lEff * 1.5;
  const reserveNo = baseReserve + (z * lEff) / 2;
  const reserveYes = baseReserve - (z * lEff) / 2;

  const swapQuote =
    effectiveStake > 0
      ? estimateSwapOutput(
          reserveYes,
          reserveNo,
          lEff,
          effectiveStake,
          hedgeOutcome === "YES" ? "yes" : "no"
        )
      : { output: 0, priceAfter: safeYes, priceImpact: 0 };

  // Fair shares = effectiveStake / outcomeProb; cap swap output against runaway edge values
  const fairShares = effectiveStake / outcomeProb;
  const rawOut =
    Number.isFinite(swapQuote.output) && swapQuote.output > 0 && swapQuote.output <= fairShares * 1.25
      ? swapQuote.output
      : fairShares;

  const hedgeSharesOut = Number(rawOut.toFixed(2));
  const rawImpact = Number.isFinite(swapQuote.priceImpact)
    ? Math.min(99, Math.abs(swapQuote.priceImpact) * 100)
    : 0;
  const hedgePriceImpactPct = Number(rawImpact.toFixed(2));

  const hedgeMaxPayoutUsd = hedgeSharesOut;
  const hedgeNetProfitIfTriggeredUsd = Math.max(0, hedgeMaxPayoutUsd - hedgeStakeUsd);

  // Recommended hedge covers the estimated adverse perp loss (capped at collateral)
  const estimatedPerpLossAtEvent = Math.min(
    collateralUsd,
    notionalUsd * (adverseMoveEstimatePct / 100)
  );
  const netMultiplier = Math.max(0.1, 1 / outcomeProb - 1);
  const recommendedHedgeStakeUsd = Number((estimatedPerpLossAtEvent / netMultiplier).toFixed(2));

  const downsideProtectionPct =
    collateralUsd > 0
      ? Math.min(100, Number(((hedgeNetProfitIfTriggeredUsd / collateralUsd) * 100).toFixed(1)))
      : 0;

  return {
    notionalUsd: Number(notionalUsd.toFixed(2)),
    liquidationPrice,
    liquidationDistancePct: Number(liquidationDistancePct.toFixed(2)),
    hedgeImpliedPrice: Number(outcomeProb.toFixed(2)),
    hedgeMaxPayoutUsd: Number(hedgeMaxPayoutUsd.toFixed(2)),
    hedgeSharesOut,
    hedgePriceImpactPct,
    hedgeNetProfitIfTriggeredUsd: Number(hedgeNetProfitIfTriggeredUsd.toFixed(2)),
    downsideProtectionPct,
    recommendedHedgeStakeUsd,
    totalCapitalRequiredUsd: Number((collateralUsd + hedgeStakeUsd).toFixed(2)),
  };
}

export function calculatePayoffCurve(params: {
  collateralUsd: number;
  leverage: number;
  side: PerpSide;
  hedgeStakeUsd: number;
  yesProbability: number;
  hedgeOutcome: "YES" | "NO";
}): PayoffPoint[] {
  const { collateralUsd, leverage, side, hedgeStakeUsd, yesProbability, hedgeOutcome } = params;
  const notionalUsd = collateralUsd * leverage;
  const outcomeProb = hedgeOutcome === "YES" ? yesProbability : 1 - yesProbability;
  const safeProb = Math.min(0.95, Math.max(0.05, outcomeProb));
  const hedgeNetPayout = hedgeStakeUsd / safeProb - hedgeStakeUsd;

  const moves = [-20, -15, -10, -5, 0, 5, 10, 15, 20];

  return moves.map((movePct) => {
    const directionalMove = side === "LONG" ? movePct : -movePct;
    const rawPerpPnl = notionalUsd * (directionalMove / 100);
    // Perp loss is capped at -collateralUsd (liquidation)
    const unhedgedPnl = Number(Math.max(-collateralUsd, rawPerpPnl).toFixed(2));

    // Hedge triggers when the position moves adversely by >= 5%
    const hedgeTriggered = directionalMove <= -5;
    const hedgePnl = hedgeTriggered ? hedgeNetPayout : -hedgeStakeUsd;
    const hedgedPnl = Number((unhedgedPnl + hedgePnl).toFixed(2));

    return {
      priceMovePct: movePct,
      label: `${movePct > 0 ? "+" : ""}${movePct}%`,
      unhedgedPnl,
      hedgedPnl,
    };
  });
}
