import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";

export const SESSION_COOKIE_NAME = "hp_session";

function getAuthSecret(): string {
  return process.env.AUTH_SECRET || "hedgeperp-devnet-local-secret-change-me";
}

export function verifySolanaNaclSignature(params: {
  walletAddress: string;
  message: string;
  signatureBase58: string;
}): boolean {
  try {
    const pubkey = new PublicKey(params.walletAddress);
    const messageBytes = new TextEncoder().encode(params.message);
    const signatureBytes = bs58.decode(params.signatureBase58);
    return nacl.sign.detached.verify(messageBytes, signatureBytes, pubkey.toBytes());
  } catch {
    return false;
  }
}

export function createSessionToken(walletAddress: string): string {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 7; // 7 days
  const payload = Buffer.from(JSON.stringify({ walletAddress, exp })).toString("base64url");
  const sig = createHmac("sha256", getAuthSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  try {
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return null;

    const expectedSig = createHmac("sha256", getAuthSecret())
      .update(payload)
      .digest("base64url");

    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as {
      walletAddress?: string;
      exp?: number;
    };

    if (!parsed.walletAddress || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed.walletAddress;
  } catch {
    return null;
  }
}

export async function getAuthenticatedWallet(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}
