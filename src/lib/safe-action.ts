import { createSafeActionClient } from "next-safe-action";
import { getAuthenticatedWallet } from "./auth";

export const actionClient = createSafeActionClient({
  handleServerError(e) {
    if (e instanceof Error) {
      return e.message;
    }
    return "Unable to process action.";
  },
});

export const authActionClient = actionClient.use(async ({ next }) => {
  const walletAddress = await getAuthenticatedWallet();
  if (!walletAddress) {
    throw new Error("Authentication required. Please sign in with your wallet (NaCl) first.");
  }
  return next({ ctx: { walletAddress } });
});
