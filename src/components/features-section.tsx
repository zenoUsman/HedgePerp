"use client";

import React from "react";
import { ShieldCheck, LineChart, Layers, Lock } from "lucide-react";

const CAPABILITIES = [
  {
    icon: ShieldCheck,
    title: "Automated hedge sizing",
    description:
      "Computes the exact $PREDICT pm-AMM stake needed to offset adverse perpetual drawdowns using your leverage, collateral, and live implied odds.",
    meta: "Gaussian invariant quote",
  },
  {
    icon: Layers,
    title: "Atomic dual-leg settlement",
    description:
      "Bundles the on-chain perpetual position and the $PREDICT pm-AMM outcome swap into a single Solana transaction—zero legging risk between fills.",
    meta: "hedgeperp_perps + pm-AMM",
  },
  {
    icon: LineChart,
    title: "Live market & payoff telemetry",
    description:
      "Stream real-time 15m, 1H, and 4H candles alongside a ±20% unhedged vs. hedged payoff curve before committing margin.",
    meta: "Live candles & PnL",
  },
  {
    icon: Lock,
    title: "NaCl wallet-authenticated ledger",
    description:
      "Ed25519 signature verification via tweetnacl gates every profile read, order creation, and position close in SQLite through typed server actions.",
    meta: "Zod + next-safe-action",
  },
];

export function FeaturesSection() {
  return (
    <section id="features" className="border-b bg-background">
      <div className="mx-auto max-w-[1400px] px-4 py-16 sm:px-6">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Risk infrastructure built for catalyst trading
          </h2>
          <p className="text-sm text-muted-foreground">
            Every component is structured for execution speed and transparent on-chain settlement.
          </p>
        </div>

        {/* Hairline-divided 4-column institutional grid */}
        <div className="mt-10 grid divide-y sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 border rounded-md bg-card overflow-hidden">
          {CAPABILITIES.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className={`flex flex-col justify-between gap-6 p-6 ${
                  idx > 0 ? "lg:border-l" : ""
                } ${idx % 2 === 1 ? "sm:border-l lg:border-l" : ""} ${
                  idx >= 2 ? "sm:border-t lg:border-t-0" : ""
                }`}
              >
                <div className="space-y-3">
                  <Icon className="h-4 w-4 text-foreground" />
                  <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
                <div className="border-t pt-3 text-[11px] font-mono text-muted-foreground">
                  {item.meta}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
