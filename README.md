# Cliprr API

Backend for Cliprr — prediction markets for culture.

## Stack

- Node.js 18+ / Express
- SQLite (via `better-sqlite3`) — single-file, zero-config, perfect for MVP
- JWT sessions
- Solana sign-in via `tweetnacl` (no password, sign a nonce with your wallet)
- CPMM pricing (Polymarket-style complete-sets + xy=k swap)

## Architecture

```
┌─────────────────────────────────────────────┐
│  Frontend (Vite + React, cliprr)            │
│   - Demo mode: auto-creates demo user       │
│   - Real mode: SIWS (sign message w/wallet) │
└───────────────────┬─────────────────────────┘
                    │  JSON over HTTPS
                    ▼
┌─────────────────────────────────────────────┐
│  Express API (this repo)                    │
│   /api/auth     (demo, nonce, verify, me)   │
│   /api/markets  (list, detail, create, resolve, ticker)
│   /api/trades   (quote, execute)            │
│   /api/me       (portfolio, trades, faucet) │
│   /api/leaderboard                          │
└───────────────────┬─────────────────────────┘
                    │
                    ▼
              SQLite (data.db)
```

## Running locally

```bash
cp .env.example .env   # edit JWT_SECRET for real deployments
npm install
npm run seed           # populates 9 sample markets
npm run dev
```

API at http://localhost:8787. Sanity-check:

```
curl http://localhost:8787/api/health
curl http://localhost:8787/api/markets
```

## Demo mode

There are two user types:

1. **Demo users** — created by `POST /api/auth/demo`. No wallet needed. Starts with 10,000 demo USDC. Can request a faucet top-up every 6h. Fully functional: can trade, see portfolio, appear on leaderboard (marked `isDemo: true`).
2. **Real users** — created via Solana sign-in-with-Solana flow:
   - `POST /api/auth/nonce { wallet }` returns a message to sign
   - User signs the message with their wallet (Phantom/Solflare `signMessage`)
   - `POST /api/auth/verify { wallet, signature, message }` returns a JWT

The frontend stores the JWT and the demo user ID in `localStorage`. If the user comes back, we try to resume the demo session first; if they connect a wallet we transition to a real account.

## CPMM pricing

Binary outcome markets (YES/NO) with Polymarket-style AMM. See `lib/amm.js`. Key idea:

- 1 USDC mints 1 YES + 1 NO (because one of them will redeem for $1 at resolution)
- To buy just YES: mint the complete set, deposit the unwanted NO into an `xy=k` pool, receive extra YES in return
- Price always in [0, 1]. Losers' money flows to winners at resolution. No house take.

v1 is buy-only — positions are held until resolution. Selling pre-resolution has subtle math and we'll add it alongside real liquidity.

## API quick reference

```
POST /api/auth/demo                            { existingUserId? }
POST /api/auth/nonce                           { wallet }
POST /api/auth/verify                          { wallet, signature, message }
GET  /api/auth/me                              (bearer)

GET  /api/markets?category=Music&status=open
GET  /api/markets/:id_or_slug
GET  /api/markets/ticker/signals
POST /api/markets                              { question, category, emoji, closesAt, description? }
POST /api/markets/:id/resolve                  { outcome: 'YES'|'NO'|'INVALID' }

POST /api/trades/quote                         { marketId, side, amount }
POST /api/trades                               { marketId, side, amount }

GET  /api/me/portfolio                         (bearer)
GET  /api/me/trades                            (bearer)
POST /api/me/faucet                            (bearer, demo only)

GET  /api/leaderboard?limit=25
GET  /api/health
```

## Deploying

See `DEPLOY.md`.

## Going to production (path to on-chain)

This API is designed so you can swap the demo ledger for a real Solana program later without rewriting the frontend:

- **Demo balances** (`users.balance`) → replace with `getTokenAccountBalance` for the user's USDC ATA
- **Trade execution** → replace `db.txn(...)` with a call to your on-chain program's `buy_yes` / `buy_no` instructions
- **Market reserves** → source of truth becomes the on-chain market account, and this DB becomes an indexer cache
- **Resolution** → restrict `/resolve` to a trusted oracle pubkey (or Pyth/Switchboard feed)

The route shapes stay identical, which keeps the frontend stable.
