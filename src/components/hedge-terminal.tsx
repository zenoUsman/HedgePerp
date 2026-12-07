"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL, PublicKey, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { useAction } from "next-safe-action/hooks";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowUpRight,
  ArrowDownRight,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  Droplets,
  KeyRound,
  LogOut,
  User,
  Info,
} from "lucide-react";
import { closeOrderAction, createHedgedPositionAction } from "@/app/actions/position";
import {
  authenticateWalletAction,
  getSessionDataAction,
  logoutAction,
  updateProfileAction,
} from "@/app/actions/auth";
import {
  buildCloseHedgeTransactionAction,
  buildCreateWsolMarketAction,
  buildDevnetTransactionAction,
} from "@/app/actions/tx";
import type { UserProfile } from "@/lib/sqlite-db";
import { openHedgedPositionSchema, type PerpAsset, type PerpSide } from "@/lib/schemas";
import { EVENT_MARKETS, PERP_MARKETS, type PredictionEventMarket } from "@/lib/markets";
import { calculateHedgeSummary, calculatePayoffCurve } from "@/lib/hedge-math";
import { PayoffChart } from "@/components/payoff-chart";
import { PriceChart, type PricePoint } from "@/components/price-chart";
import { NumberTicker } from "@/components/magicui/number-ticker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/components/ui/toast";

interface HedgeTerminalProps {
  initialPrices: Record<PerpAsset, number>;
  initialAsset?: PerpAsset;
}

interface ExecutedOrder {
  orderId: string;
  createdAt: string;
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
  txSignature?: string | null;
  closeTxSignature?: string | null;
  realizedPnl?: number | null;
  status?: "ACTIVE" | "CLOSED";
}

export function HedgeTerminal({ initialPrices, initialAsset = "SOL-PERP" }: HedgeTerminalProps) {
  const { connection } = useConnection();
  const { publicKey, signMessage, sendTransaction } = useWallet();
  const { setVisible: setWalletModalVisible } = useWalletModal();
  const { toast } = useToast();

  const [asset, setAsset] = useState<PerpAsset>(initialAsset);
  const [resolution, setResolution] = useState<"15" | "60" | "240">("60");
  const [side, setSide] = useState<PerpSide>("LONG");
  const [collateralInput, setCollateralInput] = useState<string>("500");
  const [leverage, setLeverage] = useState<number>(10);
  const [prices, setPrices] = useState<Record<PerpAsset, number>>(initialPrices);
  const [history, setHistory] = useState<PricePoint[]>([]);
  const [high24h, setHigh24h] = useState<number>(0);
  const [low24h, setLow24h] = useState<number>(0);
  const [eventMarkets, setEventMarkets] = useState<PredictionEventMarket[]>(EVENT_MARKETS);
  const [eventMarketId, setEventMarketId] = useState<string>(EVENT_MARKETS[0].id);
  const [hedgeOutcome, setHedgeOutcome] = useState<"YES" | "NO">("YES");
  const [hedgeStakeInput, setHedgeStakeInput] = useState<string>("85");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [txError, setTxError] = useState<string | null>(null);
  const [orders, setOrders] = useState<ExecutedOrder[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [displayNameInput, setDisplayNameInput] = useState<string>("");
  const [defaultLevInput, setDefaultLevInput] = useState<number>(10);
  const [authPending, setAuthPending] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const [solBalance, setSolBalance] = useState<number | null>(null);
  const [usdcBalance, setUsdcBalance] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAirdropping, setIsAirdropping] = useState(false);
  const [isClaimingFaucet, setIsClaimingFaucet] = useState(false);
  const [isCreatingPool, setIsCreatingPool] = useState(false);
  const [customPoolName, setCustomPoolName] = useState<string>("");
  const [customPoolOddsPct, setCustomPoolOddsPct] = useState<string>("35");
  const [poolFeedback, setPoolFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [closingOrderId, setClosingOrderId] = useState<string | null>(null);
  const [outcomeBalances, setOutcomeBalances] = useState<
    Record<string, { yes: number; no: number }>
  >({});
  const [txPending, setTxPending] = useState(false);

  const { executeAsync: execAuth } = useAction(authenticateWalletAction);
  const { executeAsync: execCloseOrder } = useAction(closeOrderAction);
  const { executeAsync: execLogout } = useAction(logoutAction);
  const { executeAsync, status, result } = useAction(createHedgedPositionAction);

  const loadMarketData = useCallback(
    async (
      selectedAsset: PerpAsset,
      selectedRes: string,
      opts?: { includeMarkets?: boolean; force?: boolean }
    ) => {
      const includeMarkets = opts?.includeMarkets ?? false;
      const force = opts?.force ?? false;
      setIsRefreshing(true);
      try {
        const params = new URLSearchParams({
          asset: selectedAsset,
          resolution: selectedRes,
          includeMarkets: includeMarkets ? "1" : "0",
        });
        if (force) params.set("force", "1");

        const res = await fetch(`/api/markets?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          prices?: Record<PerpAsset, number>;
          history?: PricePoint[];
          high24h?: number;
          low24h?: number;
          eventMarkets?: PredictionEventMarket[];
        };
        if (data.prices) setPrices(data.prices);
        if (data.history) setHistory(data.history);
        if (typeof data.high24h === "number") setHigh24h(data.high24h);
        if (typeof data.low24h === "number") setLow24h(data.low24h);
        if (data.eventMarkets && data.eventMarkets.length > 0) {
          setEventMarkets(data.eventMarkets);
          setEventMarketId((prev) =>
            data.eventMarkets!.some((m) => m.id === prev) ? prev : data.eventMarkets![0].id
          );
        }
      } finally {
        setIsRefreshing(false);
      }
    },
    []
  );

  // Load $PREDICT on-chain markets once on mount (separate from fast price/candle switches)
  useEffect(() => {
    loadMarketData(asset, resolution, { includeMarkets: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fast price + candle updates on pair / timeframe change (skips 11k Devnet accounts scan!)
  useEffect(() => {
    loadMarketData(asset, resolution, { includeMarkets: false });
    const interval = setInterval(
      () => loadMarketData(asset, resolution, { includeMarkets: false }),
      10000
    );
    return () => clearInterval(interval);
  }, [asset, resolution, loadMarketData]);

  const sendActiveTransaction = useCallback(
    async (tx: Transaction): Promise<string> => {
      if (!sendTransaction) {
        throw new Error("Wallet does not support sending transactions.");
      }
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, "confirmed");
      return sig;
    },
    [connection, sendTransaction]
  );

  const refreshBalance = useCallback(async () => {
    if (!publicKey) {
      setSolBalance(null);
      setUsdcBalance(null);
      return;
    }
    try {
      const lamports = await connection.getBalance(publicKey);
      setSolBalance(lamports / LAMPORTS_PER_SOL);
    } catch {
      setSolBalance(null);
    }
    try {
      const usdcMint = new PublicKey(
        process.env.NEXT_PUBLIC_PREDICT_USDC_MINT ||
        "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"
      );
      const accounts = await connection.getParsedTokenAccountsByOwner(publicKey, {
        mint: usdcMint,
      });
      const total = accounts.value.reduce(
        (sum, acc) => sum + Number(acc.account.data.parsed?.info?.tokenAmount?.uiAmount ?? 0),
        0
      );
      setUsdcBalance(total);
    } catch {
      setUsdcBalance(0);
    }
  }, [publicKey, connection]);

  useEffect(() => {
    refreshBalance();
  }, [refreshBalance]);

  useEffect(() => {
    let cancelled = false;
    getSessionDataAction().then((res) => {
      if (cancelled) return;
      if (res?.data?.authenticated && res.data.profile) {
        setProfile(res.data.profile);
        setDisplayNameInput(res.data.profile.displayName);
        setDefaultLevInput(res.data.profile.defaultLeverage);
        setLeverage(res.data.profile.defaultLeverage);
        setOrders(res.data.orders as ExecutedOrder[]);
      } else {
        setProfile(null);
        setOrders([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshOutcomeBalances = useCallback(async () => {
    if (!profile) {
      setOutcomeBalances({});
      return;
    }
    const addrs = Array.from(
      new Set([
        ...eventMarkets.map((m) => m.id),
        ...orders.map((o) => o.eventMarketId ?? "").filter(Boolean),
      ])
    );
    if (addrs.length === 0) return;
    try {
      const res = await fetch(
        `/api/balances?markets=${encodeURIComponent(addrs.join(","))}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        balances?: Record<string, { yes: number; no: number }>;
      };
      if (data.balances) {
        setOutcomeBalances(data.balances);
      }
    } catch {
      // Non-blocking background read
    }
  }, [profile, eventMarkets, orders]);

  useEffect(() => {
    refreshOutcomeBalances();
  }, [refreshOutcomeBalances]);

  async function handleSignInNacl() {
    if (!publicKey || !signMessage) {
      const msg = "Connected wallet does not support message signing.";
      setTxError(msg);
      toast.error("Wallet Sign-In", msg);
      return;
    }
    setAuthPending(true);
    setTxError(null);
    try {
      const nonce = crypto.randomUUID();
      const message = `Sign in to HedgePerp\nWallet: ${publicKey.toBase58()}\nNonce: ${nonce}`;
      const encoded = new TextEncoder().encode(message);
      const signature = await signMessage(encoded);
      const signatureBase58 = bs58.encode(signature);

      const res = await execAuth({
        walletAddress: publicKey.toBase58(),
        message,
        signatureBase58,
      });

      if (res?.data?.profile) {
        setProfile(res.data.profile);
        setDisplayNameInput(res.data.profile.displayName);
        setDefaultLevInput(res.data.profile.defaultLeverage);
        setLeverage(res.data.profile.defaultLeverage);
        setOrders(res.data.orders as ExecutedOrder[]);
        toast.success("Signed In (NaCl)", `Welcome, ${res.data.profile.displayName}`);
      } else if (res?.serverError) {
        setTxError(res.serverError);
        toast.error("Sign-In Failed", res.serverError);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Signature cancelled";
      const clean = msg.toLowerCase().includes("rejected") ? "Sign-in cancelled in wallet." : msg;
      setTxError(clean);
      toast.error("Wallet Sign-In", clean);
    } finally {
      setAuthPending(false);
    }
  }

  async function handleLogout() {
    await execLogout();
    setProfile(null);
    setOrders([]);
    setOutcomeBalances({});
    toast.info("Signed Out", "Session cleared.");
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileSavedMsg(null);
    setIsSavingProfile(true);
    try {
      const res = await updateProfileAction({
        displayName: displayNameInput,
        defaultLeverage: defaultLevInput,
      });
      if (res?.data?.profile) {
        setProfile(res.data.profile);
        setLeverage(res.data.profile.defaultLeverage);
        setProfileSavedMsg("Profile saved.");
        toast.success("Profile Updated", "Saved.");
      } else if (res?.serverError) {
        toast.error("Profile Update Failed", res.serverError);
      } else if (res?.validationErrors) {
        toast.error("Invalid Profile", "Display name must be 2–32 chars and leverage 1x–50x.");
      }
    } catch (err) {
      toast.error(
        "Profile Update Failed",
        err instanceof Error ? err.message : "Could not save profile."
      );
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function handleCloseOrder(order: ExecutedOrder) {
    setClosingOrderId(order.orderId);
    setTxError(null);
    try {
      const current = prices[order.asset] ?? order.entryPrice;
      const move = (current - order.entryPrice) / order.entryPrice;
      const signedMove = order.side === "LONG" ? move : -move;
      const realizedPnl = Number((order.collateralUsd * order.leverage * signedMove).toFixed(2));

      let closeTxSignature: string | undefined;
      if (publicKey) {
        const built = await buildCloseHedgeTransactionAction({
          orderId: order.orderId,
          marketAddress: order.eventMarketId,
          onchainPositionId: order.onchainPositionId,
          exitPriceUsd: current,
          outcome: order.hedgeOutcome,
          realizedPnl,
        });
        if (built?.data?.txBase64) {
          const tx = Transaction.from(Buffer.from(built.data.txBase64, "base64"));
          closeTxSignature = await sendActiveTransaction(tx);
        }
      }

      const res = await execCloseOrder({
        orderId: order.orderId,
        closeTxSignature,
        realizedPnl,
      });

      if (res?.data) {
        setOrders((prev) =>
          prev.map((o) =>
            o.orderId === order.orderId
              ? {
                ...o,
                status: "CLOSED",
                closeTxSignature: closeTxSignature ?? o.closeTxSignature,
                realizedPnl,
              }
              : o
          )
        );
        await refreshBalance();
        await refreshOutcomeBalances();
        toast.success(
          "Position Closed",
          `${order.asset} settled (${realizedPnl >= 0 ? "+" : ""}$${realizedPnl.toFixed(2)})`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to close position on-chain.";
      const clean = msg.toLowerCase().includes("rejected") ? "Close cancelled in wallet." : msg;
      setTxError(clean);
      toast.error("Close Failed", clean);
    } finally {
      setClosingOrderId(null);
    }
  }

  async function handleCreatePool() {
    if (!publicKey || !profile) {
      const msg = "Connect your Devnet wallet and sign in (NaCl) first.";
      setPoolFeedback({ type: "err", text: msg });
      toast.error("Authentication Required", msg);
      return;
    }
    setIsCreatingPool(true);
    setPoolFeedback(null);
    setTxError(null);
    try {
      const poolTitle = customPoolName.trim() || `${asset} Hedge Pool`;
      const oddsNum = Math.min(90, Math.max(10, Number(customPoolOddsPct) || 35));
      const built = await buildCreateWsolMarketAction({
        name: poolTitle.slice(0, 48),
        initialPriceBps: Math.round(oddsNum * 100),
      });
      if (!built?.data?.txsBase64?.length) {
        throw new Error(built?.serverError || "Failed to build pool transactions.");
      }

      for (const b64 of built.data.txsBase64) {
        const tx = Transaction.from(Buffer.from(b64, "base64"));
        await sendActiveTransaction(tx);
      }

      await refreshBalance();
      await loadMarketData(asset, resolution, { includeMarkets: true, force: true });
      if (built.data.marketAddress) {
        setEventMarketId(built.data.marketAddress);
      }
      setPoolFeedback({
        type: "ok",
        text: `Pool deployed & selected: ${built.data.marketAddress}`,
      });
      setCustomPoolName("");
      toast.success("Hedge Market Deployed", built.data.marketAddress);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create market";
      const clean = msg.toLowerCase().includes("rejected") ? "Transaction cancelled in wallet." : msg;
      setPoolFeedback({ type: "err", text: clean });
      toast.error("Pool Deployment Failed", clean);
    } finally {
      setIsCreatingPool(false);
    }
  }

  async function handleClaimFaucet() {
    if (!publicKey) return;
    setIsClaimingFaucet(true);
    setTxError(null);
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: publicKey.toBase58() }),
      });
      const data = (await res.json()) as {
        amount?: number;
        sol?: number;
        error?: string;
      };
      if (!res.ok) {
        const errMsg = data.error || "Faucet limit reached (1 claim per hour).";
        setTxError(errMsg);
        toast.error("Faucet Unavailable", errMsg);
      } else {
        const okMsg = `Claimed ${data.amount ?? 1000} mUSDC${data.sol ? ` + ${data.sol} SOL` : ""}!`;
        toast.success("Devnet Funds Claimed", okMsg);
        await refreshBalance();
      }
    } catch {
      const errMsg = "Failed to contact $PREDICT Devnet faucet.";
      setTxError(errMsg);
      toast.error("Faucet Error", errMsg);
    } finally {
      setIsClaimingFaucet(false);
    }
  }

  async function handleDevnetAirdrop() {
    if (!publicKey) return;
    setIsAirdropping(true);
    setTxError(null);
    try {
      const sig = await connection.requestAirdrop(publicKey, 1 * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, "confirmed");
      await refreshBalance();
      toast.success("SOL Airdropped", "Received 1 Devnet SOL.");
    } catch {
      const errMsg = "Devnet faucet rate-limited. Try faucet.solana.com for free Devnet SOL.";
      setTxError(errMsg);
      toast.error("Airdrop Rate-Limited", errMsg);
    } finally {
      setIsAirdropping(false);
    }
  }

  const markPrice = prices[asset] ?? PERP_MARKETS[asset].fallbackPrice;
  const priceChangePct = useMemo(() => {
    if (history.length < 2) return 0;
    const first = history[0].price;
    const last = history[history.length - 1].price;
    return first > 0 ? Number((((last - first) / first) * 100).toFixed(2)) : 0;
  }, [history]);

  const selectedMarket = useMemo(
    () => eventMarkets.find((m) => m.id === eventMarketId) ?? eventMarkets[0],
    [eventMarkets, eventMarketId]
  );

  const collateralUsd = Number(collateralInput) || 0;
  const hedgeStakeUsd = Number(hedgeStakeInput) || 0;

  const summary = useMemo(
    () =>
      calculateHedgeSummary({
        entryPrice: markPrice,
        collateralUsd,
        leverage,
        side,
        hedgeStakeUsd,
        yesProbability: selectedMarket.yesProbability,
        hedgeOutcome,
        adverseMoveEstimatePct: selectedMarket.adverseMoveEstimatePct,
        poolLiquidityUsd: selectedMarket.liquidityUsd,
      }),
    [markPrice, collateralUsd, leverage, side, hedgeStakeUsd, selectedMarket, hedgeOutcome]
  );

  const payoffCurve = useMemo(
    () =>
      calculatePayoffCurve({
        collateralUsd,
        leverage,
        side,
        hedgeStakeUsd,
        yesProbability: selectedMarket.yesProbability,
        hedgeOutcome,
      }),
    [collateralUsd, leverage, side, hedgeStakeUsd, selectedMarket, hedgeOutcome]
  );

  const portfolioStats = useMemo(() => {
    let unrealizedPnl = 0;
    let realizedPnl = 0;
    let activeCount = 0;
    for (const o of orders) {
      if (o.status === "CLOSED") {
        realizedPnl += o.realizedPnl ?? 0;
      } else {
        activeCount += 1;
        const current = prices[o.asset] ?? o.entryPrice;
        const move = (current - o.entryPrice) / o.entryPrice;
        const signedMove = o.side === "LONG" ? move : -move;
        unrealizedPnl += o.collateralUsd * o.leverage * signedMove;
      }
    }
    return {
      unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
      realizedPnl: Number(realizedPnl.toFixed(2)),
      activeCount,
    };
  }, [orders, prices]);

  function handleAutoOptimize() {
    setHedgeStakeInput(String(summary.recommendedHedgeStakeUsd));
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.hedgeStakeUsd;
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTxError(null);

    if (!profile) {
      const msg = "Sign in with your wallet (NaCl) first to place hedged orders.";
      setTxError(msg);
      toast.error("Sign-In Required", msg);
      return;
    }

    const parsed = openHedgedPositionSchema.safeParse({
      asset,
      side,
      collateralUsd: Number(collateralInput),
      leverage,
      eventMarketId: selectedMarket.id,
      eventMarketTitle: selectedMarket.title,
      eventProbability: selectedMarket.yesProbability,
      hedgeOutcome,
      hedgeStakeUsd: Number(hedgeStakeInput),
      walletAddress: publicKey?.toBase58(),
    });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    let confirmedSig: string | undefined;
    let builtPositionId: string | undefined;

    if (publicKey) {
      try {
        setTxPending(true);
        const built = await buildDevnetTransactionAction({
          asset,
          side,
          leverage,
          collateralUsd: parsed.data.collateralUsd,
          entryPrice: markPrice,
          eventMarketId: selectedMarket.id,
          hedgeOutcome,
          hedgeStakeUsd: parsed.data.hedgeStakeUsd,
        });
        if (!built?.data?.txBase64) {
          throw new Error(built?.serverError || "Failed to build Devnet transaction.");
        }
        builtPositionId = built.data.onchainPositionId;
        const tx = Transaction.from(Buffer.from(built.data.txBase64, "base64"));
        confirmedSig = await sendActiveTransaction(tx);
        await refreshBalance();
        await refreshOutcomeBalances();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Transaction cancelled";
        let clean = msg;
        if (msg.toLowerCase().includes("rejected")) {
          clean = "Transaction cancelled in wallet.";
        } else if (msg.includes("Attempt to debit") || msg.includes("insufficient")) {
          clean = "Insufficient Devnet SOL. Click Airdrop 1 SOL or fund at faucet.solana.com.";
        }
        setTxError(clean);
        toast.error("Transaction Failed", clean);
        setTxPending(false);
        return;
      } finally {
        setTxPending(false);
      }
    }

    const actionRes = await executeAsync({
      ...parsed.data,
      txSignature: confirmedSig,
      onchainPositionId: builtPositionId,
    });
    if (actionRes?.data) {
      const d = actionRes.data;
      setOrders((prev) => [
        {
          orderId: d.orderId,
          createdAt: d.createdAt,
          asset: d.asset,
          side: d.side,
          entryPrice: d.entryPrice,
          collateralUsd: d.collateralUsd,
          leverage: d.leverage,
          eventMarketTitle: d.eventMarketTitle,
          eventMarketId: d.eventMarketId,
          onchainPositionId: d.onchainPositionId,
          eventVenue: d.eventVenue,
          hedgeOutcome: d.hedgeOutcome,
          hedgeStakeUsd: d.hedgeStakeUsd,
          downsideProtectionPct: d.summary.downsideProtectionPct,
          txSignature: confirmedSig,
          status: "ACTIVE",
        },
        ...prev,
      ]);
      toast.success(
        "Hedged Position Confirmed",
        `${d.asset} ${d.side} ${d.leverage}x (${d.summary.downsideProtectionPct}% protected)`
      );
    } else if (actionRes?.serverError) {
      toast.error("Order Failed", actionRes.serverError);
    }
  }

  const isSubmitting = status === "executing" || txPending;

  return (
    <section
      id="terminal"
      className="min-h-[calc(100vh-3rem)] w-full overflow-x-hidden bg-background text-foreground"
    >
      {/* Full-Bleed Ticker Strip */}
      <div className="border-b bg-card/70">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-3 sm:gap-5">
            {/* Market Pair Switcher */}
            <div className="flex items-center gap-1 rounded-md border bg-background p-0.5">
              {(["SOL-PERP", "ETH-PERP", "BTC-PERP"] as PerpAsset[]).map((sym) => {
                const active = asset === sym;
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => {
                      setAsset(sym);
                      if (typeof window !== "undefined") {
                        window.history.replaceState(null, "", `/${sym}`);
                      }
                    }}
                    className={`rounded-sm px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${active
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:text-foreground"
                      }`}
                  >
                    {sym}
                  </button>
                );
              })}
            </div>

            {/* Live Mark Price */}
            <div className="flex items-baseline gap-2.5">
              <span className="text-base font-bold tracking-tight tabular-nums sm:text-lg">
                <NumberTicker value={markPrice} prefix="$" />
              </span>
              <span
                className={`text-xs font-medium tabular-nums ${priceChangePct >= 0 ? "text-[var(--positive)]" : "text-[var(--negative)]"
                  }`}
              >
                {priceChangePct >= 0 ? "+" : ""}
                {priceChangePct}%
              </span>
            </div>

            {/* Secondary Metrics */}
            <div className="hidden items-center gap-5 border-l pl-5 text-xs md:flex">
              {high24h > 0 && (
                <div>
                  <div className="text-[10px] text-muted-foreground">24h High / Low</div>
                  <div className="font-medium tabular-nums">
                    ${high24h.toLocaleString("en-US")} / ${low24h.toLocaleString("en-US")}
                  </div>
                </div>
              )}
              <div>
                <div className="text-[10px] text-muted-foreground">1h Funding</div>
                <div className="font-medium tabular-nums text-[var(--positive)]">
                  +{PERP_MARKETS[asset].fundingRateHourlyBps} bps
                </div>
              </div>
            </div>
          </div>

          {/* Right: Connected Wallet Balances & Faucet Controls */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {publicKey && (
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 sm:border-l sm:pl-4 text-xs">
                <div>
                  <div className="text-[10px] text-muted-foreground">SOL</div>
                  <div className="font-semibold tabular-nums">
                    {solBalance !== null ? solBalance.toFixed(3) : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">mUSDC</div>
                  <div className="font-semibold tabular-nums">
                    {usdcBalance !== null ? `$${usdcBalance.toFixed(2)}` : "—"}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleClaimFaucet}
                  disabled={isClaimingFaucet}
                  className="h-7 gap-1 px-2 text-[11px]"
                >
                  <Droplets className="h-3 w-3" />
                  {isClaimingFaucet ? "Claiming..." : "Claim mUSDC"}
                </Button>
                {(solBalance === null || solBalance < 0.05) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleDevnetAirdrop}
                    disabled={isAirdropping}
                    className="h-7 px-2 text-[11px]"
                  >
                    {isAirdropping ? "..." : "+1 SOL"}
                  </Button>
                )}
              </div>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => loadMarketData(asset, resolution, { includeMarkets: true, force: true })}
              aria-label="Refresh live prices"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </div>

      {/* Main Hairline-Divided Workspace */}
      <div className="mx-auto grid w-full max-w-[1600px] grid-cols-1 divide-y lg:grid-cols-12 lg:divide-y-0 lg:divide-x divide-border">
        {/* Left/Center Workspace: Chart + Positions/Markets/Profile */}
        <div className="flex min-w-0 flex-col divide-y divide-border lg:col-span-8 xl:col-span-9">
          {/* Chart Panel */}
          <div className="min-w-0 p-4 sm:px-6">
            <Tabs defaultValue="price">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <TabsList className="h-7 sm:h-8 p-0.5 sm:p-1">
                  <TabsTrigger value="price" className="px-2 sm:px-3 text-[11px] sm:text-xs">
                    {asset} Price
                  </TabsTrigger>
                  <TabsTrigger value="payoff" className="px-2 sm:px-3 text-[11px] sm:text-xs">
                    Payoff Curve
                  </TabsTrigger>
                </TabsList>

                <div className="flex items-center gap-1">
                  {(
                    [
                      { label: "15m", value: "15" },
                      { label: "1H", value: "60" },
                      { label: "4H", value: "240" },
                    ] as const
                  ).map((tf) => (
                    <button
                      key={tf.value}
                      type="button"
                      onClick={() => setResolution(tf.value)}
                      className={`rounded-sm px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${resolution === tf.value
                          ? "bg-muted text-foreground"
                          : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      {tf.label}
                    </button>
                  ))}
                </div>
              </div>

              <TabsContent value="price" className="mt-0">
                <PriceChart data={history} asset={asset} />
              </TabsContent>

              <TabsContent value="payoff" className="mt-0">
                <div className="mb-2 flex items-center justify-end gap-4 text-[11px]">
                  <span className="flex items-center gap-1.5 text-foreground">
                    <span className="inline-block h-0.5 w-3.5 bg-[var(--positive)]" />
                    Event-Hedged PnL
                  </span>
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="inline-block h-0.5 w-3.5 border-t border-dashed border-muted-foreground" />
                    Unhedged Perp PnL
                  </span>
                </div>
                <PayoffChart data={payoffCurve} />
              </TabsContent>
            </Tabs>
          </div>

          {/* Bottom Ledger Panel */}
          <div className="min-w-0 flex-1 p-4 sm:px-6">
            <Tabs defaultValue="positions">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                <TabsList className="h-7 sm:h-8 w-full sm:w-auto grid grid-cols-3 sm:inline-flex p-0.5 sm:p-1">
                  <TabsTrigger value="positions" className="px-1.5 sm:px-3 text-[11px] sm:text-xs">
                    Positions ({portfolioStats.activeCount})
                  </TabsTrigger>
                  <TabsTrigger value="markets" className="px-1.5 sm:px-3 text-[11px] sm:text-xs">
                    Markets ({eventMarkets.length})
                  </TabsTrigger>
                  <TabsTrigger value="profile" className="px-1.5 sm:px-3 text-[11px] sm:text-xs">
                    Profile
                  </TabsTrigger>
                </TabsList>

                {profile && (
                  <div className="flex items-center gap-4 text-xs tabular-nums">
                    <div>
                      <span className="text-muted-foreground">Unrealized: </span>
                      <span
                        className={`font-semibold ${portfolioStats.unrealizedPnl >= 0
                            ? "text-[var(--positive)]"
                            : "text-[var(--negative)]"
                          }`}
                      >
                        {portfolioStats.unrealizedPnl >= 0 ? "+" : ""}$
                        {portfolioStats.unrealizedPnl.toFixed(2)}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Realized: </span>
                      <span
                        className={`font-semibold ${portfolioStats.realizedPnl >= 0
                            ? "text-[var(--positive)]"
                            : "text-[var(--negative)]"
                          }`}
                      >
                        {portfolioStats.realizedPnl >= 0 ? "+" : ""}$
                        {portfolioStats.realizedPnl.toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Positions Tab */}
              <TabsContent value="positions" className="mt-0">
                {!profile ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-12 text-center text-xs text-muted-foreground">
                    <p>
                      Connect your Solana wallet and verify with NaCl to view and manage your
                      positions.
                    </p>
                    {!publicKey ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setWalletModalVisible(true)}
                      >
                        Connect Wallet
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleSignInNacl}
                        disabled={authPending}
                        className="gap-1.5"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        {authPending ? "Signing..." : "Sign In with Wallet (NaCl)"}
                      </Button>
                    )}
                  </div>
                ) : orders.length === 0 ? (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    No open or historical positions yet. Configure an order on the right to open
                    one.
                  </div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-[620px] text-left text-xs tabular-nums">
                      <thead>
                        <tr className="border-b text-[11px] text-muted-foreground">
                          <th className="pb-2.5 pr-3 font-medium">Market</th>
                          <th className="pb-2.5 pr-3 font-medium">Entry</th>
                          <th className="pb-2.5 pr-3 font-medium">Notional</th>
                          <th className="pb-2.5 pr-3 font-medium">PnL</th>
                          <th className="pb-2.5 pr-3 font-medium">$PREDICT Hedge</th>
                          <th className="pb-2.5 pr-3 font-medium">Tx Proof</th>
                          <th className="pb-2.5 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {orders.map((order) => {
                          const current = prices[order.asset] ?? order.entryPrice;
                          const move = (current - order.entryPrice) / order.entryPrice;
                          const signedMove = order.side === "LONG" ? move : -move;
                          const pnl =
                            order.status === "CLOSED" && order.realizedPnl != null
                              ? order.realizedPnl
                              : order.collateralUsd * order.leverage * signedMove;
                          return (
                            <tr key={order.orderId} className="hover:bg-muted/30 transition-colors">
                              <td className="py-3 pr-3">
                                <div className="font-semibold text-foreground">{order.asset}</div>
                                <div
                                  className={`text-[11px] font-medium ${order.side === "LONG"
                                      ? "text-[var(--positive)]"
                                      : "text-[var(--negative)]"
                                    }`}
                                >
                                  {order.side} {order.leverage}x
                                </div>
                              </td>
                              <td className="py-3 pr-3">
                                ${order.entryPrice.toLocaleString("en-US")}
                              </td>
                              <td className="py-3 pr-3">
                                ${(order.collateralUsd * order.leverage).toLocaleString("en-US")}
                              </td>
                              <td
                                className={`py-3 pr-3 font-semibold ${pnl >= 0 ? "text-[var(--positive)]" : "text-[var(--negative)]"
                                  }`}
                              >
                                {pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}
                              </td>
                              <td className="py-3 pr-3 max-w-[220px]">
                                <div className="truncate font-medium text-foreground">
                                  {order.hedgeOutcome} · ${order.hedgeStakeUsd}
                                </div>
                                <div className="truncate text-[11px] text-muted-foreground">
                                  {order.eventMarketTitle}
                                </div>
                              </td>
                              <td className="py-3 pr-3">
                                <div className="flex flex-col gap-0.5">
                                  {order.txSignature ? (
                                    <a
                                      href={`https://solscan.io/tx/${order.txSignature}?cluster=devnet`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                                    >
                                      Open <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    <span className="text-[11px] text-muted-foreground">—</span>
                                  )}
                                  {order.closeTxSignature && (
                                    <a
                                      href={`https://solscan.io/tx/${order.closeTxSignature}?cluster=devnet`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                                    >
                                      Close <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 text-right">
                                {order.status === "CLOSED" ? (
                                  <Badge variant="muted">Closed</Badge>
                                ) : (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={closingOrderId === order.orderId}
                                    onClick={() => handleCloseOrder(order)}
                                    className="h-7 px-2.5 text-[11px]"
                                  >
                                    {closingOrderId === order.orderId ? "Closing..." : "Close"}
                                  </Button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </TabsContent>

              {/* Live $PREDICT Markets Tab */}
              <TabsContent value="markets" className="mt-0 space-y-4">
                <div className="rounded-md border bg-card p-3 text-xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-foreground">
                        Deploy custom $PREDICT hedge market
                      </span>
                      <span className="group relative inline-flex items-center">
                        <button
                          type="button"
                          aria-label="What is a custom $PREDICT hedge market?"
                          className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus:outline-none cursor-pointer"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </button>
                        <span
                          role="tooltip"
                          className="pointer-events-none invisible absolute bottom-full left-0 z-30 mb-1.5 w-64 rounded-md border bg-popover px-2.5 py-2 text-[11px] font-normal leading-relaxed text-popover-foreground opacity-0 shadow-md transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
                        >
                          Deploys a live on-chain $PREDICT pm-AMM pool on Devnet seeded with 50
                          mUSDC (or 0.05 wSOL). Pair it with any perp trade and earn 1% creator
                          fees on swaps.
                        </span>
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      Seeds 50 mUSDC or 0.05 SOL
                    </span>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Input
                      value={customPoolName}
                      onChange={(e) => setCustomPoolName(e.target.value)}
                      placeholder={`Will ${PERP_MARKETS[asset].baseAsset} drop >10% by Friday?`}
                      maxLength={48}
                      className="h-8 text-xs sm:flex-1"
                    />
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5">
                        <Label htmlFor="poolOdds" className="whitespace-nowrap text-[11px]">
                          YES %
                        </Label>
                        <Input
                          id="poolOdds"
                          type="number"
                          min={10}
                          max={90}
                          value={customPoolOddsPct}
                          onChange={(e) => setCustomPoolOddsPct(e.target.value)}
                          className="h-8 w-16 text-xs"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleCreatePool}
                        disabled={isCreatingPool || !profile}
                        className="h-8 px-3 text-xs whitespace-nowrap"
                      >
                        {isCreatingPool ? "Deploying..." : "Create Market"}
                      </Button>
                    </div>
                  </div>
                </div>

                {poolFeedback && (
                  <div
                    className={`rounded-md border px-3 py-2 text-xs ${poolFeedback.type === "err"
                        ? "border-destructive/40 bg-destructive/10 text-destructive"
                        : "bg-card text-foreground"
                      }`}
                  >
                    {poolFeedback.text}
                  </div>
                )}

                <div className="divide-y border-t">
                  {eventMarkets.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="truncate text-xs font-medium text-foreground">
                          {m.title}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          Liq ${m.liquidityUsd.toLocaleString("en-US")} · Exp {m.expiresAt}
                          {outcomeBalances[m.id] &&
                            (outcomeBalances[m.id].yes > 0 || outcomeBalances[m.id].no > 0) && (
                              <span className="ml-2 font-medium text-foreground">
                                Holdings: {outcomeBalances[m.id].yes} YES /{" "}
                                {outcomeBalances[m.id].no} NO
                              </span>
                            )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="rounded-sm border px-2 py-0.5 text-[11px] font-medium tabular-nums">
                          YES {Math.round(m.yesProbability * 100)}¢
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant={eventMarketId === m.id ? "default" : "outline"}
                          onClick={() => setEventMarketId(m.id)}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          {eventMarketId === m.id ? "Selected" : "Pair Hedge"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </TabsContent>

              {/* Profile Tab */}
              <TabsContent value="profile" className="mt-0">
                {!profile ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-12 text-center text-xs text-muted-foreground">
                    <User className="h-5 w-5" />
                    <p>Sign in with your Solana wallet (NaCl) to manage your trader profile.</p>
                    {!publicKey ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setWalletModalVisible(true)}
                      >
                        Connect Wallet
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleSignInNacl}
                        disabled={authPending}
                        className="gap-1.5"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        {authPending ? "Verifying..." : "Sign In with Wallet (NaCl)"}
                      </Button>
                    )}
                  </div>
                ) : (
                  <form onSubmit={handleSaveProfile} className="max-w-xl space-y-4 py-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-3 text-xs">
                      <div className="min-w-0">
                        <div className="text-[11px] text-muted-foreground">
                          Authenticated Wallet
                        </div>
                        <div className="truncate font-mono font-medium">
                          {profile.walletAddress}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleLogout}
                        className="h-7 gap-1.5 text-xs"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </Button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="displayName">Display Name</Label>
                        <Input
                          id="displayName"
                          value={displayNameInput}
                          onChange={(e) => setDisplayNameInput(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="defaultLev">Default Leverage (1x–50x)</Label>
                        <Input
                          id="defaultLev"
                          type="number"
                          min={1}
                          max={50}
                          value={defaultLevInput}
                          onChange={(e) => setDefaultLevInput(Number(e.target.value) || 10)}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={isSavingProfile}
                      >
                        {isSavingProfile ? "Saving..." : "Save Changes"}
                      </Button>
                      {profileSavedMsg && (
                        <span className="text-xs text-muted-foreground">{profileSavedMsg}</span>
                      )}
                    </div>
                  </form>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </div>

        {/* Right Sticky Institutional Order Ticket */}
        <aside className="min-w-0 bg-card/40 p-4 pb-14 sm:px-5 lg:pb-6 lg:col-span-4 xl:col-span-3">
          <div className="lg:sticky lg:top-16 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-sm font-semibold tracking-tight">Trade {asset}</h2>
              <span className="text-[11px] font-medium text-muted-foreground">Isolated · Devnet</span>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Directional Segmented Toggle */}
              <div className="grid grid-cols-2 gap-1.5 rounded-md border bg-background p-1">
                <button
                  type="button"
                  onClick={() => setSide("LONG")}
                  className={`flex h-8 items-center justify-center gap-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${side === "LONG"
                      ? "bg-[var(--positive)]/15 text-[var(--positive)] ring-1 ring-[var(--positive)]/40"
                      : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  Long
                </button>
                <button
                  type="button"
                  onClick={() => setSide("SHORT")}
                  className={`flex h-8 items-center justify-center gap-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${side === "SHORT"
                      ? "bg-[var(--negative)]/15 text-[var(--negative)] ring-1 ring-[var(--negative)]/40"
                      : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                  <ArrowDownRight className="h-3.5 w-3.5" />
                  Short
                </button>
              </div>

              {/* Collateral */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="collateral">Collateral (USDC)</Label>
                  <div className="flex gap-1">
                    {[100, 250, 500, 1000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCollateralInput(String(amt))}
                        className="rounded-sm border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        ${amt}
                      </button>
                    ))}
                  </div>
                </div>
                <Input
                  id="collateral"
                  type="number"
                  step="any"
                  value={collateralInput}
                  onChange={(e) => setCollateralInput(e.target.value)}
                  className="bg-background"
                />
                {fieldErrors.collateralUsd && (
                  <p className="text-xs text-destructive">{fieldErrors.collateralUsd}</p>
                )}
              </div>

              {/* Leverage */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Leverage</Label>
                  <span className="text-xs font-semibold tabular-nums">{leverage}x</span>
                </div>
                <Slider
                  value={[leverage]}
                  min={1}
                  max={50}
                  step={1}
                  onValueChange={([v]) => setLeverage(v)}
                />
                <div className="grid grid-cols-5 gap-1">
                  {[2, 5, 10, 20, 50].map((lev) => (
                    <button
                      key={lev}
                      type="button"
                      onClick={() => setLeverage(lev)}
                      className={`rounded-sm border py-1 text-[10px] font-medium transition-colors cursor-pointer ${leverage === lev
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      {lev}x
                    </button>
                  ))}
                </div>
              </div>

              {/* $PREDICT pm-AMM Hedge Leg */}
              <div className="space-y-2.5 border-t pt-3.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--positive)]" />
                    $PREDICT pm-AMM Hedge
                  </span>
                  <button
                    type="button"
                    onClick={handleAutoOptimize}
                    className="text-[11px] font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground cursor-pointer"
                  >
                    Optimal (${summary.recommendedHedgeStakeUsd})
                  </button>
                </div>

                <Select value={selectedMarket.id} onValueChange={setEventMarketId}>
                  <SelectTrigger className="bg-background text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {eventMarkets.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.title} ({Math.round(m.yesProbability * 100)}¢)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="grid grid-cols-2 gap-2">
                  <Tabs
                    value={hedgeOutcome}
                    onValueChange={(v) => setHedgeOutcome(v as "YES" | "NO")}
                  >
                    <TabsList className="grid h-9 w-full grid-cols-2">
                      <TabsTrigger value="YES" className="text-[11px]">
                        YES {Math.round(selectedMarket.yesProbability * 100)}¢
                      </TabsTrigger>
                      <TabsTrigger value="NO" className="text-[11px]">
                        NO {Math.round((1 - selectedMarket.yesProbability) * 100)}¢
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <Input
                    type="number"
                    step="any"
                    value={hedgeStakeInput}
                    onChange={(e) => setHedgeStakeInput(e.target.value)}
                    placeholder="Stake $"
                    className="bg-background"
                  />
                </div>
                {fieldErrors.hedgeStakeUsd && (
                  <p className="text-xs text-destructive">{fieldErrors.hedgeStakeUsd}</p>
                )}
              </div>

              {/* Clean Borderless Order Summary */}
              <div className="space-y-1.5 border-t pt-3 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Position Size</span>
                  <span className="font-medium">
                    ${summary.notionalUsd.toLocaleString("en-US")}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Est. Liquidation</span>
                  <span className="font-medium">
                    ${summary.liquidationPrice.toLocaleString("en-US")}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Est. pm-AMM Shares</span>
                  <span className="font-medium">
                    {summary.hedgeSharesOut.toLocaleString("en-US")} ({summary.hedgePriceImpactPct}
                    %)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Max Hedge Payout</span>
                  <span className="font-medium">
                    ${summary.hedgeMaxPayoutUsd.toLocaleString("en-US")}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Downside Protected</span>
                  <span className="font-semibold text-[var(--positive)]">
                    {summary.downsideProtectionPct}%
                  </span>
                </div>
                {publicKey && (
                  <div className="flex justify-between pt-1 text-[11px] text-muted-foreground">
                    <span>Network Fee</span>
                    <span>~0.000005 SOL</span>
                  </div>
                )}
              </div>

              {/* Primary CTA */}
              {!publicKey ? (
                <Button
                  type="button"
                  className="h-9 sm:h-10 w-full rounded-md text-xs sm:text-sm"
                  onClick={() => setWalletModalVisible(true)}
                >
                  Connect Wallet
                </Button>
              ) : !profile ? (
                <Button
                  type="button"
                  className="h-9 sm:h-10 w-full gap-1.5 rounded-md text-xs sm:text-sm"
                  onClick={handleSignInNacl}
                  disabled={authPending}
                >
                  <KeyRound className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  {authPending ? "Verifying Signature..." : "Sign In with Wallet (NaCl)"}
                </Button>
              ) : (
                <Button
                  type="submit"
                  className="h-9 sm:h-10 w-full rounded-md text-xs sm:text-sm"
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? "Confirming on Devnet..."
                    : `Place ${side} + Hedge on Devnet`}
                </Button>
              )}

              <AnimatePresence mode="wait">
                {(txError || result.serverError) && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{txError ?? result.serverError}</span>
                  </motion.div>
                )}
                {result.data && !result.serverError && !txError && (
                  <motion.div
                    key={result.data.orderId}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--positive)]" />
                    <span>
                      <strong>{result.data.orderId}</strong> confirmed (
                      {result.data.summary.downsideProtectionPct}% protected)
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
            </form>
          </div>
        </aside>
      </div>
    </section>
  );
}
