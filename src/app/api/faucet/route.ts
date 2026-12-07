import { NextRequest, NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { wallet?: string };
    if (!body.wallet) {
      return NextResponse.json({ error: "Wallet address is required." }, { status: 400 });
    }

    // Validate Solana public key format
    new PublicKey(body.wallet);

    const upstream = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: body.wallet }),
      cache: "no-store",
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return NextResponse.json(
        {
          error:
            (data as { error?: string; message?: string }).error ||
            (data as { message?: string }).message ||
            `Faucet returned ${upstream.status} (1 claim per hour limit).`,
        },
        { status: upstream.status }
      );
    }

    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Faucet request failed." },
      { status: 500 }
    );
  }
}
