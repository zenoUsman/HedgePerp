"use client";

import React from "react";

const NOTES = [
  {
    quote:
      "Running 10x SOL longs into FOMC used to mean babysitting stop-losses all night. Pairing the position with a $PREDICT hedge gave us a quantifiable floor.",
    author: "Tariq Mansoor",
    role: "Perps Desk Lead, Meridian Quant",
  },
  {
    quote:
      "The unhedged vs. hedged payoff curve makes tail-risk immediately obvious. One glance tells you whether the hedge cost justifies the liquidation protection.",
    author: "Elena Vance",
    role: "DeFi Risk Researcher",
  },
  {
    quote:
      "Finally a Solana derivatives workspace with real information density—clean dark theme, tabular numbers, and direct on-chain settlement.",
    author: "Kenji Takahashi",
    role: "Systematic Trader",
  },
];

export function TestimonialsSection() {
  return (
    <section id="testimonials" className="border-b bg-background">
      <div className="mx-auto max-w-[1400px] px-4 py-16 sm:px-6">
        <div className="max-w-xl space-y-2">
          <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            From active derivatives desks
          </h2>
          <p className="text-sm text-muted-foreground">
            How directional and systematic traders use event-hedged perpetuals.
          </p>
        </div>

        <div className="mt-10 grid divide-y md:grid-cols-3 md:divide-y-0 md:divide-x border rounded-md bg-card">
          {NOTES.map((item) => (
            <div key={item.author} className="flex flex-col justify-between gap-6 p-6">
              <p className="text-xs leading-relaxed text-foreground sm:text-sm">
                &ldquo;{item.quote}&rdquo;
              </p>
              <div className="border-t pt-3">
                <div className="text-xs font-semibold text-foreground">{item.author}</div>
                <div className="text-[11px] text-muted-foreground">{item.role}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
