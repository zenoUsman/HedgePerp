import React from "react";

export function Footer() {
  return (
    <footer className="bg-background">
      <div className="mx-auto max-w-[1400px] px-4 py-10 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-sm bg-foreground text-background text-[10px] font-bold">
                HP
              </span>
              <span className="text-sm font-bold tracking-tight">HedgePerp</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Event-hedged perpetual futures on Solana, combining on-chain perpetual vaults with
              $PREDICT pm-AMM outcome protection.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-semibold text-foreground">Markets</div>
            <ul className="space-y-1.5 text-muted-foreground">
              <li>
                <a href="/SOL-PERP" className="hover:text-foreground transition-colors">
                  SOL-PERP
                </a>
              </li>
              <li>
                <a href="/BTC-PERP" className="hover:text-foreground transition-colors">
                  BTC-PERP
                </a>
              </li>
              <li>
                <a href="/ETH-PERP" className="hover:text-foreground transition-colors">
                  ETH-PERP
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-semibold text-foreground">Infrastructure</div>
            <ul className="space-y-1.5 text-muted-foreground">
              <li>hedgeperp_perps (Devnet)</li>
              <li>$PREDICT pm-AMM</li>
              <li>Jupiter Perps (Mainnet)</li>
            </ul>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-semibold text-foreground">On-Chain Program IDs</div>
            <div className="space-y-1.5 text-[11px] font-mono text-muted-foreground break-all">
              <div>
                <span className="font-sans font-medium text-foreground">Perps: </span>
                8ycCvYdk4o3f9VQYiVgh6hoT5XGtwKMBnzzLeq4ey2Zf
              </div>
              <div>
                <span className="font-sans font-medium text-foreground">pm-AMM: </span>
                GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y
              </div>
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-col justify-between gap-2 border-t pt-5 text-[11px] text-muted-foreground sm:flex-row sm:items-center">
          <span>© 2026 HedgePerp. Solana Perps & Prediction Markets Hackathon.</span>
          <span>Solana Devnet</span>
        </div>
      </div>
    </footer>
  );
}
