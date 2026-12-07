"use client";

import React from "react";
import { motion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";

const PAYOFF_ROWS = [
  { scenario: "SOL rallies +20%", perp: "+$1,000", hedge: "-$100", net: "+$900", positive: true },
  { scenario: "SOL rallies +10%", perp: "+$500", hedge: "-$100", net: "+$400", positive: true },
  { scenario: "Flat through catalyst", perp: "$0", hedge: "-$100", net: "-$100", positive: false },
  {
    scenario: "Adverse shock -10% (Hedge triggers)",
    perp: "-$500",
    hedge: "+$400",
    net: "-$100",
    positive: true,
    highlight: true,
  },
];

export function HeroSection() {
  return (
    <section id="overview" className="border-b bg-background">
      <div className="mx-auto max-w-[1400px] px-4 py-14 sm:px-6 lg:py-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          {/* Left: Strong Typographic Hierarchy */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6 lg:col-span-6"
          >
            <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-[56px] lg:leading-[1.06]">
              Perpetual futures, hedged against event shocks.
            </h1>

            <p className="max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-base">
              Pair leveraged SOL, ETH, and BTC perpetuals with on-chain $PREDICT pm-AMM outcome
              pools in one atomic Solana transaction. Keep directional upside while capping binary
              catalyst downside.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button asChild size="lg" className="h-10 gap-1.5 px-6 text-sm font-medium">
                <a href="/SOL-PERP">
                  Launch Terminal
                  <ArrowUpRight className="h-4 w-4" />
                </a>
              </Button>
              <Button asChild variant="outline" size="lg" className="h-10 px-6 text-sm font-medium">
                <a href="/BTC-PERP">Trade BTC-PERP</a>
              </Button>
            </div>

            <div className="grid grid-cols-3 gap-6 border-t pt-6">
              <div>
                <div className="text-lg font-bold tracking-tight tabular-nums sm:text-xl">50x</div>
                <div className="text-xs text-muted-foreground">Max perp leverage</div>
              </div>
              <div>
                <div className="text-lg font-bold tracking-tight tabular-nums sm:text-xl">400ms</div>
                <div className="text-xs text-muted-foreground">Solana finality</div>
              </div>
              <div>
                <div className="text-lg font-bold tracking-tight tabular-nums sm:text-xl">Atomic</div>
                <div className="text-xs text-muted-foreground">Perp + pm-AMM tx</div>
              </div>
            </div>
          </motion.div>

          {/* Right: Concrete Payoff Schematic (Zero Decoration) */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-6"
          >
            <div className="overflow-hidden rounded-md border bg-card">
              <div className="flex items-center justify-between border-b px-4 py-3">
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    Example Position: 10x Long SOL-PERP + $PREDICT Hedge
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    $500 perp margin paired with $100 YES hedge @ 20¢ (500 shares)
                  </div>
                </div>
                <span className="rounded-sm border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Payoff Matrix
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b text-[11px] text-muted-foreground">
                      <th className="px-4 py-2.5 font-medium">Market outcome</th>
                      <th className="px-4 py-2.5 text-right font-medium">Perp leg</th>
                      <th className="px-4 py-2.5 text-right font-medium">pm-AMM leg</th>
                      <th className="px-4 py-2.5 text-right font-medium">Net PnL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {PAYOFF_ROWS.map((row) => (
                      <tr
                        key={row.scenario}
                        className={row.highlight ? "bg-muted/50 font-medium" : ""}
                      >
                        <td className="px-4 py-3 text-foreground">{row.scenario}</td>
                        <td
                          className={`px-4 py-3 text-right ${
                            row.perp.startsWith("+")
                              ? "text-[var(--positive)]"
                              : row.perp.startsWith("-")
                                ? "text-[var(--negative)]"
                                : "text-muted-foreground"
                          }`}
                        >
                          {row.perp}
                        </td>
                        <td
                          className={`px-4 py-3 text-right ${
                            row.hedge.startsWith("+")
                              ? "text-[var(--positive)]"
                              : "text-muted-foreground"
                          }`}
                        >
                          {row.hedge}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-semibold ${
                            row.net.startsWith("+")
                              ? "text-[var(--positive)]"
                              : "text-foreground"
                          }`}
                        >
                          {row.net}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-2.5 text-[11px] text-muted-foreground">
                <span>Downside saved on -10% shock: $400 (80% protected)</span>
                <a href="/SOL-PERP" className="font-medium text-foreground hover:underline">
                  Simulate your position
                </a>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
