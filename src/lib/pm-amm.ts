import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  NATIVE_MINT,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  PROTOCOL_DAO,
  PmAmmClient,
  decodeName,
  deriveMarketPda,
  deriveNoMint,
  deriveYesMint,
  i80f48ToNumber,
  priceFromReserves,
  randomU48,
  toRaw,
} from "@pm-amm/sdk";
import type { PredictionEventMarket } from "./markets";

export const PM_AMM_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PREDICT_PM_AMM_PROGRAM_ID ||
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"
);

export const PM_AMM_USDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_PREDICT_USDC_MINT ||
  "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
);

export const WSOL_MINT = NATIVE_MINT;

export function createPmAmmReadOnlyClient(
  connection: Connection,
  collateralMint: PublicKey = PM_AMM_USDC_MINT
): PmAmmClient {
  return PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, collateralMint);
}

export async function fetchLivePmAmmMarkets(
  rpcUrl?: string
): Promise<PredictionEventMarket[]> {
  const connection = new Connection(
    rpcUrl || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com",
    "confirmed"
  );
  const client = createPmAmmReadOnlyClient(connection, PM_AMM_USDC_MINT);
  const rawMarkets = await client.fetchAllMarkets(443);
  const nowSec = Math.floor(Date.now() / 1000);

  const eligible = rawMarkets.filter(({ account }) => {
    const endTs = Number(account.endTs.toString());
    const resYes = Number(account.reserveYes.toString());
    const resNo = Number(account.reserveNo.toString());
    const supportedMint =
      account.collateralMint.equals(PM_AMM_USDC_MINT) ||
      account.collateralMint.equals(WSOL_MINT);
    return supportedMint && !account.resolved && endTs > nowSec && resYes > 0 && resNo > 0;
  });

  // Separate $PREDICT mUSDC markets and wSOL markets, deduplicating identical titles
  const musdcMarkets = eligible
    .filter(({ account }) => account.collateralMint.equals(PM_AMM_USDC_MINT))
    .sort((a, b) => Number(b.account.lZero.toString()) - Number(a.account.lZero.toString()));

  const wsolMarkets = eligible
    .filter(({ account }) => account.collateralMint.equals(WSOL_MINT))
    .sort((a, b) => Number(b.account.startTs.toString()) - Number(a.account.startTs.toString()));

  const dedupe = (list: typeof eligible, limit: number) => {
    const seen = new Set<string>();
    const out: typeof eligible = [];
    for (const item of list) {
      const name = (decodeName(item.account.name) || item.publicKey.toBase58().slice(0, 8)).trim();
      if (seen.has(name)) continue;
      seen.add(name);
      out.push(item);
      if (out.length >= limit) break;
    }
    return out;
  };

  // Show top 8 live $PREDICT mUSDC markets + top 4 unique [wSOL] pools
  const active = [...dedupe(musdcMarkets, 8), ...dedupe(wsolMarkets, 4)];

  return active.map(({ publicKey, account }) => {
    const rawTitle = decodeName(account.name) || `Market ${publicKey.toBase58().slice(0, 8)}`;
    const isWsol = account.collateralMint.equals(WSOL_MINT);
    const scale = isWsol ? 1e9 : 1e6;
    const endTs = Number(account.endTs.toString());
    const startTs = Number(account.startTs.toString());
    const lZero = i80f48ToNumber(account.lZero) / scale;
    const totalDuration = Math.max(1, endTs - startTs);
    const remaining = Math.max(0, endTs - nowSec);
    const lEff = lZero * Math.sqrt(remaining / totalDuration);

    const resYes = i80f48ToNumber(account.reserveYes) / scale;
    const resNo = i80f48ToNumber(account.reserveNo) / scale;
    const rawPrice = lEff > 0 ? priceFromReserves(resYes, resNo, lEff) : 0.5;
    const yesProbability = Number(Math.min(0.98, Math.max(0.02, rawPrice)).toFixed(2));
    const liquidityUsd = isWsol
      ? Math.max(1, Math.round((resYes + resNo) * 65))
      : Math.max(1, Math.round(resYes + resNo));

    return {
      id: publicKey.toBase58(),
      title: isWsol ? `[wSOL] ${rawTitle}` : rawTitle,
      category: "Crypto Price",
      venue: "$PREDICT pm-AMM",
      correlatedAssets: ["SOL-PERP", "ETH-PERP", "BTC-PERP"],
      recommendedForSide: "LONG",
      yesProbability,
      liquidityUsd,
      expiresAt: new Date(endTs * 1000).toISOString().slice(0, 10),
      adverseMoveEstimatePct: 10.0,
      collateralMint: account.collateralMint.toBase58(),
    };
  });
}

export async function buildCreateMusdcMarketIxs(params: {
  connection: Connection;
  authority: PublicKey;
  name: string;
  initialPriceBps?: number;
  depositUsdc?: number;
}): Promise<{
  initIx: TransactionInstruction;
  depositIxs: TransactionInstruction[];
  marketAddress: string;
}> {
  const { connection, authority, name, initialPriceBps = 3500, depositUsdc = 50 } = params;
  const client = createPmAmmReadOnlyClient(connection, PM_AMM_USDC_MINT);
  const marketId = randomU48();
  const marketPda = deriveMarketPda(PM_AMM_PROGRAM_ID, marketId);
  const endTs = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7;

  const initIx = await client.ix.initializeMarket({
    authority,
    marketId,
    endTs,
    name: name.slice(0, 60),
    initialPriceBps,
  });

  const depositIx = await client.ix.depositLiquidity({
    signer: authority,
    market: marketPda,
    amount: toRaw(depositUsdc, 6),
  });

  return { initIx, depositIxs: [depositIx], marketAddress: marketPda.toBase58() };
}

export async function buildCreateWsolMarketIxs(params: {
  connection: Connection;
  authority: PublicKey;
  name: string;
  initialPriceBps?: number;
  depositSol?: number;
}): Promise<{
  initIx: TransactionInstruction;
  depositIxs: TransactionInstruction[];
  marketAddress: string;
}> {
  const { connection, authority, name, initialPriceBps = 3500, depositSol = 0.05 } = params;
  const client = createPmAmmReadOnlyClient(connection, WSOL_MINT);
  const marketId = randomU48();
  const marketPda = deriveMarketPda(PM_AMM_PROGRAM_ID, marketId);
  const endTs = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7;
  const lamports = Math.round(depositSol * LAMPORTS_PER_SOL);

  const userWsolAta = getAssociatedTokenAddressSync(WSOL_MINT, authority);
  const wrapIxs = [
    createAssociatedTokenAccountIdempotentInstruction(
      authority,
      userWsolAta,
      authority,
      WSOL_MINT
    ),
    SystemProgram.transfer({
      fromPubkey: authority,
      toPubkey: userWsolAta,
      lamports,
    }),
    createSyncNativeInstruction(userWsolAta),
  ];

  const initIx = await client.ix.initializeMarket({
    authority,
    marketId,
    endTs,
    name: name.slice(0, 60),
    initialPriceBps,
  });

  const depositIx = await client.ix.depositLiquidity({
    signer: authority,
    market: marketPda,
    amount: lamports,
  });

  return {
    initIx,
    depositIxs: [...wrapIxs, depositIx],
    marketAddress: marketPda.toBase58(),
  };
}

export async function buildPmAmmSwapIxs(params: {
  connection: Connection;
  signer: PublicKey;
  marketAddress: string;
  outcome: "YES" | "NO";
  stakeHuman: number;
  collateralMint?: PublicKey;
}): Promise<TransactionInstruction[]> {
  const mint = params.collateralMint ?? PM_AMM_USDC_MINT;
  const isWsol = mint.equals(WSOL_MINT);
  const decimals = isWsol ? 9 : 6;
  const client = createPmAmmReadOnlyClient(params.connection, mint);
  const marketPda = new PublicKey(params.marketAddress);
  const amountInRaw = toRaw(params.stakeHuman, decimals);

  const ixs: TransactionInstruction[] = [];

  if (isWsol) {
    const userWsolAta = getAssociatedTokenAddressSync(WSOL_MINT, params.signer);
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(
        params.signer,
        userWsolAta,
        params.signer,
        WSOL_MINT
      ),
      SystemProgram.transfer({
        fromPubkey: params.signer,
        toPubkey: userWsolAta,
        lamports: amountInRaw,
      }),
      createSyncNativeInstruction(userWsolAta)
    );
  }

  // Per hackathon.md: ix.swap requires BOTH YES and NO ATAs of the user regardless of direction!
  const yesMint = deriveYesMint(PM_AMM_PROGRAM_ID, marketPda);
  const noMint = deriveNoMint(PM_AMM_PROGRAM_ID, marketPda);
  const userYesAta = getAssociatedTokenAddressSync(yesMint, params.signer);
  const userNoAta = getAssociatedTokenAddressSync(noMint, params.signer);

  ixs.push(
    createAssociatedTokenAccountIdempotentInstruction(
      params.signer,
      userYesAta,
      params.signer,
      yesMint
    ),
    createAssociatedTokenAccountIdempotentInstruction(
      params.signer,
      userNoAta,
      params.signer,
      noMint
    )
  );

  // Ensure fee-recipient ATAs exist for this collateral mint (PROTOCOL_DAO is a PDA -> allowOwnerOffCurve = true)
  const daoFeeAta = getAssociatedTokenAddressSync(mint, PROTOCOL_DAO, true);
  ixs.push(
    createAssociatedTokenAccountIdempotentInstruction(
      params.signer,
      daoFeeAta,
      PROTOCOL_DAO,
      mint
    )
  );

  const marketAcc = await client.fetchMarket(marketPda);
  if (marketAcc?.authority) {
    const creatorFeeAta = getAssociatedTokenAddressSync(mint, marketAcc.authority, true);
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(
        params.signer,
        creatorFeeAta,
        marketAcc.authority,
        mint
      )
    );
  }

  const swapIx = await client.ix.swap({
    signer: params.signer,
    market: marketPda,
    direction: params.outcome === "YES" ? "usdcToYes" : "usdcToNo",
    amountIn: amountInRaw,
    minOutput: 0,
    creatorAuthority: marketAcc?.authority,
  });
  ixs.push(swapIx);

  return ixs;
}

export async function buildPmAmmSellAllIxs(params: {
  connection: Connection;
  signer: PublicKey;
  marketAddress: string;
  outcome: "YES" | "NO";
}): Promise<{ instructions: TransactionInstruction[]; soldAmountHuman: number }> {
  const baseClient = createPmAmmReadOnlyClient(params.connection, PM_AMM_USDC_MINT);
  const marketPda = new PublicKey(params.marketAddress);
  const marketAcc = await baseClient.fetchMarket(marketPda);
  const mint = marketAcc?.collateralMint ?? PM_AMM_USDC_MINT;
  const client = createPmAmmReadOnlyClient(params.connection, mint);

  const yesMint = deriveYesMint(PM_AMM_PROGRAM_ID, marketPda);
  const noMint = deriveNoMint(PM_AMM_PROGRAM_ID, marketPda);
  const sellMint = params.outcome === "YES" ? yesMint : noMint;
  const userSellAta = getAssociatedTokenAddressSync(sellMint, params.signer);

  let rawAmount = BigInt(0);
  let humanAmount = 0;
  try {
    const bal = await params.connection.getTokenAccountBalance(userSellAta);
    rawAmount = BigInt(bal.value.amount);
    humanAmount = Number(bal.value.uiAmount ?? 0);
  } catch {
    return { instructions: [], soldAmountHuman: 0 };
  }

  if (rawAmount <= BigInt(0)) {
    return { instructions: [], soldAmountHuman: 0 };
  }

  const ixs: TransactionInstruction[] = [];
  const userYesAta = getAssociatedTokenAddressSync(yesMint, params.signer);
  const userNoAta = getAssociatedTokenAddressSync(noMint, params.signer);
  const userCollateralAta = getAssociatedTokenAddressSync(mint, params.signer);

  ixs.push(
    createAssociatedTokenAccountIdempotentInstruction(
      params.signer,
      userYesAta,
      params.signer,
      yesMint
    ),
    createAssociatedTokenAccountIdempotentInstruction(
      params.signer,
      userNoAta,
      params.signer,
      noMint
    ),
    createAssociatedTokenAccountIdempotentInstruction(
      params.signer,
      userCollateralAta,
      params.signer,
      mint
    )
  );

  const daoFeeAta = getAssociatedTokenAddressSync(mint, PROTOCOL_DAO, true);
  ixs.push(
    createAssociatedTokenAccountIdempotentInstruction(
      params.signer,
      daoFeeAta,
      PROTOCOL_DAO,
      mint
    )
  );

  if (marketAcc?.authority) {
    const creatorFeeAta = getAssociatedTokenAddressSync(mint, marketAcc.authority, true);
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(
        params.signer,
        creatorFeeAta,
        marketAcc.authority,
        mint
      )
    );
  }

  const sellIx = await client.ix.swap({
    signer: params.signer,
    market: marketPda,
    direction: params.outcome === "YES" ? "yesToUsdc" : "noToUsdc",
    amountIn: rawAmount,
    minOutput: 0,
    creatorAuthority: marketAcc?.authority,
  });
  ixs.push(sellIx);

  // If the market uses wSOL, unwrap wSOL back into native SOL in the user's wallet
  if (mint.equals(WSOL_MINT)) {
    ixs.push(createCloseAccountInstruction(userCollateralAta, params.signer, params.signer));
  }

  return { instructions: ixs, soldAmountHuman: humanAmount };
}

export async function fetchUserOutcomeBalances(params: {
  connection: Connection;
  owner: PublicKey;
  marketAddresses: string[];
}): Promise<Record<string, { yes: number; no: number }>> {
  const result: Record<string, { yes: number; no: number }> = {};
  const unique = Array.from(new Set(params.marketAddresses)).filter(Boolean);

  const keys: PublicKey[] = [];
  const meta: Array<{ market: string; side: "yes" | "no" }> = [];

  for (const addr of unique) {
    try {
      const marketPda = new PublicKey(addr);
      const yesMint = deriveYesMint(PM_AMM_PROGRAM_ID, marketPda);
      const noMint = deriveNoMint(PM_AMM_PROGRAM_ID, marketPda);
      keys.push(getAssociatedTokenAddressSync(yesMint, params.owner));
      meta.push({ market: addr, side: "yes" });
      keys.push(getAssociatedTokenAddressSync(noMint, params.owner));
      meta.push({ market: addr, side: "no" });
      result[addr] = { yes: 0, no: 0 };
    } catch {
      // skip invalid base58
    }
  }

  if (keys.length === 0) return result;

  try {
    const accounts = await params.connection.getMultipleParsedAccounts(keys);
    accounts.value.forEach((acc, idx) => {
      const info = meta[idx];
      if (!acc || !info) return;
      const parsed = (acc.data as { parsed?: { info?: { tokenAmount?: { uiAmount?: number } } } })
        ?.parsed;
      const amt = Number(parsed?.info?.tokenAmount?.uiAmount ?? 0);
      if (Number.isFinite(amt)) {
        result[info.market][info.side] = Number(amt.toFixed(2));
      }
    });
  } catch {
    // ignore RPC batch failure
  }

  return result;
}

export async function buildPmAmmAccrueIx(params: {
  connection: Connection;
  marketAddress: string;
}): Promise<TransactionInstruction> {
  const client = createPmAmmReadOnlyClient(params.connection, PM_AMM_USDC_MINT);
  const marketPda = new PublicKey(params.marketAddress);
  return client.ix.accrue({ market: marketPda });
}
