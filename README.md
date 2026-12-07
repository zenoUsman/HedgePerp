# HedgePerp — Event-Hedged Perpetuals on Solana

> Built for the **Solana Perps & Prediction Markets Hackathon** (and targeting the **`$PREDICT` pm-AMM Spark Bounty**).

**HedgePerp** is an institutional-grade Web3 trading terminal that pairs leveraged perpetual futures (`SOL-PERP`, `ETH-PERP`, `BTC-PERP`) with on-chain **`$PREDICT` pm-AMM** binary prediction market hedges in a **single atomic Solana transaction**.

---

## What It Does

Leveraged perpetual traders regularly get liquidated by binary macro or crypto catalysts (CPI prints, FOMC decisions, protocol events). HedgePerp lets a trader open a leveraged perpetual position and simultaneously buy a correlated `YES` or `NO` outcome hedge on **`$PREDICT` pm-AMM** so directional upside stays open while event-driven downside is capped.

### Example Payoff (10x Long SOL-PERP + `$PREDICT` Hedge)
* **Perp Leg:** `$500` margin @ `10x` Long (`$5,000` notional)
* **Hedge Leg:** `$100` buying `YES` @ `20¢` (`500` shares paying `$500` if the adverse event triggers)

| Scenario | Perp Leg | `$PREDICT` Hedge | Net PnL |
| :--- | ---: | ---: | ---: |
| SOL rallies `+20%` | `+$1,000` | `-$100` | **`+$900`** |
| SOL rallies `+10%` | `+$500` | `-$100` | **`+$400`** |
| Flat through catalyst | `$0` | `-$100` | `-$100` |
| **Adverse shock `-10%` (Hedge triggers)** | `-$500` | **`+$400`** | **`-$100` *(saved $400)*** |

---

## Key Features

* **Atomic Dual-Leg Execution:** Bundles the on-chain perpetual `open_position` instruction and the `$PREDICT` pm-AMM `swap` instruction (`usdcToYes` / `usdcToNo`) into one Solana transaction, and settles both legs on **Close** (`close_position` + `yesToUsdc` / `noToUsdc` + `wSOL` unwrap).
* **Automated Hedge Sizing & Payoff Curve:** Uses **`@pm-amm/sdk/math`** (`estimateSwapOutput`, `phiInv`) to calculate optimal hedge stakes, expected outcome shares, swap price impact, and a live `±20%` Unhedged vs. Event-Hedged payoff chart.
* **Custom On-Chain `$PREDICT` Hedge Markets:** Traders can deploy permissionless `$PREDICT` pm-AMM prediction pools directly from the terminal (seeded with `50 mUSDC` or `0.05 wSOL`) and earn the **1% creator swap fee**.
* **Live Market Data & Multi-Timeframe Charts:** Dedicated routes (`/SOL-PERP`, `/BTC-PERP`, `/ETH-PERP`) with live spot prices, `15m / 1H / 4H` OHLC candles, 24h High/Low, and fast server-side caching.
* **NaCl Wallet Authentication & SQLite Ledger:** Uses `tweetnacl` Ed25519 signature verification (`signMessage`) + signed `HttpOnly` session cookies (`hp_session`) gating every profile and order read/write in SQLite (`node:sqlite`) via Zod-validated `next-safe-action` handlers.
* **Production Fintech UI:** Sophisticated dark & light themes (`next-themes`), Roboto typography with tabular numerals, `shadcn/ui`, `motion`, responsive mobile navigation, and toast notifications.

---

## On-Chain Programs & Addresses

### Solana Devnet (Active Hackathon Deployment)

| Component | Address / Program ID | Role |
| :--- | :--- | :--- |
| **`hedgeperp_perps` (Custom Anchor Program)** | `8ycCvYdk4o3f9VQYiVgh6hoT5XGtwKMBnzzLeq4ey2Zf` | On-chain perpetuals vault (`fund_vault`, `open_position`, `close_position`) settling leveraged SOL PnL directly on Devnet |
| **`hedgeperp_perps` Vault PDA** | `Akg8Lz1nJJ11zMrRsVCycM41EbtmrFR78D6Jv2Zna2re` | Program-owned liquidity & margin vault (`seeds = [b"vault"]`) |
| **`$PREDICT` pm-AMM Program** | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` | Paradigm Gaussian prediction market AMM (`@pm-amm/sdk`) |
| **`$PREDICT` Devnet `mUSDC` Mint** | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` | 6-decimal Devnet collateral token |
| **Wrapped SOL (`wSOL`) Mint** | `So11111111111111111111111111111111111111112` | Permissionless Devnet pool & swap collateral fallback |

### Solana Mainnet-beta (Production Routing)

| Component | Address / Program ID | Role |
| :--- | :--- | :--- |
| **Jupiter Perpetuals Program** | `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu` | Live perpetuals execution via `create_increase_position_market_request` |
| **Jupiter JLP Pool** | `5BUwFW4nRbftYTDMbgxykoFWqWHGHahFSpnAaSjVK2nN` | Mainnet liquidity pool (auto-detected by `src/lib/jupiter-perps.ts`) |
| **`$PREDICT` pm-AMM Program** | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` | Same program ID on Mainnet-beta |
| **Circle USDC Mint** | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | 6-decimal Mainnet USDC collateral |

> **Why a custom Anchor program on Devnet?** Jupiter Perps' JLP pool (`5BUwFW4n...K2nN`) and keepers only operate on Mainnet-beta. Deploying `hedgeperp_perps` (`8ycCvYdk...ey2Zf`) on Devnet enables **100% real on-chain perpetual open/close settlement** alongside live **`$PREDICT` pm-AMM** swaps on Devnet, while automatically routing to Jupiter Perps on Mainnet-beta.

---

## Tech Stack

* **Frontend:** Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, `shadcn/ui`, `next-themes`, `motion`, Recharts, Lucide Icons
* **Validation & Actions:** `zod` v4, `next-safe-action` v8
* **Auth & Storage:** `tweetnacl` + `bs58` (Ed25519 NaCl wallet auth), built-in `node:sqlite` (`data/hedgeperp.sqlite`)
* **Solana & Protocols:** `@solana/web3.js`, `@solana/spl-token`, `@solana/wallet-adapter-react`, `@pm-amm/sdk`, `@anchor-lang/core`, Anchor (Rust)

---

## Installation & Local Setup

### Prerequisites
* **Node.js `v22.5+`** (tested on `v26.13.0` — required for built-in `node:sqlite`)
* A Solana browser wallet (**Phantom** or **Solflare**) switched to **Solana Devnet**

### 1. Clone & Install Dependencies
```bash
git clone <your-repo-url>
cd hedge
npm install
```
*(The repository includes `.npmrc` with `legacy-peer-deps=true` for React 19 + Solana Wallet Adapter compatibility.)*

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```

Generate a random `AUTH_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Fill in `.env.local`:
```env
NEXT_PUBLIC_SOLANA_CLUSTER=devnet
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
HELIUS_API_KEY=your_helius_devnet_rpc_or_key

NEXT_PUBLIC_JUPITER_PERPS_PROGRAM_ID=PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu
NEXT_PUBLIC_HEDGEPERP_PROGRAM_ID=8ycCvYdk4o3f9VQYiVgh6hoT5XGtwKMBnzzLeq4ey2Zf
NEXT_PUBLIC_PREDICT_PM_AMM_PROGRAM_ID=GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y
NEXT_PUBLIC_PREDICT_USDC_MINT=3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ

NEXT_PUBLIC_PYTH_HERMES_URL=https://hermes.pyth.network
AUTH_SECRET=<your_generated_64_char_hex_secret>
```

### 3. Run the App
```bash
npm run dev
```
Open **http://localhost:3000** (landing page) or **http://localhost:3000/SOL-PERP** (trading terminal).

---

## How to Test on Solana Devnet

1. Switch Phantom or Solflare to **Solana Devnet** and ensure you have Devnet SOL (via https://faucet.solana.com/ or the `+1 SOL` button in the terminal bar).
2. Click **Connect Wallet** → **Sign In with Wallet (NaCl)** to authenticate your SQLite trader profile.
3. Click **Claim mUSDC** (uses `$PREDICT`'s Devnet faucet) or open the **Markets** tab and deploy a custom `[wSOL]` hedge market (`0.05 SOL`).
4. Select `SOL-PERP`, `ETH-PERP`, or `BTC-PERP`, choose **Long** or **Short**, set collateral & leverage, pair a `$PREDICT` hedge market, and click **Place LONG/SHORT + Hedge on Devnet**.
5. Inspect the confirmed **Open** transaction on Solscan Devnet, watch live Unrealized PnL update, then click **Close** to settle both legs on-chain.

---

## Building & Deploying the Anchor Program (Optional)

The Anchor Rust program source lives at [`anchor/programs/hedgeperp_perps/src/lib.rs`](./anchor/programs/hedgeperp_perps/src/lib.rs). Because Solana Devnet enforces **SIMD-0500 (sBPFv3)**, build with `platform-tools v1.57+` and `--arch v3` using Agave CLI `v4.3.0+`:

```bash
cd anchor
cargo build-sbf --manifest-path programs/hedgeperp_perps/Cargo.toml --sbf-out-dir target/deploy --tools-version v1.57 --arch v3
solana program deploy target/deploy/hedgeperp_perps.so --url devnet
```

Then seed the derived `vault` PDA (`seeds = [b"vault"]`) with Devnet SOL so winning trades can be paid out on-chain.
