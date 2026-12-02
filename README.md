# GnoForge AI

**An AI-Native Remix-Style Web3 IDE, No-Code GRC20 Token Studio, Live Chain Explorer, Security Auditor & On-Chain Audit Registry built natively for Gno.land (`onyx-1`, GnoVM `v0.9`).**

[![Next.js](https://img.shields.io/badge/Next.js-15.2.3-black?logo=next.js)](https://nextjs.org/)
[![Gno.land](https://img.shields.io/badge/Gno.land-onyx--1%20(v0.9)-00d4ff)](https://onyx.testnets.gno.land/)
[![Auth](https://img.shields.io/badge/Auth-Pure%20Adena%20Web3-10b981)](https://adena.app/)
[![Database](https://img.shields.io/badge/Web2%20DB-Zero%20(100%25%20On--Chain%20%2B%20Vault)-6366f1)](#architecture)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

GnoForge AI merges the familiar multi-pane developer ergonomics of **Remix IDE** and **VS Code** with Gno.land's deterministic Go-based smart contracts (`gno = "0.9"`), **Pure Adena Web3 Authentication**, **No-Code GRC20 launching**, live ABCI chain state inspection (`vm/qrender`, `vm/qfuncs`, `vm/qfile`, `vm/qeval`), and **Gemini 2.5 Flash Gno v0.9 Auditing** — **with zero centralized Web2 database or custodial logins**.

---

## Table of Contents

- [Why GnoForge AI?](#why-gnoforge-ai)
- [Architecture](#architecture)
- [Core Features](#core-features)
- [Credit & Plan Economics (Testnet Native)](#credit--plan-economics-testnet-native)
- [Project Structure](#project-structure)
- [Local Setup & Verification](#local-setup--verification)
- [Live On-Chain Deployments (`onyx-1`)](#live-on-chain-deployments-onyx-1)
- [License](#license)

---

## Why GnoForge AI?

Building smart contracts on Gno.land often requires juggling CLI flags, manual `gnomod.toml` manifests, breaking v0.9 package/stdlib migrations (`chain/runtime` & `chain/banker` instead of legacy `std`), and writing ad-hoc token boilerplate. **GnoForge AI brings the complete smart-contract lifecycle into one browser studio:**

1. **Zero Web2 Lock-In**: Pure **Adena Wallet** identity + Guest Sandbox Mode + client-side Per-Wallet Vault storage (`Export` / `Import` portable JSON) + on-chain Gno realm state.
2. **Real Gno v0.9 Guardrails**: Pre-validates package paths, namespace locks (`gno.land/r/<wallet_address>/...`), determinism rules (goroutines, `math/rand`, `float32/64`), and GRC20 duplicate symbols before Adena even opens.
3. **End-to-End Token & Realm Workflow**: Write, audit, generate `_test.gno` suites, launch tokens via `grc20factory` or deploy standalone realms, stamp SHA-256 audit certificates on-chain, and execute live ABI functions from one UI.

---

## Architecture

```mermaid
flowchart LR
    User["Developer Browser (Adena Wallet + Guest Vault)"] --> UI["GnoForge IDE (Next.js 15 + Monaco + Resizable Panes)"]
    UI -->|Sign Tx /bank.MsgSend, vm.m_addpkg, vm.m_call| Adena["Adena Wallet Extension (onyx-1)"]
    UI -->|ABCI / RPC Read Proxy| GnoProxy["/api/gno (Server Proxy)"]
    UI -->|Gno v0.9 Codegen, Audit & Testgen| AIProxy["/api/ai (Gemini 2.5 Flash)"]
    Adena -->|Settles Passes & Deploys| Onyx["Gno.land onyx-1 Testnet"]
    Adena -->|GNOT Testnet Pass Boost| Treasury["Owner Treasury Wallet"]
    GnoProxy -->|status, balance, qfile, qfuncs, qrender, qeval| Onyx
    Onyx --> CoreRealm["realms/gnoforge/gnoforge.gno"]
    Onyx --> Factory["gno.land/r/demo/defi/grc20factory"]
```

---

## Core Features

### 1. Resizable Remix-Style Developer IDE (`web/src/components/`)
- **VS Code-Grade Draggable Layout**: Resize Left Sidebar width (`240px–540px`), Right GnoAI Assistant width (`260px–640px`), and Bottom Terminal height (`105px–500px`) seamlessly with Monaco `automaticLayout` sync, live dimension pills, double-click reset, and `localStorage` persistence (`gnoforge_layout_v1`).
- **Nested File Explorer & Multi-Tab Monaco Editor**: Create custom `.gno` / `.toml` / `.md` files and nested folders, edit with Go syntax highlighting, and trigger 1-click quick actions (`Edit Contract`, `Explain Contract`, `Security Audit`, `Generate _test.gno`, `Token Wizard`, `Deploy to Onyx-1`).
- **Web3 Branded Preloader & Bottom Status Bar**: Custom GnoForge branding (`gnoforge-logo.png` / favicon) with live Onyx-1 block telemetry and terminal logs (`Terminal & Tx Logs` + `Live Chain State vm/qrender`).

### 2. No-Code GRC20 Token Studio & Live Testnet Faucet
- **1-Click Factory Launch (`grc20factory.New`)**: Configure Token Name, Symbol, Decimals, Initial Supply, and Faucet Drip with automatic pre-flight duplicate symbol validation against live on-chain tokens (`$GBLD`, `$GSAI`, `$INNOX`, `$INNOXNEW`, etc.).
- **Generate `.gno` & Deploy Standalone Realm**: Automatically scaffolds a complete standalone `gno = "0.9"` GRC20 token package (`grc20` + `grc20reg`) into your workspace and deploys it under your connected wallet namespace via `/vm.m_addpkg`.
- **Interactive Faucet Panel**: Discover live tokens and claim testnet tokens via Adena with 1 click.

### 3. Security Analyzer, AI Auditor & Immutable On-Chain Registry
- **Free Function-Scoped Static Determinism Scanner (`web/src/lib/gno-analyzer.ts`)**: Parses Gno functions with comment/string-aware brace matching (so one protected function never hides an unprotected sibling) and checks `GNO-STRUCT`, legacy `std` imports (`GNO-V09-COMPAT`), `GNO-IMPORT-COINS`, `GNO-BANKER-SIG`, goroutines/randomness (`GNO-DETERMINISM`), floating point math (`GNO-FLOAT`), per-function caller guards (`GNO-AUTH-01`), `int64` input bounds (`GNO-INPUT-BOUNDS`), `map[...]` state (`GNO-STATE-MAP`), fee accounting (`GNO-FEE-ACCOUNTING`), and Explorer `Render()` compliance.
- **Gemini 2.5 Flash Deep Security Audit (Separate Section + Provenance)**: Computes FIPS 180-4 SHA-256 digests (`sha256:<64-hex>`) with zero `fnv32` fallback, returns `aiAvailable: false` (never fabricating a fallback score if offline), discloses partial scans (`> 24,000` chars), and signs report digests with a server HMAC provenance signature.
- **Append-Only, Self-Attested On-Chain Stamp**: Stores non-overwriting revisions (`Revision`, `GetAuditHistoryPage`), separate source & report SHA-256 digests, engine provenance, and derives honest badges (`SELF_ATTESTED_PASS` / `REVIEW_RECOMMENDED` / `HIGH_RISK`) strictly on-chain from score inside `PublishAuditAttested(...)`.

### 4. Multi-Thread GnoAI Assistant (`Chat History` + `+ New`) + Abuse Protection
- **Saved Multi-Conversation Threads**: Every chat auto-saves with prompt-derived titles, context file tags, message counts, timestamps, and live previews inside the **`History (N)`** drawer (with search, resume, delete, and `+ New` thread creation — synced per Wallet Vault and Guest mode).
- **1-Click Code Insertion**: Copy snippets, apply code directly into the open file (`Apply`), or create a brand-new `.gno` file (`New File`).
- **Server Quota Ledger, Rate Limiting & Protobuf TX Proof (`web/src/lib/server-guard.ts`)**: Protects `/api/ai` with sliding-window rate limits (`15/min`, `90/hr`), HMAC-signed `HttpOnly` cookies backed by a durable quota ledger (preventing cookie-clear resets; optional Upstash Redis for serverless), and strict TM2/Cosmos Protobuf wire-decoded `/bank.MsgSend` verification via `/api/credits/verify` (immune to memo spoofing & tx replay).

### 5. Pure Web3 Identity, Persistent Sessions & Per-Wallet Vault
- **Adena-Only Auth + Resilient Session Restore**: Restores your Wallet Vault cleanly across page reloads and Adena extension idle auto-locks (never auto-logging you out unless you click Disconnect), and automatically prompts Adena unlock when signing transactions.
- **Per-Wallet Portfolio & Activity Sync (`Vault`)**: Scans `gnoforge` / `gnoforge_v2` (`GetRegistryJSON` + `TokenBalanceOf`) and `grc20factory` (`ListTokens` + `BalanceOf`) using exact `BigInt` decimal formatting, tracks deployments/txs with GnoScan links, and supports JSON Vault Export/Import.
- **Dedicated Legal & Terms Portal (`/terms`)**: Clear Web3 Terms of Use, Onyx-1 Testnet Credit Policy, and Zero-Web2-DB Privacy Notice.

---

## Credit & Plan Economics (Testnet Native)

GnoForge uses an interactive on-chain Testnet Pass & Credit meter (`web/src/components/PlanCreditsModal.tsx`) settled transparently via Adena `/bank.MsgSend` to the configured Owner Treasury (plus instant free Hackathon Test Passes for judging):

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
gnoforge-ai/
├── realms/
│   └── gnoforge/
│       ├── gnomod.toml                    # Gno module manifest (gno = "0.9")
│       ├── gnoforge.gno                   # GRC20 Token Factory + Faucet + Audit Certificate Registry
│       └── gnoforge_test.gno              # Unit tests covering token lifecycle & audit stamping
├── web/
│   ├── .env.example                       # Environment template (Gemini + Onyx-1 RPC + Treasury)
│   ├── package.json                       # Next.js 15.2.3, React 19, Monaco, Lucide, Tailwind v4
│   ├── public/
│   │   ├── gnoforge-logo.png              # Brand identity mark
│   │   └── gnoforge-favicon.png           # App favicon asset
│   └── src/
│       ├── app/
│       │   ├── api/ai/route.ts            # Server-only Gemini 2.5 Flash codegen/audit + HMAC provenance
│       │   ├── api/credits/verify/route.ts # Server ledger sync, Hackathon cap & Protobuf MsgSend verify
│       │   ├── api/gno/route.ts           # Onyx-1 RPC & ABCI query proxy
│       │   ├── terms/page.tsx             # Web3 Terms & Privacy Notice route (/terms)
│       │   ├── layout.tsx                 # Root metadata, fonts & viewport layout
│       │   └── page.tsx                   # Resizable IDE orchestrator, Wallet Vault & tx flows
│       ├── components/
│       │   ├── ActivityRail.tsx           # Left IDE rail navigation
│       │   ├── AiAssistantPanel.tsx       # Multi-thread GnoAI Copilot + History drawer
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
Make sure the Gno CLI is installed (`gno version`), then run inside `realms/gnoforge`:

```bash
cd realms/gnoforge
gno test -v .
```

Unit tests in `gnoforge_test.gno`:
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
- `NEXT_PUBLIC_GNOFORGE_REGISTRY_REALM`: Your deployed GnoForge registry realm path
- `NEXT_PUBLIC_GNOFORGE_TREASURY_ADDRESS`: Treasury `g1...` address for Testnet Pass GNOT transfers
- *(Optional production serverless hardening)*: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `GNOFORGE_QUOTA_SECRET`

Install dependencies, run security tests, verify build, and launch:

```bash
npm install
npm run test:security
npx tsc --noEmit
npx eslint src
npm run build
npm run dev
```

Open `http://localhost:3000`, switch your **Adena Wallet** extension to **`Onyx` (`onyx-1`)**, and click **Connect Adena** (or **Continue Exploring in Guest Mode**).

---

## Live On-Chain Deployments (`onyx-1`)

- **Core GnoForge v1 (Audit & Registry Realm):**
  - Realm Path: `gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/gnoforge`
  - Gnoweb Explorer: https://onyx.testnets.gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/gnoforge
  - Deploy Tx: [`7B0F915A525801582412948CAA41EF1B1EE27E72DB7C0C55204436CEB9F35DBB`](https://gnoscan.io/transactions/details?chainId=onyx-1&txhash=7b0f915a525801582412948caa41ef1b1ee27e72db7c0c55204436ceb9f35dbb) (Block `#1555865`)
- **GnoForge v2 (Live `$LKRX` Lanka Coin Deployment):**
  - Realm Path: `gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/gnoforge_v2`
  - Gnoweb Explorer: https://onyx.testnets.gno.land/r/g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp/gnoforge_v2
- **Shared GRC20 Token Factory Integration:**
  - Realm Path: `gno.land/r/demo/defi/grc20factory`
- **Onyx-1 Platform Treasury:**
  - Address: `g19k7j3ukvsmu3jm8wqre6xm5z3ewdzef6pz7pgh`

---

## License

MIT — see [LICENSE](./LICENSE).
