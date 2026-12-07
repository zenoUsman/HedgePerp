import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { createHash } from "crypto";
import type { PerpAsset, PerpSide } from "./schemas";

function anchorDiscriminator(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

export function getHedgePerpProgramId(): PublicKey | null {
  const raw = process.env.NEXT_PUBLIC_HEDGEPERP_PROGRAM_ID?.trim();
  if (!raw) return null;
  try {
    return new PublicKey(raw);
  } catch {
    return null;
  }
}

export function deriveVaultPda(programId: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync([Buffer.from("vault")], programId);
  return pda;
}

export function derivePositionPda(
  programId: PublicKey,
  owner: PublicKey,
  positionId: bigint
): PublicKey {
  const idBuf = Buffer.alloc(8);
  idBuf.writeBigUInt64LE(positionId);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("position"), owner.toBuffer(), idBuf],
    programId
  );
  return pda;
}

function assetToCode(asset: PerpAsset): number {
  if (asset === "ETH-PERP") return 1;
  if (asset === "BTC-PERP") return 2;
  return 0; // SOL-PERP
}

export function buildOpenPerpPositionIx(params: {
  programId: PublicKey;
  owner: PublicKey;
  positionId: bigint;
  asset: PerpAsset;
  side: PerpSide;
  leverage: number;
  collateralLamports: bigint;
  entryPriceUsd: number;
}): TransactionInstruction {
  const {
    programId,
    owner,
    positionId,
    asset,
    side,
    leverage,
    collateralLamports,
    entryPriceUsd,
  } = params;

  const vault = deriveVaultPda(programId);
  const position = derivePositionPda(programId, owner, positionId);

  const disc = anchorDiscriminator("open_position");
  // 8 (disc) + 8 (position_id) + 1 (asset_code) + 1 (side) + 1 (leverage) + 8 (collateral_lamports) + 8 (entry_price_e6)
  const data = Buffer.alloc(35);
  let offset = 0;
  disc.copy(data, offset);
  offset += 8;
  data.writeBigUInt64LE(positionId, offset);
  offset += 8;
  data.writeUInt8(assetToCode(asset), offset);
  offset += 1;
  data.writeUInt8(side === "LONG" ? 0 : 1, offset);
  offset += 1;
  data.writeUInt8(Math.min(50, Math.max(1, Math.round(leverage))), offset);
  offset += 1;
  data.writeBigUInt64LE(collateralLamports, offset);
  offset += 8;
  data.writeBigUInt64LE(BigInt(Math.max(1, Math.round(entryPriceUsd * 1_000_000))), offset);

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function buildClosePerpPositionIx(params: {
  programId: PublicKey;
  owner: PublicKey;
  positionId: bigint;
  exitPriceUsd: number;
}): TransactionInstruction {
  const { programId, owner, positionId, exitPriceUsd } = params;
  const vault = deriveVaultPda(programId);
  const position = derivePositionPda(programId, owner, positionId);

  const disc = anchorDiscriminator("close_position");
  const data = Buffer.alloc(16);
  disc.copy(data, 0);
  data.writeBigUInt64LE(BigInt(Math.max(1, Math.round(exitPriceUsd * 1_000_000))), 8);

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}
