import { notFound } from "next/navigation";
import { fetchPythPrices, PERP_MARKETS } from "@/lib/markets";
import type { PerpAsset } from "@/lib/schemas";
import { Navbar } from "@/components/navbar";
import { HedgeTerminal } from "@/components/hedge-terminal";

export const dynamic = "force-dynamic";

export default async function MarketTerminalPage({
  params,
}: {
  params: Promise<{ market: string }>;
}) {
  const { market } = await params;
  const normalized = market.toUpperCase() as PerpAsset;

  if (!PERP_MARKETS[normalized]) {
    notFound();
  }

  const initialPrices = await fetchPythPrices();

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <Navbar />
      <main className="flex-1">
        <HedgeTerminal initialPrices={initialPrices} initialAsset={normalized} />
      </main>
    </div>
  );
}
