"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { actionClient, authActionClient } from "@/lib/safe-action";
import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  getAuthenticatedWallet,
  verifySolanaNaclSignature,
} from "@/lib/auth";
import {
  getUserOrders,
  getUserProfile,
  updateUserProfile,
  upsertUser,
} from "@/lib/sqlite-db";

const authSchema = z.object({
  walletAddress: z.string().min(32),
  message: z.string().min(10),
  signatureBase58: z.string().min(32),
});

export const authenticateWalletAction = actionClient
  .inputSchema(authSchema)
  .action(async ({ parsedInput }) => {
    const valid = verifySolanaNaclSignature({
      walletAddress: parsedInput.walletAddress,
      message: parsedInput.message,
      signatureBase58: parsedInput.signatureBase58,
    });

    if (!valid) {
      throw new Error("Invalid NaCl wallet signature.");
    }

    const profile = upsertUser(parsedInput.walletAddress);
    const orders = getUserOrders(parsedInput.walletAddress);
    const token = createSessionToken(parsedInput.walletAddress);

    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return { profile, orders };
  });

export const getSessionDataAction = actionClient.action(async () => {
  const walletAddress = await getAuthenticatedWallet();
  if (!walletAddress) {
    return { authenticated: false as const, profile: null, orders: [] };
  }
  const profile = getUserProfile(walletAddress) ?? upsertUser(walletAddress);
  const orders = getUserOrders(walletAddress);
  return { authenticated: true as const, profile, orders };
});

const updateProfileSchema = z.object({
  displayName: z.string().min(2, "Name too short").max(32, "Max 32 chars"),
  defaultLeverage: z.number().min(1).max(50),
});

export const updateProfileAction = authActionClient
  .inputSchema(updateProfileSchema)
  .action(async ({ parsedInput, ctx }) => {
    const profile = updateUserProfile(
      ctx.walletAddress,
      parsedInput.displayName.trim(),
      parsedInput.defaultLeverage
    );
    if (!profile) throw new Error("Profile not found.");
    return { profile };
  });

export const logoutAction = actionClient.action(async () => {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  return { ok: true };
});
