import { NextRequest, NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAuthenticatedWallet } from "@/lib/auth";
import { fetchUserOutcomeBalances } from "@/lib/pm-amm";

export async function GET(req: NextRequest) {
  const wallet = await getAuthenticatedWallet();
  if (!wallet) {
    return NextResponse.json({ balances: {} });
  }

  const marketsParam = req.nextUrl.searchParams.get("markets") ?? "";
  const marketAddresses = marketsParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (marketAddresses.length === 0) {
    return NextResponse.json({ balances: {} });
  }

  try {
    const connection = new Connection(
      process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com",
      "confirmed"
    );
    const balances = await fetchUserOutcomeBalances({
      connection,
      owner: new PublicKey(wallet),
      marketAddresses,
    });
    return NextResponse.json({ balances });
  } catch {
    return NextResponse.json({ balances: {} });
  }
}
