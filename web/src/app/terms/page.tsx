import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ShieldCheck, Scale, FileText, Lock, Mail } from "lucide-react";

export const metadata = {
  title: "Terms & Conditions | GnoForge AI Web3 IDE",
  description:
    "Terms of Use, Onyx-1 Testnet Pass & AI Credits Terms, and Zero-Web2-DB Privacy Notice for GnoForge AI.",
};

const TOC = [
  { id: "terms-of-use", label: "Terms of Use & Testnet Credits" },
  { id: "information-we-collect", label: "1. What Information Do We Process?" },
  { id: "how-we-process", label: "2. How Do We Process Information?" },
  { id: "on-chain-transparency", label: "3. Public On-Chain Data (Gno.land Onyx-1)" },
  { id: "local-vault-storage", label: "4. Per-Wallet Local Vault & AI Prompts" },
  { id: "cookies-tracking", label: "5. Cookies & Tracking Technologies" },
  { id: "retention-safety", label: "6. Retention & Security Measures" },
  { id: "minors", label: "7. Information From Minors" },
  { id: "privacy-rights", label: "8. Your Privacy Rights & Data Controls" },
  { id: "testnet-policy", label: "9. Testnet Pass & AI Credit Consumption Policy" },
  { id: "contact", label: "10. Contact & Open-Source Governance" },
];

export default function TermsAndConditionsPage() {
  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-200 selection:bg-cyan-500/30">
      {/* Sticky Top Navigation */}
      <header className="sticky top-0 z-30 h-14 bg-[#0E131F]/95 backdrop-blur-md border-b border-slate-800/90 px-4 sm:px-8 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="w-8 h-8 rounded-xl overflow-hidden border border-cyan-400/40 shadow-md shadow-cyan-500/20 bg-[#0B101D]">
            <Image
              src="/gnoforge-logo.png"
              alt="GnoForge AI"
              width={32}
              height={32}
              className="w-full h-full object-cover"
            />
          </div>
          <span className="font-extrabold text-sm tracking-tight bg-gradient-to-r from-white via-cyan-100 to-cyan-300 bg-clip-text text-transparent">
            GnoForge AI
          </span>
          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            Web3 Legal
          </span>
        </Link>

        <Link
          href="/"
          className="px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to IDE
        </Link>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-8 py-10 space-y-8">
        {/* Title Banner */}
        <section className="p-6 sm:p-8 rounded-2xl bg-gradient-to-br from-[#12192A] via-[#101829] to-[#0D111D] border border-slate-800 space-y-3">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" /> Pure Web3 IDE · Zero Centralized Web2 Database
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Terms and Conditions & Privacy Notice
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            <strong>GnoForge AI</strong> (&ldquo;GnoForge&rdquo;, &ldquo;GnoForge Web3 IDE&rdquo;) is a browser-based smart contract engineering environment built for{" "}
            <strong className="text-cyan-300">Gno.land</strong> (Onyx-1 Testnet & GnoVM v0.9), providing an AI coding copilot, No-Code GRC20 Token Studio, deterministic security analyzer, and live ABCI Explorer. By accessing or using GnoForge AI, you agree to the terms below.
          </p>
          <div className="text-xs font-mono text-slate-400">
            Last updated: December 2, 2026
          </div>
        </section>

        {/* Quick Table of Contents */}
        <section className="p-5 rounded-2xl bg-[#111622] border border-slate-800/90 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5" /> Table of Contents
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
            {TOC.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="text-slate-300 hover:text-cyan-300 hover:underline py-0.5 transition"
              >
                {item.label}
              </a>
            ))}
          </div>
        </section>

        {/* Section: Terms of Use */}
        <section
          id="terms-of-use"
          className="p-6 rounded-2xl bg-[#111622] border border-slate-800/90 space-y-4 scroll-mt-20"
        >
          <h2 className="text-lg font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-2.5">
            <Scale className="w-4 h-4 text-cyan-400" /> Terms of Use & Testnet Pass Terms
          </h2>
          <div className="space-y-3 text-sm text-slate-300 leading-relaxed">
            <p>
              <strong className="text-white">User Responsibility:</strong> You are solely responsible for all actions, <code className="text-cyan-300">.gno</code> source code written or modified (including AI-assisted or auto-generated code from GnoAI), Realms or GRC20 tokens deployed via Adena Wallet, and transactions broadcast to Gno.land networks. You assume all technical and smart contract risks associated with on-chain deployment.
            </p>
            <p>
              <strong className="text-white">No Warranty (&ldquo;As-Is&rdquo;):</strong> GnoForge AI is provided on an &ldquo;as-is&rdquo; and &ldquo;as-available&rdquo; basis without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, or non-infringement.
            </p>
            <p>
              <strong className="text-white">Limitation of Liability:</strong> GnoForge AI contributors, maintainers, and InnoXpert Technologies assume no liability for any consequences, lost testnet/mainnet tokens, transaction gas fees, storage deposits, compromised browser extension wallets or private keys, or smart contract vulnerabilities arising from your use of the IDE or reliance on AI security suggestions.
            </p>
            <p>
              <strong className="text-white">Plans & GnoAI Compute Credits (Free, Lite, Starter, Pro):</strong> The Free tier grants <strong>10,000 Starting AI Compute Credits</strong> forever with zero payment required. Paid/Boost tiers (<strong>Lite</strong>, <strong>Starter</strong>, and <strong>Pro</strong>) operate natively via Gno.land Onyx-1 Testnet transfers or Instant Hackathon Passes—requiring zero credit cards or fiat billing. AI audits and generated code do not constitute a formal third-party cryptographic audit or financial advice; you remain solely responsible for reviewing and running <code className="text-cyan-300">gno test</code> before deploying to production.
            </p>
          </div>
        </section>

        {/* Section: Privacy Notice */}
        <section className="p-6 rounded-2xl bg-[#111622] border border-slate-800/90 space-y-6">
          <div className="space-y-2 border-b border-slate-800 pb-3">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" /> Privacy Notice (Zero-Web2-DB Architecture)
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              This Privacy Notice explains what technical data is processed when you use GnoForge AI. Unlike centralized Web2 IDEs, GnoForge uses <strong>no centralized user account database</strong>—identity, workspace memory, and credit balances are isolated by your Adena Wallet address inside your browser.
            </p>
          </div>

          <div id="information-we-collect" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">1. What Information Do We Process?</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              We do <strong>not</strong> collect your name, email address, password, Google/GitHub/Discord credentials, government ID, payment card numbers, or sensitive personal categories. When you connect Adena Wallet, the application reads only your public Gno.land bech32 address (<code className="text-cyan-300">g1…</code>) and public Onyx-1 GNOT/GRC20 balances. Standard HTTP hosting logs (e.g., transient server errors or RPC routing metadata) may be processed temporarily to operate the service.
            </p>
          </div>

          <div id="how-we-process" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">2. How Do We Process Information?</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Your wallet address and IDE inputs are processed solely to: (a) restore your personal browser Vault (files, AI chats, TX timeline, and credit balance), (b) proxy read-only GnoVM ABCI queries (<code className="text-cyan-300">vm/qfile</code>, <code className="text-cyan-300">vm/qfuncs</code>, <code className="text-cyan-300">vm/qrender</code>, <code className="text-cyan-300">vm/qeval</code>) to Gno.land Onyx-1 RPC nodes, and (c) run GnoAI Copilot generation or security audits via server-side AI inference.
            </p>
          </div>

          <div id="on-chain-transparency" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">3. Public On-Chain Data (Gno.land Onyx-1)</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Any smart contract deployed via <code className="text-cyan-300">/vm.m_addpkg</code>, token launched (<code className="text-cyan-300">LaunchToken</code>, <code className="text-cyan-300">grc20factory.New</code>), or Audit Certificate published (<code className="text-cyan-300">PublishAudit</code>) is permanently written to the public Gno.land blockchain. Because public blockchains are immutable and transparent, on-chain transactions cannot be edited or erased by GnoForge AI.
            </p>
          </div>

          <div id="local-vault-storage" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">4. Per-Wallet Local Vault & AI Prompts</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Your custom <code className="text-cyan-300">.gno</code> files, GnoAI chat transcripts, activity log, plan tier, and credit usage ledger are stored exclusively on your device inside browser <code className="text-cyan-300">localStorage</code> keyed under <code className="text-cyan-300">gnoforge_wallet_vault_v1:&lt;address&gt;</code>. When you trigger a GnoAI request, the active file code and prompt are transmitted over HTTPS exclusively to fulfill that AI request and are never stored in any GnoForge Web2 database.
            </p>
          </div>

          <div id="cookies-tracking" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">5. Cookies & Analytics Technologies</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              GnoForge AI does not embed third-party ad networks, Google Analytics advertising trackers, or cross-site tracking cookies. Browser <code className="text-cyan-300">localStorage</code> is used purely for functional IDE state and per-wallet isolation.
            </p>
          </div>

          <div id="retention-safety" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">6. Data Retention & Security Measures</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Local Vault data persists in your browser until you clear your chats, clear your local timeline, click Export/Reset, or clear browser site data. Server API credentials (such as AI provider keys) remain strictly protected in server environment variables and are never exposed to client browsers. Always safeguard your Adena Wallet seed phrase—GnoForge never asks for private keys or mnemonics.
            </p>
          </div>

          <div id="minors" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">7. Do We Collect Information From Minors?</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              GnoForge AI is intended for developers at least 18 years of age (or the age of majority in their jurisdiction). We do not knowingly solicit data from minors under 18.
            </p>
          </div>

          <div id="privacy-rights" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">8. Your Privacy Rights & Self-Custody Controls</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Regardless of your jurisdiction (EU/UK GDPR, US state privacy laws, or international regions), you retain full direct control over your local Vault data: use <strong>Export JSON</strong> inside the <strong>Vault</strong> tab to download a portable copy at any time, or use <strong>Clear</strong> / <strong>Disconnect</strong> to remove session data directly on your machine.
            </p>
          </div>

          <div id="testnet-policy" className="space-y-1.5 scroll-mt-20">
            <h3 className="text-sm font-bold text-cyan-300">9. Onyx-1 Testnet Pass & AI Credit Policy</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              GnoForge AI does not charge fiat currency or recurring credit card subscriptions. Testnet GNOT transfers (<code className="text-cyan-300">0.05 – 0.25 GNOT</code> via <code className="text-cyan-300">/bank.MsgSend</code>) execute on the public Onyx-1 Testnet and are final once committed on-chain. For developer convenience, Hackathon Boost Passes may also be activated at zero GNOT cost. If a GnoAI backend call fails due to a transient network or API error, GnoForge automatically refunds those compute credits inside your Wallet Vault.
            </p>
          </div>

          <div id="contact" className="space-y-1.5 scroll-mt-20 pt-2 border-t border-slate-800/80">
            <h3 className="text-sm font-bold text-cyan-300 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5" /> 10. Contact & Maintainer Info
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Built for the Gno.land Gnome Tavern Hackathon by <strong>Janitha Dilshan</strong> (<span className="font-mono text-cyan-300">@janiya2</span> / InnoXpert Technologies). For questions regarding these Terms or Privacy Notice, reach out at{" "}
              <a href="mailto:janithad2@gmail.com" className="text-cyan-400 hover:underline">
                janithad2@gmail.com
              </a>
              .
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
