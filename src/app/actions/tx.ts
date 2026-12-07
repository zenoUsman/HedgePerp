"use server";

import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { z } from "zod";
import { authActionClient } from "@/lib/safe-action";
import { MEMO_PROGRAM_ID, buildDevnetHedgedOrderTransaction } from "@/lib/solana-orders";
import {
  createCloseAccountInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  PM_AMM_USDC_MINT,
  WSOL_MINT,
  buildCreateMusdcMarketIxs,
  buildCreateWsolMarketIxs,
  buildPmAmmSellAllIxs,
  fetchUserOutcomeBalances,
} from "@/lib/pm-amm";
import {
  buildClosePerpPositionIx,
  getHedgePerpProgramId,
} from "@/lib/hedgeperp-program";
import { perpAssetSchema, perpSideSchema } from "@/lib/schemas";

const buildTxSchema = z.object({
  asset: perpAssetSchema,
  side: perpSideSchema,
  leverage: z.number().min(1).max(50),
  collateralUsd: z.number().min(10),
  entryPrice: z.number().positive(),
  eventMarketId: z.string().min(1),
  hedgeOutcome: z.enum(["YES", "NO"]),
  hedgeStakeUsd: z.number().min(0),
});

function getDevnetSafeRpcUrl(): string {
  const cluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet";
  const configured = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim();
  if (
    configured &&
    (cluster === "mainnet-beta" || !configured.toLowerCase().includes("mainnet"))
  ) {
    return configured;
  }
  return "https://api.devnet.solana.com";
}

export const buildDevnetTransactionAction = authActionClient
  .inputSchema(buildTxSchema)
  .action(async ({ parsedInput, ctx }) => {
    const connection = new Connection(getDevnetSafeRpcUrl(), "confirmed");

    const payer = new PublicKey(ctx.walletAddress);
    const { tx, onchainPositionId } = await buildDevnetHedgedOrderTransaction({
      connection,
      payer,
      asset: parsedInput.asset,
      side: parsedInput.side,
      leverage: parsedInput.leverage,
      collateralUsd: parsedInput.collateralUsd,
      entryPrice: parsedInput.entryPrice,
      eventMarketId: parsedInput.eventMarketId,
      hedgeOutcome: parsedInput.hedgeOutcome,
      hedgeStakeUsd: parsedInput.hedgeStakeUsd,
    });

    const serialized = tx.serialize({
      requireAllSignatures: false,
      verifySignatures: false,
    });

    return {
      txBase64: Buffer.from(serialized).toString("base64"),
      onchainPositionId,
    };
  });

export const buildCreateWsolMarketAction = authActionClient
  .inputSchema(
    z.object({
      name: z.string().min(3).max(48),
      initialPriceBps: z.number().min(500).max(9500).default(3500),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const connection = new Connection(
      process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com",
      "confirmed"
    );
    const authority = new PublicKey(ctx.walletAddress);

    // Use 50 mUSDC if available; otherwise automatically deploy a 0.05 SOL (wSOL) pool
    const userUsdcAta = getAssociatedTokenAddressSync(PM_AMM_USDC_MINT, authority);
    let usdcHuman = 0;
    try {
      const bal = await connection.getTokenAccountBalance(userUsdcAta);
      usdcHuman = Number(bal.value.uiAmount ?? 0);
    } catch {
      usdcHuman = 0;
    }

    const { initIx, depositIxs, marketAddress } =
      usdcHuman >= 50
        ? await buildCreateMusdcMarketIxs({
            connection,
            authority,
            name: parsedInput.name,
            initialPriceBps: parsedInput.initialPriceBps,
            depositUsdc: 50,
          })
        : await buildCreateWsolMarketIxs({
            connection,
            authority,
            name: parsedInput.name,
            initialPriceBps: parsedInput.initialPriceBps,
            depositSol: 0.05,
          });

    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const tx1 = new Transaction({ feePayer: authority, recentBlockhash: blockhash }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      initIx
    );
    const tx2 = new Transaction({ feePayer: authority, recentBlockhash: blockhash }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      ...depositIxs
    );

    return {
      txsBase64: [
        Buffer.from(
          tx1.serialize({ requireAllSignatures: false, verifySignatures: false })
        ).toString("base64"),
        Buffer.from(
          tx2.serialize({ requireAllSignatures: false, verifySignatures: false })
        ).toString("base64"),
      ],
      marketAddress,
    };
  });

export const buildCloseHedgeTransactionAction = authActionClient
  .inputSchema(
    z.object({
      orderId: z.string().min(1),
      marketAddress: z.string().optional().nullable(),
      onchainPositionId: z.string().optional().nullable(),
      exitPriceUsd: z.number().positive(),
      outcome: z.enum(["YES", "NO"]),
      realizedPnl: z.number(),
    })
  )
  .action(async ({ parsedInput, ctx }) => {
    const connection = new Connection(
      process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com",
      "confirmed"
    );
    const signer = new PublicKey(ctx.walletAddress);
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: signer, recentBlockhash: blockhash });

    // 1. If this position was opened on our custom Devnet Anchor Perps program,
    //    call close_position to settle collateral +/- leveraged PnL from the Vault PDA!
    const hedgePerpProgramId = getHedgePerpProgramId();
    if (hedgePerpProgramId && parsedInput.onchainPositionId) {
      try {
        tx.add(
          buildClosePerpPositionIx({
            programId: hedgePerpProgramId,
            owner: signer,
            positionId: BigInt(parsedInput.onchainPositionId),
            exitPriceUsd: parsedInput.exitPriceUsd,
          })
        );
      } catch {
        // Invalid position ID
      }
    }

    let soldAmountHuman = 0;
    if (parsedInput.marketAddress) {
      try {
        const { instructions, soldAmountHuman: sold } = await buildPmAmmSellAllIxs({
          connection,
          signer,
          marketAddress: parsedInput.marketAddress,
          outcome: parsedInput.outcome,
        });
        if (instructions.length > 0) {
          tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
          for (const ix of instructions) {
            tx.add(ix);
          }
          soldAmountHuman = sold;
        }
      } catch {
        // Fallback to Close Memo if market has zero user outcome tokens
      }
    }

    // If no pm-AMM outcome tokens were sold, unwrap any locked wSOL margin back to native SOL
    if (soldAmountHuman === 0) {
      try {
        const userWsolAta = getAssociatedTokenAddressSync(WSOL_MINT, signer);
        const wsolInfo = await connection.getAccountInfo(userWsolAta);
        if (wsolInfo) {
          tx.add(createCloseAccountInstruction(userWsolAta, signer, signer));
        }
      } catch {
        // No wSOL margin account to unwrap
      }
    }

    // Only attach a compact Memo if neither custom close_position nor pm-AMM sell ran
    if (!hedgePerpProgramId && soldAmountHuman === 0) {
      const compactClose = `HP-CLOSE|${parsedInput.orderId}|${parsedInput.outcome}|PNL:${parsedInput.realizedPnl.toFixed(2)}`;
      tx.add(
        new TransactionInstruction({
          keys: [{ pubkey: signer, isSigner: true, isWritable: true }],
          programId: MEMO_PROGRAM_ID,
          data: Buffer.from(compactClose, "utf-8"),
        })
      );
    }

    return {
      txBase64: Buffer.from(
        tx.serialize({ requireAllSignatures: false, verifySignatures: false })
      ).toString("base64"),
      soldAmountHuman,
    };
  });

export const fetchOutcomeBalancesAction = authActionClient
  .inputSchema(z.object({ marketAddresses: z.array(z.string()) }))
  .action(async ({ parsedInput, ctx }) => {
    const connection = new Connection(
      process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com",
      "confirmed"
    );
    const balances = await fetchUserOutcomeBalances({
      connection,
      owner: new PublicKey(ctx.walletAddress),
      marketAddresses: parsedInput.marketAddresses,
    });
    return { balances };
  });
