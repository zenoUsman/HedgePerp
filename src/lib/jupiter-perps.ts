import { Connection, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { createHash } from "crypto";
import type { PerpAsset, PerpSide } from "./schemas";

export const JUPITER_PERPS_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_JUPITER_PERPS_PROGRAM_ID ||
    "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu"
);

// Mainnet JLP Pool & Custody addresses
export const JLP_POOL_ACCOUNT = new PublicKey("5BUwFW4nRbftYTDMbgxykoFWqWHGHahFSpnAaSjVK2nN");
export const USDC_MINT_MAINNET = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
export const USDC_CUSTODY_MAINNET = new PublicKey("G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa");

const ASSET_CUSTODY_MAINNET: Record<PerpAsset, PublicKey> = {
  "SOL-PERP": new PublicKey("7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz"),
  "ETH-PERP": new PublicKey("AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn"),
  "BTC-PERP": new PublicKey("5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm"),
};

function anchorDiscriminator(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

export async function buildJupiterPerpsMarketRequestIx(params: {
  connection: Connection;
  owner: PublicKey;
  asset: PerpAsset;
  side: PerpSide;
  collateralUsd: number;
  leverage: number;
  entryPrice: number;
}): Promise<TransactionInstruction | null> {
  const { connection, owner, asset, side, collateralUsd, leverage, entryPrice } = params;

  // Verify JLP pool exists on the connected cluster (exists on mainnet-beta, not devnet)
  const poolInfo = await connection.getAccountInfo(JLP_POOL_ACCOUNT);
  if (!poolInfo) {
    return null;
  }

  const custody = ASSET_CUSTODY_MAINNET[asset];
  const collateralCustody = USDC_MINT_MAINNET;
  const fundingAccount = getAssociatedTokenAddressSync(USDC_MINT_MAINNET, owner);

  const [perpetuals] = PublicKey.findProgramAddressSync(
    [Buffer.from("perpetuals")],
    JUPITER_PERPS_PROGRAM_ID
  );

  const sideByte = side === "LONG" ? 1 : 2;
  const [position] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("position"),
      owner.toBuffer(),
      JLP_POOL_ACCOUNT.toBuffer(),
      custody.toBuffer(),
      USDC_CUSTODY_MAINNET.toBuffer(),
      Buffer.from([sideByte]),
    ],
    JUPITER_PERPS_PROGRAM_ID
  );

  const counter = BigInt(Date.now());
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64LE(counter);

  const [positionRequest] = PublicKey.findProgramAddressSync(
    [Buffer.from("position_request"), position.toBuffer(), counterBuf, Buffer.from([1])],
    JUPITER_PERPS_PROGRAM_ID
  );

  const positionRequestAta = getAssociatedTokenAddressSync(USDC_MINT_MAINNET, positionRequest, true);
  const [eventAuthority] = PublicKey.findProgramAddressSync(
    [Buffer.from("__event_authority")],
    JUPITER_PERPS_PROGRAM_ID
  );

  // Encode CreateIncreasePositionMarketRequestParams
  const sizeUsdDelta = BigInt(Math.round(collateralUsd * leverage * 1_000_000));
  const collateralTokenDelta = BigInt(Math.round(collateralUsd * 1_000_000));
  const slippagePrice =
    side === "LONG" ? entryPrice * 1.02 : Math.max(0.01, entryPrice * 0.98);
  const priceSlippage = BigInt(Math.round(slippagePrice * 1_000_000));

  const disc = anchorDiscriminator("create_increase_position_market_request");
  const data = Buffer.alloc(8 + 8 + 8 + 1 + 8 + 8 + 1);
  let offset = 0;
  disc.copy(data, offset);
  offset += 8;
  data.writeBigUInt64LE(sizeUsdDelta, offset);
  offset += 8;
  data.writeBigUInt64LE(collateralTokenDelta, offset);
  offset += 8;
  data.writeUInt8(sideByte, offset);
  offset += 1;
  data.writeBigUInt64LE(priceSlippage, offset);
  offset += 8;
  data.writeBigUInt64LE(counter, offset);
  offset += 8;
  data.writeUInt8(0, offset); // jupiterMinimumOut: None

  return new TransactionInstruction({
    programId: JUPITER_PERPS_PROGRAM_ID,
    keys: [
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: fundingAccount, isSigner: false, isWritable: true },
      { pubkey: perpetuals, isSigner: false, isWritable: false },
      { pubkey: JLP_POOL_ACCOUNT, isSigner: false, isWritable: false },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: positionRequest, isSigner: false, isWritable: true },
      { pubkey: positionRequestAta, isSigner: false, isWritable: true },
      { pubkey: custody, isSigner: false, isWritable: false },
      { pubkey: USDC_CUSTODY_MAINNET, isSigner: false, isWritable: false },
      { pubkey: collateralCustody, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: eventAuthority, isSigner: false, isWritable: false },
      { pubkey: JUPITER_PERPS_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}
