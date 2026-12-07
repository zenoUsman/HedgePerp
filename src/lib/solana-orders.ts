import {
  ComputeBudgetProgram,
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  PM_AMM_PROGRAM_ID,
  PM_AMM_USDC_MINT,
  WSOL_MINT,
  buildPmAmmAccrueIx,
  buildPmAmmSwapIxs,
  createPmAmmReadOnlyClient,
} from "./pm-amm";
import {
  JUPITER_PERPS_PROGRAM_ID,
  buildJupiterPerpsMarketRequestIx,
} from "./jupiter-perps";
import {
  buildOpenPerpPositionIx,
  getHedgePerpProgramId,
} from "./hedgeperp-program";
import type { PerpAsset, PerpSide } from "./schemas";

export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
export const PREDICT_PM_AMM_PROGRAM_ID = PM_AMM_PROGRAM_ID;

export function getHedgeEscrowVaultPda(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("hedgeperp-devnet-margin-escrow")],
    PM_AMM_PROGRAM_ID
  );
  return pda;
}

export async function buildDevnetHedgedOrderTransaction(params: {
  connection: Connection;
  payer: PublicKey;
  asset: PerpAsset;
  side: PerpSide;
  leverage: number;
  collateralUsd: number;
  entryPrice: number;
  eventMarketId: string;
  hedgeOutcome: "YES" | "NO";
  hedgeStakeUsd: number;
}): Promise<{ tx: Transaction; onchainPositionId?: string }> {
  const {
    connection,
    payer,
    asset,
    side,
    leverage,
    collateralUsd,
    entryPrice,
    eventMarketId,
    hedgeOutcome,
    hedgeStakeUsd,
  } = params;

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    feePayer: payer,
    recentBlockhash: blockhash,
  });

  let includedRealPmAmmSwap = false;
  let includedRealJupiterPerps = false;
  let includedCustomDevnetPerp = false;
  let onchainPositionId: string | undefined;
  let marginEscrowSol = 0;

  // 1a. If our custom Devnet Anchor Perps program (hedgeperp_perps) is configured,
  //     open a real on-chain PerpPosition PDA and lock SOL collateral in its Vault PDA!
  const hedgePerpProgramId = getHedgePerpProgramId();
  if (hedgePerpProgramId) {
    const positionId = BigInt(Date.now());
    const collateralSol = Math.min(0.05, Math.max(0.005, Number((collateralUsd / 50_000).toFixed(4))));
    const collateralLamports = BigInt(Math.round(collateralSol * LAMPORTS_PER_SOL));
    tx.add(
      buildOpenPerpPositionIx({
        programId: hedgePerpProgramId,
        owner: payer,
        positionId,
        asset,
        side,
        leverage,
        collateralLamports,
        entryPriceUsd: entryPrice,
      })
    );
    includedCustomDevnetPerp = true;
    onchainPositionId = positionId.toString();
  }

  // 1b. Attach Jupiter Perps instruction when connected to mainnet-beta JLP pool
  if (!includedCustomDevnetPerp) {
    try {
      const jupIx = await buildJupiterPerpsMarketRequestIx({
        connection,
        owner: payer,
        asset,
        side,
        collateralUsd,
        leverage,
        entryPrice,
      });
      if (jupIx) {
        tx.add(jupIx);
        includedRealJupiterPerps = true;
      }
    } catch {
      // Devnet cluster does not host mainnet JLP pool
    }
  }

  // 2. Real $PREDICT pm-AMM swap on Devnet (supports both wSOL & mUSDC markets!)
  if (hedgeStakeUsd > 0) {
    try {
      const marketPubkey = new PublicKey(eventMarketId);
      const pmClient = createPmAmmReadOnlyClient(connection);
      const marketAcc = await pmClient.fetchMarket(marketPubkey);
      const collateralMint = marketAcc?.collateralMint ?? PM_AMM_USDC_MINT;
      const isWsol = collateralMint.equals(WSOL_MINT);

      if (isWsol) {
        const stakeSol = Math.min(0.05, Math.max(0.005, Number((hedgeStakeUsd / 5000).toFixed(4))));
        tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
        const swapIxs = await buildPmAmmSwapIxs({
          connection,
          signer: payer,
          marketAddress: marketPubkey.toBase58(),
          outcome: hedgeOutcome,
          stakeHuman: stakeSol,
          collateralMint: WSOL_MINT,
        });
        for (const ix of swapIxs) {
          tx.add(ix);
        }
        includedRealPmAmmSwap = true;
      } else {
        const userUsdcAta = getAssociatedTokenAddressSync(PM_AMM_USDC_MINT, payer);
        let usdcHuman = 0;
        try {
          const ataBalance = await connection.getTokenAccountBalance(userUsdcAta);
          usdcHuman = Number(ataBalance.value.uiAmount ?? 0);
        } catch {
          usdcHuman = 0;
        }

        if (usdcHuman >= hedgeStakeUsd) {
          tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }));
          const swapIxs = await buildPmAmmSwapIxs({
            connection,
            signer: payer,
            marketAddress: marketPubkey.toBase58(),
            outcome: hedgeOutcome,
            stakeHuman: hedgeStakeUsd,
            collateralMint: PM_AMM_USDC_MINT,
          });
          for (const ix of swapIxs) {
            tx.add(ix);
          }
          includedRealPmAmmSwap = true;
        } else {
          // No mUSDC available: invoke permissionless $PREDICT pm-AMM `accrue` so
          // GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y is still called in the tx!
          const accrueIx = await buildPmAmmAccrueIx({
            connection,
            marketAddress: marketPubkey.toBase58(),
          });
          const simTx = new Transaction({ feePayer: payer, recentBlockhash: blockhash }).add(
            accrueIx
          );
          const sim = await connection.simulateTransaction(simTx);
          if (!sim.value.err) {
            tx.add(accrueIx);
          }
        }
      }
    } catch {
      // Proceed to Devnet SOL margin escrow
    }
  }

  // 3. When neither custom Perps nor pm-AMM swap ran (e.g. mUSDC faucet capped & no custom program ID),
  //    lock Devnet SOL into the user's wSOL margin account so SOL is visibly deducted on Open and unwrapped on Close!
  if (!includedRealPmAmmSwap && !includedCustomDevnetPerp) {
    marginEscrowSol = Math.min(
      0.05,
      Math.max(0.005, Number(((collateralUsd + hedgeStakeUsd) / 50_000).toFixed(4)))
    );
    const userWsolAta = getAssociatedTokenAddressSync(WSOL_MINT, payer);
    tx.add(
      createAssociatedTokenAccountIdempotentInstruction(payer, userWsolAta, payer, WSOL_MINT),
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: userWsolAta,
        lamports: Math.round(marginEscrowSol * LAMPORTS_PER_SOL),
      }),
      createSyncNativeInstruction(userWsolAta)
    );
  }

  // 4. Only append a compact Memo if neither custom Perps nor pm-AMM swap ran
  //    (avoids exceeding Solana's 1232-byte packet limit when both on-chain legs are included).
  if (!includedCustomDevnetPerp && !includedRealPmAmmSwap) {
    const compactMemo = `HP|${asset}|${side}|${leverage}x|C:${collateralUsd}|H:${hedgeOutcome}:${hedgeStakeUsd}`;
    tx.add(
      new TransactionInstruction({
        keys: [{ pubkey: payer, isSigner: true, isWritable: true }],
        programId: MEMO_PROGRAM_ID,
        data: Buffer.from(compactMemo, "utf-8"),
      })
    );
  }

  return { tx, onchainPositionId };
}
