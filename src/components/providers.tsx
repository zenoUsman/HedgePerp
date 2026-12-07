"use client";

import React, { useMemo } from "react";
import { ThemeProvider } from "next-themes";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { clusterApiUrl } from "@solana/web3.js";
import "@solana/wallet-adapter-react-ui/styles.css";
import { ToastProvider } from "@/components/ui/toast";

export function Providers({ children }: { children: React.ReactNode }) {
  const endpoint = useMemo(() => {
    const cluster = process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet";
    const configured = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim();
    if (
      configured &&
      (cluster === "mainnet-beta" || !configured.toLowerCase().includes("mainnet"))
    ) {
      return configured;
    }
    return clusterApiUrl("devnet");
  }, []);

  // Empty array uses Wallet Standard to auto-detect Phantom, Solflare, Backpack, etc.
  const wallets = useMemo(() => [], []);

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      disableTransitionOnChange
    >
      <ConnectionProvider endpoint={endpoint}>
        <WalletProvider wallets={wallets} autoConnect>
          <WalletModalProvider>
            <ToastProvider>{children}</ToastProvider>
          </WalletModalProvider>
        </WalletProvider>
      </ConnectionProvider>
    </ThemeProvider>
  );
}
