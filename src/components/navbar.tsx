"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((mod) => mod.WalletMultiButton),
  {
    ssr: false,
    loading: () => (
      <Button variant="default" size="sm" className="h-8 px-3 text-xs">
        Select Wallet
      </Button>
    ),
  }
);

const NAV_LINKS = [
  { label: "Overview", href: "/" },
  { label: "SOL-PERP", href: "/SOL-PERP" },
  { label: "BTC-PERP", href: "/BTC-PERP" },
  { label: "ETH-PERP", href: "/ETH-PERP" },
  { label: "Architecture", href: "/#features" },
];

export function Navbar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 h-12 border-b bg-background/95 backdrop-blur-xs">
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between px-4 sm:px-6">
        {/* Left: Brand + Dense Navigation */}
        <div className="flex h-full items-center gap-7">
          <a href="/" className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-sm bg-foreground text-background text-[11px] font-bold tracking-tighter">
              HP
            </span>
            <span className="text-sm font-bold tracking-tight text-foreground">HedgePerp</span>
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--positive)]" />
              Devnet
            </span>
          </a>

          <nav aria-label="Primary" className="hidden h-full md:block">
            <ul className="flex h-full items-center gap-1">
              {NAV_LINKS.map((item) => {
                const isActive =
                  item.href === "/"
                    ? pathname === "/"
                    : item.href.startsWith("/") &&
                      !item.href.includes("#") &&
                      pathname?.toUpperCase() === item.href.toUpperCase();
                return (
                  <li key={item.href} className="relative flex h-full items-center">
                    <a
                      href={item.href}
                      className={`px-2.5 py-1 text-xs font-medium transition-colors ${
                        isActive
                          ? "text-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {item.label}
                    </a>
                    {isActive && (
                      <motion.span
                        layoutId="nav-active-underline"
                        className="absolute right-2 left-2 bottom-0 h-[2px] bg-foreground"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        {/* Right: Theme Switcher + Wallet Connect + Mobile Hamburger */}
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <div className="hidden md:block">
            <WalletMultiButton />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            className="h-8 w-8 md:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="overflow-hidden border-b bg-background md:hidden"
          >
            <div className="space-y-3 px-4 py-3">
              <ul className="space-y-0.5">
                {NAV_LINKS.map((item) => {
                  const isActive = pathname?.toUpperCase() === item.href.toUpperCase();
                  return (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        className={`block rounded-sm px-2.5 py-2 text-sm font-medium transition-colors ${
                          isActive
                            ? "bg-muted text-foreground"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        }`}
                      >
                        {item.label}
                      </a>
                    </li>
                  );
                })}
              </ul>
              <div className="border-t pt-3">
                <WalletMultiButton />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
