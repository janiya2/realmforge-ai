# RealmForge AI

**An independent Remix-Style Web3 IDE, No-Code GRC20 Token Studio, Live Chain Explorer, Security Auditor & On-Chain Audit Registry built for the Gno.land ecosystem (`gnoland-1` Mainnet & `onyx-1` Testnet, GnoVM `v0.9`).**

> **Notice:** *RealmForge AI is an independent open-source community developer tool built for the Gnome Tavern Hackathon. It is not affiliated with, endorsed by, or an official product of Gno.land.*

[![Live App](https://img.shields.io/badge/Live%20IDE-Vercel%20Dual--Network-00d4ff?logo=vercel)](https://realmforge-ai-two.vercel.app)
[![Mainnet Live](https://img.shields.io/badge/Mainnet-gnoland--1%20LIVE-10b981)](https://gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge)
[![Demo Video](https://img.shields.io/badge/Demo%20Video-YouTube%203:58-red?logo=youtube)](https://youtu.be/Su8IjuQh_8g)
[![CI (GnoVM + Web Security)](https://github.com/janiya2/realmforge-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/janiya2/realmforge-ai/actions/workflows/ci.yml)
[![Next.js](https://img.shields.io/badge/Next.js-15.5.29-black?logo=next.js)](https://nextjs.org/)
[![Target Network](https://img.shields.io/badge/Networks-gnoland--1%20%7C%20onyx--1-00d4ff)](https://gno.land/)
[![Auth](https://img.shields.io/badge/Auth-Pure%20Adena%20Web3-10b981)](https://adena.app/)
[![Database](https://img.shields.io/badge/Storage-Upstash%20Redis%20Atomic%20%2B%20On--Chain-6366f1)](#architecture)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

RealmForge AI merges the familiar multi-pane developer ergonomics of **Remix IDE** and **VS Code** with Gno.land's deterministic Go-based smart contracts (`gno = "0.9"`), **Pure Adena Web3 Authentication**, **No-Code GRC20 launching**, live ABCI chain state inspection (`vm/qrender`, `vm/qfuncs`, `vm/qfile`, `vm/qeval`), and **Gemini 2.5 Flash RealmAI Auditing** — **with zero centralized SQL/user-account database or custodial logins** (wallet identity and registry/tokens stay non-custodial on-chain, IDE workspaces persist client-side, and Upstash Redis serves strictly as the atomic rate-limit, quota ledger, and payment anti-replay security layer).

---

## Table of Contents

- [Why RealmForge AI?](#why-realmforge-ai)
- [Architecture](#architecture)
- [Core Features](#core-features)
- [Credit & Plan Economics (Testnet Native)](#credit--plan-economics-testnet-native)
- [Project Structure](#project-structure)
- [Local Setup & Verification](#local-setup--verification)
- [Live On-Chain Deployments (`gnoland-1` Mainnet & `onyx-1` Testnet)](#live-on-chain-deployments-gnoland-1-mainnet--onyx-1-testnet)
- [License](#license)

---

## Why RealmForge AI?

Building smart contracts on Gno.land often requires juggling CLI flags, manual `gnomod.toml` manifests, breaking v0.9 package/stdlib migrations (`chain/runtime` & `chain/banker` instead of legacy `std`), and writing ad-hoc token boilerplate. **RealmForge AI brings the complete smart-contract lifecycle into one browser studio:**

1. **Zero Web2 Lock-In**: Pure **Adena Wallet** identity + Guest Sandbox Mode + client-side Per-Wallet Vault storage (`Export` / `Import` portable JSON) + on-chain realm state.
2. **Real Gno v0.9 Guardrails**: Pre-validates package paths, namespace locks (`gno.land/r/<wallet_address>/...`), determinism rules (goroutines, `math/rand`, `float32/64`), and GRC20 duplicate symbols before Adena even opens.
3. **End-to-End Token & Realm Workflow**: Write, audit, generate `_test.gno` suites, launch tokens via `grc20factory` or deploy standalone realms, stamp SHA-256 audit certificates on-chain, and execute live ABI functions from one UI.

---

## Architecture

```mermaid
flowchart LR
    User["Developer Browser (Adena Wallet + Guest Vault)"] --> UI["RealmForge IDE (Next.js 15 + Monaco + Dual-Network TopBar)"]
    UI -->|Sign Tx /bank.MsgSend, vm.m_addpkg, vm.m_call| Adena["Adena Wallet Extension (gnoland-1 / onyx-1)"]
    UI -->|SSRF-Allowlisted ABCI / RPC Read Proxy| GnoProxy["/api/gno (Server Proxy)"]
    UI -->|Gno v0.9 Codegen, Audit & Testgen| AIProxy["/api/ai (Gemini 2.5 Flash)"]
    Adena -->|Settles Passes, Tokens & Realm Deploys| Chain["Gno.land Mainnet (gnoland-1) & Onyx-1 Testnet"]
    Adena -->|Onyx-1 Testnet Pass Boost| Treasury["Owner Treasury Wallet"]
    GnoProxy -->|status, balance, qfile, qfuncs, qrender, qeval| Chain
    Chain --> CoreRealm["realms/realmforge/realmforge.gno"]
    Chain --> Factory["gno.land/r/demo/defi/grc20factory"]
```

---

## Core Features

### 1. Resizable Remix-Style Developer IDE (`web/src/components/`)
- **VS Code-Grade Draggable Layout**: Resize Left Sidebar width (`240px–540px`), Right RealmAI Assistant width (`260px–640px`), and Bottom Terminal height (`105px–500px`) seamlessly with Monaco `automaticLayout` sync, live dimension pills, double-click reset, and `localStorage` persistence (`realmforge_layout_v1`).
- **Nested File Explorer & Multi-Tab Monaco Editor**: Create custom `.gno` / `.toml` / `.md` files and nested folders, edit with Go syntax highlighting, and trigger 1-click quick actions (`Edit Contract`, `Explain Contract`, `Security Audit`, `Generate _test.gno`, `Token Wizard`, `Deploy to Onyx-1`).
- **Dual-Network (`gnoland-1` Mainnet <-> `onyx-1` Testnet) Switcher**: Toggle live between Gno.land Mainnet and Onyx-1 Testnet from the TopBar pill (auto-syncing Adena network, live block telemetry, Gnoweb/GnoScan links, and per-network Vault/Registry targets; Testnet Pass Boost payments are safety-blocked on Mainnet).
- **Web3 Branded Preloader & Bottom Status Bar**: Custom RealmForge branding (`realmforge-logo.png` / favicon) with live chain block telemetry and terminal logs (`Terminal & Tx Logs`, `Live Chain State vm/qrender`, and `Deployment Intel & Audit Timeline`).

### 2. No-Code GRC20 Token Studio & Live Testnet Faucet
- **1-Click Factory Launch (`grc20factory.New`)**: Configure Token Name, Symbol, Decimals, Initial Supply, and Faucet Drip with automatic pre-flight duplicate symbol validation against live on-chain tokens (`$GBLD`, `$GSAI`, `$INNOX`, `$INNOXNEW`, etc.).
- **Generate `.gno` & Deploy Standalone Realm**: Automatically scaffolds a complete standalone `gno = "0.9"` GRC20 token package (`grc20` + `grc20reg`) into your workspace and deploys it under your connected wallet namespace via `/vm.m_addpkg`.
- **Interactive Faucet Panel**: Discover live tokens and claim testnet tokens via Adena with 1 click (with per-wallet `3600s` cooldown, overflow-safe `MaxSafeFaucetDrip` validation, and owner-controlled lifetime emission cap inside `realmforge.gno`, where `faucetCap == 0` denotes unlimited testnet faucet minting configured by the token admin prior to first claim).

### 3. Security Analyzer, AI Auditor & Immutable On-Chain Registry
- **Free Function-Scoped Static Determinism Scanner (`web/src/lib/gno-analyzer.ts`)**: Parses Gno functions with comment/string-aware brace matching (so one protected function never hides an unprotected sibling) and checks `GNO-STRUCT`, legacy `std` imports (`GNO-V09-COMPAT`), `GNO-IMPORT-COINS`, `GNO-BANKER-SIG`, goroutines/randomness (`GNO-DETERMINISM`), floating point math (`GNO-FLOAT`), per-function caller guards (`GNO-AUTH-01`), `int64` input bounds (`GNO-INPUT-BOUNDS`), `map[...]` state (`GNO-STATE-MAP`), fee accounting (`GNO-FEE-ACCOUNTING`), and Explorer `Render()` compliance.
- **Gemini 2.5 Flash Deep Security Audit (Separate Section + Provenance)**: Computes FIPS 180-4 SHA-256 digests (`sha256:<64-hex>`) with zero `fnv32` fallback, returns `aiAvailable: false` (never fabricating a fallback score if offline), discloses partial scans (`> 24,000` chars), and signs report digests with a server HMAC provenance signature.
- **Append-Only, Self-Attested On-Chain Stamp**: Stores non-overwriting revisions (`Revision`, `GetAuditHistoryPage`), separate source & report SHA-256 digests, engine provenance, and derives honest badges (`SELF_ATTESTED_PASS` / `REVIEW_RECOMMENDED` / `HIGH_RISK`) strictly on-chain from score inside `PublishAuditAttested(...)`. *(Note: `AI_REPORT_LINKED` stamps immutable provenance references linking on-chain state to off-chain AI digests rather than trustless on-chain HMAC signature verification inside GnoVM.)*

### 4. Multi-Thread RealmAI Assistant (`Chat History` + `+ New`) + Abuse Protection
- **Saved Multi-Conversation Threads**: Every chat auto-saves with prompt-derived titles, context file tags, message counts, timestamps, and live previews inside the **`History (N)`** drawer (with search, resume, delete, and `+ New` thread creation — synced per Wallet Vault and Guest mode).
- **1-Click Code Insertion**: Copy snippets, apply code directly into the open file (`Apply`), or create a brand-new `.gno` file (`New File`).
- **Server Quota Ledger, Global AI Circuit Breaker, Cryptographic Wallet Auth & Protobuf TX Proof (`web/src/lib/server-guard.ts`)**: Protects `/api/ai` with atomic per-IP + wallet rate limits (`15/min`, `90/hr`), platform-wide global daily Gemini & Hackathon Pass caps + emergency circuit breaker (`REALMFORGE_GLOBAL_DAILY_AI_LIMIT`, `REALMFORGE_MAX_CONCURRENT_AI`, `REALMFORGE_AI_CIRCUIT_BREAKER`), single-use secp256k1 nonce auth (`/api/auth/wallet` + `realmforge_wallet_auth` cookie), atomic Redis Lua / `SET NX EX` locks (fail-closed on paid tx claims), and strict TM2/Cosmos Protobuf wire + pubkey-to-Bech32 verification via `/api/credits/verify`.

### 5. Pure Web3 Identity, Persistent Sessions & Per-Wallet Vault
- **Adena-Only Auth + Resilient Session Restore**: Restores your Wallet Vault cleanly across page reloads and Adena extension idle auto-locks (never auto-logging you out unless you click Disconnect), and automatically prompts Adena unlock when signing transactions.
- **Per-Wallet Portfolio & Activity Sync (`Vault`)**: Scans `realmforge*` (and backward-compatible prior Onyx-1 factory/registry realms) via `GetRegistryJSON` + `TokenBalanceOf` and `grc20factory` (`ListTokens` + `BalanceOf`) using exact `BigInt` decimal formatting, tracks deployments/txs with GnoScan links, and supports JSON Vault Export/Import.
- **Dedicated Legal & Terms Portal (`/terms`)**: Clear Web3 Terms of Use, Onyx-1 Testnet Credit Policy, and Zero-Web2-DB Privacy Notice.

---

## Credit & Plan Economics (Testnet Native)

RealmForge uses an interactive on-chain Testnet Pass & Credit meter (`web/src/components/PlanCreditsModal.tsx`) settled transparently via Adena `/bank.MsgSend` to the configured Owner Treasury (plus instant free Hackathon Test Passes for judging):

| Plan Tier | Onyx-1 Boost | Credits Included | Features |
| :--- | :--- | :--- | :--- |
| **Free** | `0 GNOT` (Forever) | `10,000` | Full IDE, Token Studio UI, Static Audits & Explorer |
| **Lite** | `0.05 GNOT` | `+40,000` | Ideal for quick token builds & security checks |
| **Starter** | `0.10 GNOT` | `+100,000` | Daily smart contract workflows & unit test suites |
| **Pro** | `0.25 GNOT` | `+200,000` | Full Studio access with max credit headroom |

- **Per-Action Credit Costs** (deducted only upon verified completion/TX):
  - **AI Chat / Contract Build**: `-250` credits
  - **AI Security Audit**: `-350` credits
  - **`_test.gno` Unit Test Generation**: `-200` credits
  - **Explain Contract**: `-150` credits
  - **Token Studio Launch (Factory / Standalone)**: `-300` credits
  - **Smart Contract Realm Deploy**: `-400` credits
  - **Free Forever**: Static Security Check, Chain Explorer (`vm/qrender` / `qeval`), Faucet Claims & Code Editing (`0` credits).
- Dynamic **Current (`✓`) / Upgrade (`↑`) / Downgrade (`↓`)** plan cards keep unused Vault credits preserved across switches and display a celebratory **Congratulations Unlock Receipt** with GnoScan verification.

---

## Project Structure

```text
realmforge-ai/
├── realms/
│   └── realmforge/
│       ├── gnomod.toml                    # Gno module manifest (gno = "0.9")
│       ├── realmforge.gno                 # GRC20 Token Factory + Faucet + Audit Certificate Registry
│       └── realmforge_test.gno            # Unit tests covering token lifecycle & audit stamping
├── web/
│   ├── .env.example                       # Environment template (Gemini + Onyx-1 RPC + Treasury)
│   ├── package.json                       # Next.js 15.5.29, React 19, Monaco, Lucide, Tailwind v4
│   ├── tsconfig.test.json                 # Standalone compiler config for runtime security tests
│   ├── tests/
│   │   └── security-suite.ts              # Automated verification for SHA-256, analyzer & Protobuf TX
│   ├── public/
│   │   ├── realmforge-logo.png            # Brand identity mark
│   │   └── realmforge-favicon.png         # App favicon asset
│   └── src/
│       ├── app/
│       │   ├── api/ai/route.ts            # Server-only Gemini 2.5 Flash codegen/audit + atomic reserve/refund
│       │   ├── api/auth/wallet/route.ts   # Secp256k1 + Bech32 single-use nonce challenge wallet auth
│       │   ├── api/credits/verify/route.ts # Atomic tx claim lock, Hackathon cap & Protobuf MsgSend verify
│       │   ├── api/gno/route.ts           # Onyx-1 RPC & ABCI query proxy
│       │   ├── terms/page.tsx             # Web3 Terms & Privacy Notice route (/terms)
│       │   ├── layout.tsx                 # Root metadata, fonts & viewport layout
│       │   └── page.tsx                   # Resizable IDE orchestrator, Wallet Vault & tx flows
│       ├── components/
│       │   ├── ActivityRail.tsx           # Left IDE rail navigation
│       │   ├── AiAssistantPanel.tsx       # Multi-thread RealmAI Copilot + History drawer
│       │   ├── BottomTerminal.tsx         # Resizable Tx logs & Markdown Render viewer
│       │   ├── CodeEditorPane.tsx         # Multi-tab Monaco workspace + quick actions
│       │   ├── FileExplorerTree.tsx       # Nested folder & file CRUD tree
│       │   ├── IdePreloader.tsx           # Web3 boot splash screen
│       │   ├── LeftDrawer.tsx             # Files, Token Studio, Explore, Audit, Deploy (🔒), Vault
│       │   ├── MarkdownRenderer.tsx       # Safe Gnoweb Markdown & link normalizer
│       │   ├── PlanCreditsModal.tsx       # Tier cards, Progress meter, Usage ledger & Congrats receipt
│       │   ├── TopBar.tsx                 # Brand, network block status, plan/credit pills & Adena auth
│       │   ├── WalletHistoryPanel.tsx     # On-chain token balances, audits, txs & chat threads
│       │   └── Web3LoginModal.tsx         # Pure Adena Wallet connect + Guest Mode modal
│       └── lib/
│           ├── adena.ts                   # Timeout-safe Adena Signer, Establish & /bank.MsgSend helpers
│           ├── gno-analyzer.ts            # Function-scoped GnoVM v0.9 analyzer & FIPS 180-4 SHA-256
│           ├── gno-rpc.ts                 # ABCI client (status, balance, qfile, qfuncs, qrender, qeval)
│           ├── server-guard.ts            # Durable quota ledger, rate limiter & Protobuf MsgSend decoder
│           ├── templates.ts               # Built-in Gno v0.9 smart contract & GRC20 starter templates
│           └── wallet-vault.ts            # Per-wallet Vault persistence, portfolio sync & credit ledger
├── LICENSE                                # MIT License
└── README.md
```

---

## Local Setup & Verification

### 1. Run Gno Smart Contract Tests
Make sure the Gno CLI is installed (`gno version`), then run inside `realms/realmforge`:

```bash
cd realms/realmforge
gno test -v .
```

Unit tests in `realmforge_test.gno`:
- `TestLaunchTokenFaucetCooldownCapAndTransfer`
- `TestPublishAuditHistoryBadgeDerivationAndPagination`

### 2. Configure & Run the Web IDE

```bash
cd web
cp .env.example .env.local
```

Edit `web/.env.local` with your configuration (secrets stay strictly server-side / ignored by Git):
- `GEMINI_API_KEY`: Your Google Gemini API key (optional; `aiAvailable: false` honest fallback applies if omitted)
- `NEXT_PUBLIC_GNO_RPC_URL`: `https://rpc.onyx.testnets.gno.land`
- `NEXT_PUBLIC_GNO_CHAIN_ID`: `onyx-1`
- `NEXT_PUBLIC_GNO_FACTORY_REALM`: `gno.land/r/demo/defi/grc20factory`
- `NEXT_PUBLIC_REALMFORGE_REGISTRY_REALM`: Your deployed RealmForge registry realm path
- `NEXT_PUBLIC_REALMFORGE_TREASURY_ADDRESS`: Treasury `g1...` address for Testnet Pass GNOT transfers
- *(Required in `NODE_ENV=production` / optional in local dev)*: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `REALMFORGE_QUOTA_SECRET` (32+ char dedicated HMAC secret; `/tmp` fallback is disabled in production)
- *(Optional production AI circuit-breaker controls)*: `REALMFORGE_GLOBAL_DAILY_AI_LIMIT` (`1000`), `REALMFORGE_MAX_CONCURRENT_AI` (`12`), `REALMFORGE_GLOBAL_DAILY_HACKATHON_LIMIT` (`150`), `REALMFORGE_AI_CIRCUIT_BREAKER=0`

Install dependencies, run security tests, verify build, and launch:

```bash
npm install
npm run test:security
npx tsc --noEmit
npx eslint src tests
npm run build
npm run dev
```

Open `http://localhost:3000`, switch your **Adena Wallet** extension to **`Onyx` (`onyx-1`)** or **`Mainnet` (`gnoland-1`)**, and click **Connect Adena** (or **Continue Free in Guest Mode**).

---

## Live On-Chain Deployments (`gnoland-1` Mainnet & `onyx-1` Testnet)

- **Live Hosted Web IDE (Vercel Pro + Upstash Redis):**
  - App URL: https://realmforge-ai-two.vercel.app
- **Full Demo Video Walkthrough (3:58 HD):**
  - YouTube: https://youtu.be/Su8IjuQh_8g

### Gno.land Mainnet (`gnoland-1` — Live & GPAS Passed)
- **Core RealmForge Token Factory & Audit Registry (`realmforge.gno` v0.9):**
  - Realm Path: `gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge`
  - Gnoweb Live View: https://gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge
  - Deploy Tx (`Block #2344728`): [`13A33FC7...3CBE904`](https://gnoscan.io/transactions/details?chainId=gnoland-1&txhash=13a33fc79c4e174c59bc189c35ad185718a501674e7eda62a063afd3f3cbe904)
  - Verified Live Mainnet Activity:
    - Launched GRC20 Token **`$RFRG`** (`RealmForge Coin`, Tx [`2E04BC04...DA1DDC2`](https://gnoscan.io/transactions/details?chainId=gnoland-1&txhash=2e04bc04b0a327fd1ad8576e9a640246dec1e26a80a861dd6ed49f049da1ddc2))
    - Live Faucet Claim (`1` claim, Tx [`FFEE1CED...12A2D6F`](https://gnoscan.io/transactions/details?chainId=gnoland-1&txhash=ffee1ced5c6114cb1606dc2e70eb4498953f5e05aa7a6cc4f00d7eae412a2d6f))
    - Immutable Audit Attestation (`Rev 1 · 100/100 · SELF_ATTESTED_PASS · WALLET_SELF_ATTESTED`, Tx [`D044C81C...7BBA8B9`](https://gnoscan.io/transactions/details?chainId=gnoland-1&txhash=d044c81ce131e932a687fd3412eaf25c261e0c77eecbe72e70a4c502d7bba8b9))
- **Milestone Escrow Contract (`milestone_escrow.gno` v0.9 — Deployed via RealmForge IDE):**
  - Realm Path: `gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/milestone_escrow`
  - Gnoweb Live View: https://gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/milestone_escrow
  - Deploy Tx (`Block #2344739`): [`E62D3EB5...A3F9560`](https://gnoscan.io/transactions/details?chainId=gnoland-1&txhash=e62d3eb53570f4b491443d6ba2b54028ac80f4bf3d7a488e970b6fac1a3f9560)

### Onyx-1 Testnet (`onyx-1` — Live & Active)
- **Core RealmForge Token Factory & Audit Registry (`realmforge.gno` v0.9):**
  - Realm Path: `gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge_v446`
  - Gnoweb Live View: https://onyx.testnets.gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge_v446
  - On-Chain State: Launched Token `$RFRG` (`RealmForge Coin`) + Append-Only Audit Attestations (`SELF_ATTESTED_PASS · AI_REPORT_LINKED`)
  - Query Scope Note: Audit history scales via bounded pagination (`GetAuditHistoryPage`), whereas `GetRegistryJSON` returns full token metadata suited for current registry size.
- **Historical Early Testnet Deployments (backward-compatible in Wallet Vault):**
  - Prior Core Registry (`_v803`) Deploy TxHash: [`775a6fd5e4c5c1190b41fe5f719d806819b4e090610b1f3dadf7c425b239daff`](https://gnoscan.io/transactions/details?chainId=onyx-1&txhash=775a6fd5e4c5c1190b41fe5f719d806819b4e090610b1f3dadf7c425b239daff) (https://onyx.testnets.gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/realmforge_v803)
  - Core Registry v1 Tx: [`7B0F915A525801582412948CAA41EF1B1EE27E72DB7C0C55204436CEB9F35DBB`](https://gnoscan.io/transactions/details?chainId=onyx-1&txhash=7b0f915a525801582412948caa41ef1b1ee27e72db7c0c55204436ceb9f35dbb) (Block `#1555865`)
  - `$LKRX` Lanka Coin Testnet Deploy (`_v2`): https://onyx.testnets.gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/gnoforge_v2
- **Shared GRC20 Token Factory Integration:**
  - Realm Path: `gno.land/r/demo/defi/grc20factory`
- **Onyx-1 Platform Treasury:**
  - Address: `g19k7j3ukvsmu3jm8wqre6xm5z3ewdzef6pz7pgh`

---

## License

MIT — see [LICENSE](./LICENSE).
