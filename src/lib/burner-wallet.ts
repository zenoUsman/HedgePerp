"use client";

import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import nacl from "tweetnacl";

const STORAGE_KEY = "hedgeperp_devnet_burner_sk_v1";

export function getOrCreateBurnerKeypair(): Keypair {
  if (typeof window === "undefined") {
    return Keypair.generate();
  }
  const existing = window.localStorage.getItem(STORAGE_KEY);
  if (existing) {
    try {
      return Keypair.fromSecretKey(bs58.decode(existing));
    } catch {
      // Regenerate if corrupted
    }
  }
  const kp = Keypair.generate();
  window.localStorage.setItem(STORAGE_KEY, bs58.encode(kp.secretKey));
  return kp;
}

export function loadExistingBurnerKeypair(): Keypair | null {
  if (typeof window === "undefined") return null;
  const existing = window.localStorage.getItem(STORAGE_KEY);
  if (!existing) return null;
  try {
    return Keypair.fromSecretKey(bs58.decode(existing));
  } catch {
    return null;
  }
}

export function clearBurnerKeypair(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

export function signMessageWithBurner(keypair: Keypair, message: string): string {
  const bytes = new TextEncoder().encode(message);
  const sig = nacl.sign.detached(bytes, keypair.secretKey);
  return bs58.encode(sig);
}
