"use client";

import React from "react";
import TopBar, { type RailTab } from "@/components/TopBar";
import ActivityRail from "@/components/ActivityRail";
import LeftDrawer, { type LaunchedTokenNotice } from "@/components/LeftDrawer";
import CodeEditorPane from "@/components/CodeEditorPane";
import BottomTerminal, {
  type BottomSubTab,
  type TerminalEntry,
} from "@/components/BottomTerminal";
import type { IntelSection } from "@/components/DeploymentIntelPanel";
import AiAssistantPanel, { type ChatMessage } from "@/components/AiAssistantPanel";
import IdePreloader from "@/components/IdePreloader";
import Web3LoginModal from "@/components/Web3LoginModal";
import PlanCreditsModal, { type PlanUpgradeReceipt } from "@/components/PlanCreditsModal";
import GuidedTourOverlay, { type GuidedTourStep } from "@/components/GuidedTourOverlay";
import {
  INITIAL_WORKSPACE_FILES,
  buildCustomGrc20Template,
  type WorkspaceFile,
} from "@/lib/templates";
import {
  DEFAULT_FACTORY_REALM,
  DEFAULT_GNO_CHAIN_ID,
  DEFAULT_REGISTRY_REALM,
  GNO_NETWORKS,
  evaluateGnoExpression,
  fetchGnoBalance,
  fetchGnoChainStatus,
  fetchGnoFileContent,
  fetchGnoRender,
  inspectGnoRealm,
  setActiveClientNetwork,
  type GnoNetworkId,
  type GnoRealmInspection,
} from "@/lib/gno-rpc";
import {
  callGnoRealmFunction,
  connectAdenaWallet,
  deployGnoPackage,
  formatGnot,
  isAdenaInstalled,
  parseUgnotFromCoins,
  sendUgnotTransfer,
  signWalletChallengeDetailed,
  switchAdenaNetwork,
  tryGetSilentAdenaAccount,
} from "@/lib/adena";
import {
  analyzeGnoGasAndStorage,
  deriveSelfAttestedBadge,
  getErrorMessage,
  isValidSha256Digest,
  runStaticGnoAudit,
  type AiAuditResult,
  type AiOptimizationResult,
  type AuditFinding,
  type StaticAuditReport,
  type StaticOptimizationReport,
} from "@/lib/gno-analyzer";
import {
  AI_CREDIT_COSTS,
  DEFAULT_FREE_CREDITS,
  MAX_WALLET_CREDITS_CAP,
  REALMFORGE_TREASURY_ADDRESS,
  PLAN_TIERS,
  deriveChatTitle,
  loadWalletVault,
  parseImportedWalletVault,
  saveWalletVault,
  syncOnChainPortfolio,
  type AiChatSession,
  type CreditActionKind,
  type CreditSpendKind,
  type CreditUsageEntry,
  type OnChainPortfolio,
  type PlanTierId,
  type WalletActivityEntry,
  type WalletVaultData,
} from "@/lib/wallet-vault";

const DEFAULT_LEFT_WIDTH = 320;
const DEFAULT_RIGHT_WIDTH = 370;
const DEFAULT_BOTTOM_HEIGHT = 208;

function nowTime(): string {
  return new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function RealmForgeIdePage() {
  // Layout visibility state
  const [activeTab, setActiveTab] = React.useState<RailTab>("files");
  const [showLeft, setShowLeft] = React.useState(true);
  const [showBottom, setShowBottom] = React.useState(true);
  const [showRight, setShowRight] = React.useState(true);

  // Chain status & Adena wallet state
  const [activeNetwork, setActiveNetwork] = React.useState<GnoNetworkId>(DEFAULT_GNO_CHAIN_ID);
  const activeNetworkRef = React.useRef<GnoNetworkId>(DEFAULT_GNO_CHAIN_ID);
  const [chainNetwork, setChainNetwork] = React.useState<string>(DEFAULT_GNO_CHAIN_ID);
  const [blockHeight, setBlockHeight] = React.useState("0");
  const [walletAddress, setWalletAddress] = React.useState<string | null>(null);
  const [walletGnot, setWalletGnot] = React.useState("0.00");
  const [walletLoading, setWalletLoading] = React.useState(false);

  // Workspace files + folders + Monaco tabs (persisted cleanly in localStorage)
  const [files, setFiles] = React.useState<WorkspaceFile[]>(INITIAL_WORKSPACE_FILES);
  const [customFolders, setCustomFolders] = React.useState<string[]>([
    "realms",
    "realms/realmforge",
    "realms/escrow",
    "realms/voting",
    "tokens",
    "tests",
  ]);
  const [openTabIds, setOpenTabIds] = React.useState<string[]>(["realmforge-realm", "lanka-coin"]);
  const [activeFileId, setActiveFileId] = React.useState<string>("realmforge-realm");

  // Terminal logs & vm/qrender viewer
  const [logs, setLogs] = React.useState<TerminalEntry[]>([
    {
      id: "boot-1",
      time: "--:--:--",
      level: "info",
      message: "RealmForge AI Remix IDE initialized for Gno.land Onyx-1 Testnet (v0.9 · Independent Community Tool).",
    },
  ]);
  const [renderedTitle, setRenderedTitle] = React.useState(DEFAULT_FACTORY_REALM);
  const [renderedMarkdown, setRenderedMarkdown] = React.useState("");

  // Inspector & Token Studio state
  const [inspectPath, setInspectPath] = React.useState(DEFAULT_FACTORY_REALM);
  const [inspectLoading, setInspectLoading] = React.useState(false);
  const [inspection, setInspection] = React.useState<GnoRealmInspection | null>(null);
  const [factoryRenderText, setFactoryRenderText] = React.useState("");
  const [registryRenderText, setRegistryRenderText] = React.useState("");
  const [registryRealm, setRegistryRealm] = React.useState(DEFAULT_REGISTRY_REALM);
  const [coreRealmDeployed, setCoreRealmDeployed] = React.useState(false);

  // Security Audit state
  const [staticAudit, setStaticAudit] = React.useState<StaticAuditReport | null>(null);
  const [aiAuditResult, setAiAuditResult] = React.useState<AiAuditResult | null>(null);
  const [auditLoading, setAuditLoading] = React.useState(false);

  // Gas, Storage & GnoVM Optimizer state
  const [staticOpt, setStaticOpt] = React.useState<StaticOptimizationReport | null>(null);
  const [aiOptResult, setAiOptResult] = React.useState<AiOptimizationResult | null>(null);
  const [optLoading, setOptLoading] = React.useState(false);

  // Bottom Terminal Sub-Tab & Judge Interactive Tour state
  const [bottomSubTab, setBottomSubTab] = React.useState<BottomSubTab>("logs");
  const [intelSection, setIntelSection] = React.useState<IntelSection>("verify");
  const [tourOpen, setTourOpen] = React.useState(false);
  const [tourStep, setTourStep] = React.useState(0);

  // AI Assistant & Per-Wallet Vault state
  const [chatSessions, setChatSessions] = React.useState<AiChatSession[]>([]);
  const [activeChatId, setActiveChatId] = React.useState<string | null>(null);
  const messages = React.useMemo(
    () => chatSessions.find((s) => s.id === activeChatId)?.messages || [],
    [chatSessions, activeChatId]
  );
  const [leftWidth, setLeftWidth] = React.useState(DEFAULT_LEFT_WIDTH);
  const [rightWidth, setRightWidth] = React.useState(DEFAULT_RIGHT_WIDTH);
  const [bottomHeight, setBottomHeight] = React.useState(DEFAULT_BOTTOM_HEIGHT);
  const [resizingPanel, setResizingPanel] = React.useState<"left" | "right" | "bottom" | null>(null);
  const [aiLoading, setAiLoading] = React.useState(false);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [ideBootReady, setIdeBootReady] = React.useState(false);
  const [bootStatus, setBootStatus] = React.useState("Connecting Onyx-1 RPC...");
  const [activities, setActivities] = React.useState<WalletActivityEntry[]>([]);
  const [portfolio, setPortfolio] = React.useState<OnChainPortfolio | null>(null);
  const [portfolioLoading, setPortfolioLoading] = React.useState(false);
  const [lastLaunchedToken, setLastLaunchedToken] = React.useState<LaunchedTokenNotice | null>(null);
  const [planTier, setPlanTier] = React.useState<PlanTierId>("free");
  const [aiCredits, setAiCredits] = React.useState<number>(DEFAULT_FREE_CREDITS);
  const [creditBudget, setCreditBudget] = React.useState<number>(DEFAULT_FREE_CREDITS);
  const [creditHistory, setCreditHistory] = React.useState<CreditUsageEntry[]>([]);
  const [showLoginModal, setShowLoginModal] = React.useState(false);
  const [showPlanModal, setShowPlanModal] = React.useState(false);
  const [planModalView, setPlanModalView] = React.useState<"plans" | "usage">("plans");
  const [upgradingPlan, setUpgradingPlan] = React.useState(false);
  const [planModalError, setPlanModalError] = React.useState<string | null>(null);
  const [planModalStep, setPlanModalStep] = React.useState<string | null>(null);
  const [upgradeReceipt, setUpgradeReceipt] = React.useState<PlanUpgradeReceipt | null>(null);
  const loadedWalletRef = React.useRef<string | null>(null);
  const creditStateRef = React.useRef({ remaining: DEFAULT_FREE_CREDITS, budget: DEFAULT_FREE_CREDITS });
  creditStateRef.current = { remaining: aiCredits, budget: creditBudget };

  const openPlanModal = React.useCallback((view: "plans" | "usage" = "plans") => {
    setUpgradeReceipt(null);
    setPlanModalError(null);
    setPlanModalStep(null);
    setPlanModalView(view);
    setShowPlanModal(true);
  }, []);

  const activeFile = files.find((f) => f.id === activeFileId) || files[0];

  const appendLog = React.useCallback(
    (level: TerminalEntry["level"], message: string, txHash?: string) => {
      setLogs((prev) => [
        ...prev.slice(-80),
        { id: `${Date.now()}-${Math.random()}`, time: nowTime(), level, message, txHash },
      ]);
    },
    []
  );

  const recordActivity = React.useCallback(
    (entry: Omit<WalletActivityEntry, "id" | "timestamp">) => {
      setActivities((prev) => [
        {
          ...entry,
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
        },
        ...prev.slice(0, 99),
      ]);
    },
    []
  );

  const refreshPortfolio = React.useCallback(
    async (addrOverride?: string, extraRealms: string[] = [], netOverride?: GnoNetworkId) => {
      const targetAddr = addrOverride || walletAddress;
      if (!targetAddr) return;
      const targetNet = netOverride ?? activeNetworkRef.current;
      setPortfolioLoading(true);
      try {
        const res = await syncOnChainPortfolio(
          targetAddr,
          [registryRealm, ...extraRealms],
          targetNet
        );
        setPortfolio(res);
      } catch {
        // non-blocking telemetry sync
      } finally {
        setPortfolioLoading(false);
      }
    },
    [walletAddress, registryRealm]
  );

  // Hydrate anonymous drafts from localStorage and fetch Onyx-1 status + live grc20factory
  React.useEffect(() => {
    setLogs((prev) =>
      prev.map((l) => (l.id === "boot-1" && l.time === "--:--:--" ? { ...l, time: nowTime() } : l))
    );
    try {
      const saved = localStorage.getItem("realmforge_workspace_v2");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) setFiles(parsed);
      }
      const savedFolders = localStorage.getItem("realmforge_folders_v1");
      if (savedFolders) {
        const parsedDirs = JSON.parse(savedFolders);
        if (Array.isArray(parsedDirs)) setCustomFolders(parsedDirs);
      }
      const savedReg = localStorage.getItem("realmforge_registry_realm");
      if (savedReg && savedReg.trim()) setRegistryRealm(savedReg.trim());

      const savedLayout =
        localStorage.getItem("realmforge_layout_v1") || localStorage.getItem("gnoforge_layout_v1");
      if (savedLayout) {
        const parsedLayout = JSON.parse(savedLayout) as Partial<{
          leftWidth: number;
          rightWidth: number;
          bottomHeight: number;
        }>;
        if (typeof parsedLayout.leftWidth === "number") {
          setLeftWidth(Math.min(540, Math.max(240, parsedLayout.leftWidth)));
        }
        if (typeof parsedLayout.rightWidth === "number") {
          setRightWidth(Math.min(640, Math.max(260, parsedLayout.rightWidth)));
        }
        if (typeof parsedLayout.bottomHeight === "number") {
          setBottomHeight(Math.min(480, Math.max(105, parsedLayout.bottomHeight)));
        }
      }

      if (!localStorage.getItem("realmforge_last_wallet") && !localStorage.getItem("gnoforge_last_wallet")) {
        const savedGuestChats =
          localStorage.getItem("realmforge_guest_chats_v1") ||
          localStorage.getItem("gnoforge_guest_chats_v1");
        if (savedGuestChats) {
          const parsedChats = JSON.parse(savedGuestChats) as Partial<{
            chatSessions: AiChatSession[];
            activeChatId: string | null;
          }>;
          if (Array.isArray(parsedChats.chatSessions)) {
            setChatSessions(parsedChats.chatSessions);
            setActiveChatId(parsedChats.activeChatId ?? parsedChats.chatSessions[0]?.id ?? null);
          }
        }
      }
    } catch {
      // ignore storage errors
    }

    fetchGnoChainStatus()
      .then((s) => {
        setChainNetwork(s.network);
        setBlockHeight(s.latestBlockHeight);
        appendLog("success", `Connected to ${s.network} RPC (Block #${Number(s.latestBlockHeight).toLocaleString()}).`);
      })
      .catch((err) => appendLog("warn", `Onyx status check skipped: ${getErrorMessage(err)}`))
      .finally(() => {
        setBootStatus("Loading Workspace...");
        setIdeBootReady(true);
      });

    fetchGnoRender(DEFAULT_FACTORY_REALM)
      .then((md) => {
        setFactoryRenderText(md);
        setRenderedMarkdown(md);
      })
      .catch(() => {});

    const targetReg = localStorage.getItem("realmforge_registry_realm")?.trim() || DEFAULT_REGISTRY_REALM;
    inspectGnoRealm(targetReg)
      .then((insp) => {
        if (insp.files?.length > 0) {
          setCoreRealmDeployed(true);
          void fetchGnoRender(targetReg).then(setRegistryRenderText).catch(() => {});
          return;
        }
        throw new Error("Empty registry realm");
      })
      .catch(() => {
        if (targetReg !== DEFAULT_REGISTRY_REALM) {
          setRegistryRealm(DEFAULT_REGISTRY_REALM);
          inspectGnoRealm(DEFAULT_REGISTRY_REALM)
            .then((sharedInsp) => {
              setCoreRealmDeployed(Boolean(sharedInsp.files?.length));
              void fetchGnoRender(DEFAULT_REGISTRY_REALM).then(setRegistryRenderText).catch(() => {});
            })
            .catch(() => setCoreRealmDeployed(false));
        } else {
          setCoreRealmDeployed(false);
        }
      });
  }, [appendLog]);

  React.useEffect(() => {
    if (walletAddress && loadedWalletRef.current === walletAddress) {
      saveWalletVault({
        version: 1,
        walletAddress,
        updatedAt: Date.now(),
        planTier,
        aiCredits,
        creditBudget,
        creditHistory,
        files,
        customFolders,
        openTabIds,
        activeFileId,
        registryRealm,
        messages,
        chatSessions,
        activeChatId,
        activities,
      });
      return;
    }
    try {
      localStorage.setItem("realmforge_workspace_v2", JSON.stringify(files));
      localStorage.setItem("realmforge_folders_v1", JSON.stringify(customFolders));
      localStorage.setItem(
        "realmforge_guest_chats_v1",
        JSON.stringify({ chatSessions: chatSessions.slice(0, 30), activeChatId })
      );
    } catch {
      // ignore quota
    }
  }, [
    walletAddress,
    planTier,
    aiCredits,
    creditBudget,
    creditHistory,
    files,
    customFolders,
    openTabIds,
    activeFileId,
    registryRealm,
    messages,
    chatSessions,
    activeChatId,
    activities,
  ]);

  React.useEffect(() => {
    try {
      localStorage.setItem(
        "realmforge_layout_v1",
        JSON.stringify({ leftWidth, rightWidth, bottomHeight })
      );
    } catch {
      // ignore storage errors
    }
  }, [leftWidth, rightWidth, bottomHeight]);

  const startPanelResize = React.useCallback(
    (panel: "left" | "right" | "bottom", e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft = leftWidth;
      const startRight = rightWidth;
      const startBottom = bottomHeight;
      if (panel === "bottom" && !showBottom) {
        setShowBottom(true);
      }
      setResizingPanel(panel);
      document.body.style.userSelect = "none";
      document.body.style.cursor = panel === "bottom" ? "row-resize" : "col-resize";

      const handleMouseMove = (ev: MouseEvent) => {
        if (panel === "left") {
          const maxLeft = Math.min(540, Math.floor(window.innerWidth * 0.4));
          setLeftWidth(Math.min(maxLeft, Math.max(240, startLeft + (ev.clientX - startX))));
        } else if (panel === "right") {
          const maxRight = Math.min(640, Math.floor(window.innerWidth * 0.48));
          setRightWidth(Math.min(maxRight, Math.max(260, startRight + (startX - ev.clientX))));
        } else {
          const maxBottom = Math.min(500, Math.floor(window.innerHeight * 0.62));
          setBottomHeight(Math.min(maxBottom, Math.max(105, startBottom + (startY - ev.clientY))));
        }
      };

      const handleMouseUp = () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        setResizingPanel(null);
      };

      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    },
    [leftWidth, rightWidth, bottomHeight, showBottom]
  );

  const TOUR_STEPS: GuidedTourStep[] = [
    {
      id: "cmd-center",
      targetId: "topbar-modes",
      badge: "Core IDE · Command Bar",
      title: "Onyx-1 Command Bar, Mode Switcher & Live Telemetry",
      description:
        "Switch seamlessly between Code IDE, Token Studio, and Deploy & Run modes. Monitor live Onyx-1 block height, run 1-click Static Checks (real 'gno test' runs in GitHub CI), or toggle panels cleanly.",
      highlights: [
        "Real-time Onyx-1 RPC status & bottom telemetry bar (Zero Web2 DB)",
        "Resizable panels & Quick Mode Switcher built for rapid Gno development",
      ],
    },
    {
      id: "web3-auth",
      targetId: "topbar-wallet",
      badge: "Web3 Auth · Plans & Quotas",
      title: "Non-Custodial Adena Auth, Faucet & On-Chain Plan Upgrades",
      description:
        "Sign in strictly with Adena SECp256k1 cryptographic challenge signatures (no email/passwords). Upgrade Free -> Pro -> Ultra tiers via verified Onyx-1 /bank.MsgSend transfers.",
      highlights: [
        "1-click Free GNOT testnet faucet shortcut + live balance polling",
        "Server-signed cookies & Upstash Redis atomic quota guard against replay attacks",
      ],
    },
    {
      id: "workspace-files",
      targetId: "left-drawer",
      badge: "Workspace · Explorer",
      title: "Multi-File Gno v0.9 Workspace & Per-Wallet Isolation",
      description:
        "Organize custom realms, _test.gno suites, and gnomod.toml inside a persistent IDE file tree isolated per connected Adena address.",
      highlights: [
        "Preloaded with live realmforge.gno contract, unit tests & sample realms",
        "Create folders/files, download .gno files, or reset workspace cleanly",
      ],
    },
    {
      id: "ide-editor",
      targetId: "code-editor",
      badge: "IDE · Monaco Editor",
      title: "Monaco Code Editor & 1-Click Quick Action Dock",
      description:
        "Edit multi-tab Gno smart contracts with syntax highlighting, live line stats, and an instant bottom dock for Edit, Explain, Audit, Optimize, Test Gen, and Deploy.",
      highlights: [
        "Multi-tab Gno v0.9 editor wired directly to AI & deployment pipelines",
        "Instant one-click jump to Optimize Gas, Security Audit, or Onyx-1 Deploy",
      ],
    },
    {
      id: "security-audit",
      targetId: "left-drawer",
      badge: "Security · Audit Registry",
      title: "Determinism Security Audit & On-Chain SHA-256 Stamping",
      description:
        "Zero-cost offline determinism scanner detects math/rand, time.Now(), and overflow hazards, plus optional Gemini deep audit and immutable PublishAuditAttested() stamps.",
      highlights: [
        "Instant local score + HMAC provenance signature without spending AI credits",
        "Stamp verifiable SHA-256 audit certificates permanently onto Onyx-1",
      ],
    },
    {
      id: "gas-optimizer",
      targetId: "left-drawer",
      badge: "Performance · Optimizer",
      title: "AI Contract Optimizer (Gas, Storage & GnoVM Efficiency)",
      description:
        "Profiles storage & memory bottlenecks: detects map[k]v vs avl.Tree, loop += vs strings.Builder, ufmt.Sprintf in loops, and delivers a 1-click AI code patch.",
      highlights: [
        "Instant free Static Pattern Score (0-100) + Maintainability Grade (A-D)",
        "Optional RealmAI deep pass (-300 cr) validates & re-audits changes automatically",
      ],
    },
    {
      id: "token-studio",
      targetId: "left-drawer",
      badge: "Tokens · GRC20 Studio",
      title: "No-Code GRC20 Token Launcher & Standalone Generator",
      description:
        "Launch custom GRC20 tokens with built-in faucets through the live grc20factory realm, test faucet drips, check live symbol collisions, or generate standalone .gno code.",
      highlights: [
        "Deploys custom GRC20 + Faucet in 1 Adena /vm.m_call transaction",
        "Or scaffold standalone custom-owned GRC20 contracts straight into the IDE",
      ],
    },
    {
      id: "chain-explorer",
      targetId: "left-drawer",
      badge: "ABCI · Chain Explorer",
      title: "Live Onyx-1 ABCI Explorer, vm/qeval & Render Preview",
      description:
        "Query any deployed gno.land package directly over Tendermint ABCI (vm/qfile, vm/qfuncs, vm/qrender), run read-only vm/qeval expressions, and import files locally.",
      highlights: [
        "Inspect remote .gno source & ABI without wallet prompts or gas costs",
        "Live Markdown output from vm/qrender streams straight into the bottom terminal",
      ],
    },
    {
      id: "deploy-runner",
      targetId: "left-drawer",
      badge: "Deploy · ABI Runner",
      title: "1-Click /vm.m_addpkg Deployer & Dynamic Function Runner",
      description:
        "Deploy the Core Registry or your active .gno file to Onyx-1 with auto-incrementing _v2 -> _v3 package versioning, then invoke any exported function live.",
      highlights: [
        "Smart duplicate-path protection auto-loads live ABI if package exists on-chain",
        "Auto-generated argument forms & ugnot attach support for every exported function",
      ],
    },
    {
      id: "intel-verify",
      targetId: "bottom-terminal",
      badge: "Deployment Intel · 1/3",
      title: "On-Chain Source SHA-256 Verification (vm/qfile Parity)",
      description:
        "Compares your local editor SHA-256 byte-for-byte against live Onyx-1 source code (normalizing versioned package headers) to prove cryptographic parity & ABI telemetry.",
      highlights: [
        "Displays On-Chain Source Verified / Verified Body Match status badge live",
        "Auto-loads all exported GnoVM entrypoints & direct Gnoweb link for verification",
      ],
    },
    {
      id: "intel-tx",
      targetId: "bottom-terminal",
      badge: "Deployment Intel · 2/3",
      title: "Live /tx Protobuf Event & Gas Efficiency Decoder",
      description:
        "Queries Tendermint /tx RPC directly on Onyx-1 and decodes TM2 protobuf /vm.m_addpkg, /vm.m_call, and /bank.MsgSend messages, signers, memos, and gas ratios.",
      highlights: [
        "Calculates real Gas Used vs Gas Wanted efficiency %, fees & Bech32 signers",
        "Includes 1-click chips for your recent vault transactions & live realmforge_v803 TX",
      ],
    },
    {
      id: "intel-timeline",
      targetId: "bottom-terminal",
      badge: "Deployment Intel · 3/3",
      title: "Visual Audit Revision Timeline & Certificate Export",
      description:
        "Calls GetAuditHistoryPage() & GetAuditCountForTarget() on Onyx-1 to chart Rev 1 -> Rev N audit score progression and export verifiable JSON/Markdown certificates.",
      highlights: [
        "Supports paginated revision history + backward-compatible GetRegistryJSON fallback",
        "1-click downloadable JSON & Markdown Audit Certificates per revision",
      ],
    },
    {
      id: "wallet-vault",
      targetId: "left-drawer",
      badge: "Vault · Portfolio & Security",
      title: "Per-Wallet Vault, Onyx-1 Portfolio Sync & Credit Ledger",
      description:
        "Every connected wallet gets an isolated local Vault (TX logs, deployed realms, AI chat sessions, credit history) plus full JSON backup export/import.",
      highlights: [
        "On-chain Portfolio scanner checks GNOT balance & deployed realms",
        "Strict anti-replay Upstash Redis locks & automatic refunds on offline AI",
      ],
    },
    {
      id: "ai-copilot",
      targetId: "right-ai-panel",
      badge: "RealmAI · Copilot",
      title: "Context-Aware RealmAI Chat, Session Memory & _test.gno Gen",
      description:
        "Chat with RealmAI grounded in your active editor file, generate Gno v0.9 unit test suites, keep multi-chat history per wallet, and apply AI patches in 1 click.",
      highlights: [
        "Reads open contract context and obeys strict Gno v0.9 standard library rules",
        "Supports Apply to Editor or Save as New File straight into your workspace",
      ],
    },
  ];

  const applyTourStepNavigation = (idx: number) => {
    const bounded = Math.max(0, Math.min(TOUR_STEPS.length - 1, idx));
    const step = TOUR_STEPS[bounded];
    setTourStep(bounded);
    setShowLoginModal(false);
    setShowPlanModal(false);

    if (step.id === "cmd-center" || step.id === "web3-auth" || step.id === "workspace-files" || step.id === "ide-editor") {
      setActiveTab("files");
      setShowLeft(true);
      setShowBottom(true);
      setBottomSubTab("logs");
    } else if (step.id === "security-audit") {
      setActiveTab("audit");
      setShowLeft(true);
      if (!staticAudit && activeFile) {
        void runStaticGnoAudit(activeFile.content, activeFile.name).then(setStaticAudit);
      }
    } else if (step.id === "gas-optimizer") {
      setActiveTab("optimize");
      setShowLeft(true);
      if (activeFile) {
        setStaticOpt(analyzeGnoGasAndStorage(activeFile.content));
      }
    } else if (step.id === "token-studio") {
      setActiveTab("token");
      setShowLeft(true);
      if (!factoryRenderText) {
        void fetchGnoRender(DEFAULT_FACTORY_REALM).then(setFactoryRenderText).catch(() => {});
      }
    } else if (step.id === "chain-explorer") {
      setActiveTab("explore");
      setShowLeft(true);
      setShowBottom(true);
      setBottomSubTab("render");
      if (!inspection && !inspectLoading) {
        void handleRunInspect(registryRealm || DEFAULT_REGISTRY_REALM);
      }
    } else if (step.id === "deploy-runner") {
      setActiveTab("deploy");
      setShowLeft(true);
      setShowBottom(true);
      setBottomSubTab("logs");
    } else if (step.id === "intel-verify") {
      setActiveTab("deploy");
      setShowLeft(true);
      setShowBottom(true);
      setBottomSubTab("intel");
      setIntelSection("verify");
      setBottomHeight((h) => Math.max(h, 300));
    } else if (step.id === "intel-tx") {
      setActiveTab("deploy");
      setShowLeft(true);
      setShowBottom(true);
      setBottomSubTab("intel");
      setIntelSection("tx");
      setBottomHeight((h) => Math.max(h, 300));
    } else if (step.id === "intel-timeline") {
      setActiveTab("deploy");
      setShowLeft(true);
      setShowBottom(true);
      setBottomSubTab("intel");
      setIntelSection("timeline");
      setBottomHeight((h) => Math.max(h, 300));
    } else if (step.id === "wallet-vault") {
      setActiveTab("history");
      setShowLeft(true);
    } else if (step.id === "ai-copilot") {
      setShowRight(true);
    }
  };

  const handleStartTour = () => {
    setTourOpen(true);
    applyTourStepNavigation(0);
    appendLog("info", "Started Full 14-Step System Tour (Next/Prev, Auto-Play, or Arrow keys to explore every module).");
  };

  const handleSelectTab = (tab: RailTab) => {
    if (showLeft && activeTab === tab) {
      setShowLeft(false);
    } else {
      setActiveTab(tab);
      setShowLeft(true);
      if (tab === "optimize" && activeFile) {
        setStaticOpt(analyzeGnoGasAndStorage(activeFile.content));
      }
      if (tab === "token") {
        void fetchGnoRender(DEFAULT_FACTORY_REALM).then(setFactoryRenderText).catch(() => {});
        void fetchGnoRender(registryRealm || DEFAULT_REGISTRY_REALM)
          .then(setRegistryRenderText)
          .catch(() => {});
      }
    }
  };

  const handleSelectFile = (id: string) => {
    setActiveFileId(id);
    if (!openTabIds.includes(id)) {
      setOpenTabIds((prev) => [...prev, id]);
    }
  };

  const handleCloseTab = (id: string) => {
    setOpenTabIds((prev) => {
      const next = prev.filter((x) => x !== id);
      if (activeFileId === id && next.length > 0) {
        setActiveFileId(next[next.length - 1]);
      }
      return next;
    });
  };

  const handleUpdateCode = (id: string, nextContent: string) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, content: nextContent } : f)));
  };

  const handleCreateFileInFolder = (folderPath: string, rawName: string) => {
    const cleanName = rawName.trim();
    const hasExt = /\.(gno|toml|md|txt)$/i.test(cleanName);
    const fileName = hasExt ? cleanName : `${cleanName}.gno`;
    const cleanFolder = folderPath.replace(/^\/+|\/+$/g, "");
    const fullPath = cleanFolder ? `${cleanFolder}/${fileName}` : fileName;
    const pkg = fileName.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_]/gi, "_").toLowerCase() || "custom";
    const newId = `custom-${Date.now()}`;
    const lang: WorkspaceFile["language"] = fileName.endsWith(".toml")
      ? "toml"
      : fileName.endsWith(".md")
      ? "markdown"
      : "go";

    const starterContent =
      lang === "toml"
        ? `module = "gno.land/r/${walletAddress || "g18x79f550x9vsdglt4ujmkczunnknl0f8hwgadp"}/${cleanFolder.split("/").pop() || "custom"}"\ngno = "0.9"\n`
        : lang === "markdown"
        ? `# ${fileName}\n\nDocument your Gno.land contract notes here.\n`
        : `package ${pkg}\n\nimport (\n\t"gno.land/p/nt/ufmt/v0"\n)\n\nfunc Greet(cur realm, name string) string {\n\tcaller := cur.Previous().Address()\n\treturn ufmt.Sprintf("Hello %s from %s!", name, caller.String())\n}\n\nfunc Render(path string) string {\n\treturn "# ${pkg} Realm\\nDeployed via RealmForge AI."\n}\n`;

    const newFile: WorkspaceFile = {
      id: newId,
      path: fullPath,
      name: fileName,
      folder: cleanFolder,
      language: lang,
      content: starterContent,
    };

    if (cleanFolder) {
      setCustomFolders((prev) => (prev.includes(cleanFolder) ? prev : [...prev, cleanFolder]));
    }
    setFiles((prev) => [...prev, newFile]);
    handleSelectFile(newId);
    appendLog("info", `Created workspace file ${fullPath}.`);
  };

  const handleCreateFolder = (folderPath: string) => {
    const clean = folderPath.replace(/^\/+|\/+$/g, "");
    if (!clean) return;
    setCustomFolders((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    appendLog("info", `Created folder ${clean}/`);
  };

  const handleRenameFile = (id: string, rawNewName: string) => {
    const clean = rawNewName.trim();
    if (!clean) return;
    setFiles((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const lang: WorkspaceFile["language"] = clean.endsWith(".toml")
          ? "toml"
          : clean.endsWith(".md")
          ? "markdown"
          : "go";
        return {
          ...f,
          name: clean,
          path: f.folder ? `${f.folder}/${clean}` : clean,
          language: lang,
        };
      })
    );
  };

  const handleDeleteFile = (id: string) => {
    setFiles((prev) => {
      if (prev.length <= 1) return prev;
      const remaining = prev.filter((f) => f.id !== id);
      if (activeFileId === id && remaining.length > 0) {
        setActiveFileId(remaining[0].id);
      }
      return remaining;
    });
    setOpenTabIds((prev) => prev.filter((x) => x !== id));
  };

  const handleDeleteFolder = (folderPath: string) => {
    const clean = folderPath.replace(/^\/+|\/+$/g, "");
    const prefix = `${clean}/`;
    setCustomFolders((prev) => prev.filter((d) => d !== clean && !d.startsWith(prefix)));
    setFiles((prev) => {
      const remaining = prev.filter((f) => f.folder !== clean && !f.folder.startsWith(prefix));
      if (remaining.length === 0) return prev;
      if (!remaining.some((f) => f.id === activeFileId)) {
        setActiveFileId(remaining[0].id);
      }
      setOpenTabIds((tabs) => tabs.filter((t) => remaining.some((r) => r.id === t)));
      return remaining;
    });
  };

  const handleResetWorkspace = () => {
    setFiles(INITIAL_WORKSPACE_FILES);
    setCustomFolders(["realms", "realms/realmforge", "realms/escrow", "realms/voting", "tokens", "tests"]);
    setOpenTabIds(["realmforge-realm", "lanka-coin"]);
    setActiveFileId("realmforge-realm");
    appendLog("info", "Reset workspace to default RealmForge structure.");
  };

  const handleDownloadActiveFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = activeFile.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const draftSnapshotRef = React.useRef({
    planTier,
    aiCredits,
    creditBudget,
    creditHistory,
    files,
    customFolders,
    openTabIds,
    activeFileId,
    registryRealm,
    messages,
    chatSessions,
    activeChatId,
  });
  draftSnapshotRef.current = {
    planTier,
    aiCredits,
    creditBudget,
    creditHistory,
    files,
    customFolders,
    openTabIds,
    activeFileId,
    registryRealm,
    messages,
    chatSessions,
    activeChatId,
  };

  const buildCurrentVaultSnapshot = (addr: string): WalletVaultData => ({
    version: 1,
    walletAddress: addr,
    updatedAt: Date.now(),
    planTier,
    aiCredits,
    creditBudget,
    creditHistory,
    files,
    customFolders,
    openTabIds,
    activeFileId,
    registryRealm,
    messages,
    chatSessions,
    activeChatId,
    activities,
  });

  const applyVaultState = React.useCallback((v: WalletVaultData) => {
    setFiles(v.files);
    setCustomFolders(v.customFolders);
    setOpenTabIds(v.openTabIds.length > 0 ? v.openTabIds : v.files.slice(0, 2).map((f) => f.id));
    setActiveFileId(v.activeFileId || v.files[0]?.id || "");
    setRegistryRealm(v.registryRealm);
    const sessions = Array.isArray(v.chatSessions) ? v.chatSessions : [];
    setChatSessions(sessions);
    setActiveChatId(v.activeChatId !== undefined ? v.activeChatId : sessions[0]?.id || null);
    setActivities(v.activities);
    setPlanTier(v.planTier || "free");
    const nextCredits = typeof v.aiCredits === "number" ? v.aiCredits : DEFAULT_FREE_CREDITS;
    const nextBudget =
      typeof v.creditBudget === "number" && v.creditBudget >= nextCredits
        ? v.creditBudget
        : Math.max(DEFAULT_FREE_CREDITS, nextCredits);
    setAiCredits(nextCredits);
    setCreditBudget(nextBudget);
    setCreditHistory(Array.isArray(v.creditHistory) ? v.creditHistory : []);
  }, []);

  const upsertPortfolioTokenSnapshot = React.useCallback(
    (entry: {
      addr: string;
      name: string;
      symbol: string;
      decimals: number;
      supplyRaw: string;
      faucetRaw: string;
      balanceRaw: string;
      sourceRealm: string;
    }) => {
      setPortfolio((prev) => {
        const base: OnChainPortfolio = prev || {
          tokens: [],
          audits: [],
          discoveredRegistryPaths: [],
          syncedAt: Date.now(),
        };
        const cleanSym = entry.symbol.toUpperCase();
        const filtered = base.tokens.filter(
          (t) => !(t.symbol.toUpperCase() === cleanSym && t.sourceRealm === entry.sourceRealm)
        );
        return {
          ...base,
          syncedAt: Date.now(),
          tokens: [
            {
              name: entry.name,
              symbol: cleanSym,
              decimals: entry.decimals,
              supplyRaw: entry.supplyRaw,
              faucetRaw: entry.faucetRaw,
              faucetHits: 0,
              creator: entry.addr,
              sourceRealm: entry.sourceRealm,
              createdAt: Math.floor(Date.now() / 1000),
              balanceRaw: entry.balanceRaw,
            },
            ...filtered,
          ],
        };
      });
    },
    []
  );

  // Wallet handlers
  const handleRefreshWallet = React.useCallback(
    async (addrOverride?: string, netOverride?: GnoNetworkId) => {
      const addr = addrOverride || walletAddress;
      if (!addr) return;
      const targetNet = netOverride ?? activeNetworkRef.current;
      setWalletLoading(true);
      try {
        const bal = await fetchGnoBalance(addr, targetNet);
        setWalletGnot(bal.gnotFormatted);
        try {
          localStorage.setItem("realmforge_last_wallet_gnot", bal.gnotFormatted);
        } catch {
          // ignore storage errors
        }
        appendLog("info", `Synced ${targetNet} balance for ${addr}: ${bal.gnotFormatted} GNOT.`);
      } catch (err: unknown) {
        appendLog("warn", `Balance refresh warning: ${getErrorMessage(err)}`);
      } finally {
        setWalletLoading(false);
      }
    },
    [walletAddress, appendLog]
  );

  const handleSwitchNetwork = React.useCallback(
    async (nextNet: GnoNetworkId) => {
      if (nextNet === activeNetworkRef.current) return;
      activeNetworkRef.current = nextNet;
      setActiveClientNetwork(nextNet);
      setActiveNetwork(nextNet);
      const netCfg = GNO_NETWORKS[nextNet];
      setChainNetwork(nextNet);
      setBlockHeight("0");
      setRegistryRealm(netCfg.registryRealm);
      setCoreRealmDeployed(false);
      setInspection(null);
      setRegistryRenderText("");
      appendLog("info", `Switching IDE & Adena RPC to ${netCfg.label} (${nextNet})...`);

      if (isAdenaInstalled()) {
        void switchAdenaNetwork(nextNet);
      }

      fetchGnoChainStatus(nextNet)
        .then((s) => {
          setChainNetwork(s.network || nextNet);
          setBlockHeight(s.latestBlockHeight);
          appendLog(
            "success",
            `Connected to ${s.network || nextNet} (${netCfg.label}) @ Block #${Number(
              s.latestBlockHeight
            ).toLocaleString()}.`
          );
        })
        .catch((err) => appendLog("warn", `${nextNet} RPC status skipped: ${getErrorMessage(err)}`));

      fetchGnoRender(DEFAULT_FACTORY_REALM, nextNet)
        .then((md) => {
          setFactoryRenderText(md);
          setRenderedMarkdown(md);
          setRenderedTitle(DEFAULT_FACTORY_REALM);
        })
        .catch(() => {});

      const addrReg = walletAddress ? `gno.land/r/${walletAddress}/realmforge` : netCfg.registryRealm;
      inspectGnoRealm(netCfg.registryRealm, nextNet)
        .then((insp) => {
          if (insp.files?.length) {
            setCoreRealmDeployed(true);
            setInspection(insp);
            setInspectPath(netCfg.registryRealm);
            void fetchGnoRender(netCfg.registryRealm, nextNet)
              .then(setRegistryRenderText)
              .catch(() => {});
          }
        })
        .catch(() => {
          if (addrReg !== netCfg.registryRealm) {
            setRegistryRealm(addrReg);
          }
          setCoreRealmDeployed(false);
        });

      if (walletAddress) {
        void handleRefreshWallet(walletAddress, nextNet);
        void refreshPortfolio(walletAddress, [netCfg.registryRealm], nextNet);
      }
    },
    [appendLog, walletAddress, handleRefreshWallet, refreshPortfolio]
  );

  const activateWalletSession = React.useCallback(
    async (addr: string, localBal: string) => {
      try {
        localStorage.setItem("realmforge_last_wallet", addr);
      } catch {
        // ignore storage errors
      }

      const defaultNetReg = GNO_NETWORKS[activeNetworkRef.current].registryRealm;
      const existingVault = loadWalletVault(addr);
      if (existingVault) {
        loadedWalletRef.current = addr;
        const vaultReg =
          activeNetworkRef.current === "gnoland-1"
            ? defaultNetReg
            : existingVault.registryRealm?.trim() || defaultNetReg;
        applyVaultState({
          ...existingVault,
          registryRealm: vaultReg,
        });
        appendLog(
          "info",
          `Restored Wallet Vault for ${addr.slice(0, 6)}…${addr.slice(-4)} (${existingVault.activities.length} tx logs, ${existingVault.messages.length} AI msgs).`
        );
        await fetch("/api/credits/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "status", walletAddress: addr }),
        }).catch(() => null);
      } else {
        const snap = draftSnapshotRef.current;
        const targetReg =
          activeNetworkRef.current === "gnoland-1"
            ? defaultNetReg
            : snap.registryRealm?.trim() || defaultNetReg;
        const initialVault: WalletVaultData = {
          version: 1,
          walletAddress: addr,
          updatedAt: Date.now(),
          planTier: snap.planTier,
          aiCredits: snap.aiCredits,
          creditBudget: snap.creditBudget,
          creditHistory: snap.creditHistory,
          files: snap.files,
          customFolders: snap.customFolders,
          openTabIds: snap.openTabIds,
          activeFileId: snap.activeFileId,
          registryRealm: targetReg,
          messages: snap.messages,
          chatSessions: snap.chatSessions,
          activeChatId: snap.activeChatId,
          activities: [],
        };
        saveWalletVault(initialVault);
        loadedWalletRef.current = addr;
        setRegistryRealm(targetReg);
        setActivities([]);
      }

      setWalletAddress(addr);
      setWalletGnot(localBal);
      try {
        localStorage.setItem("realmforge_last_wallet_gnot", localBal);
      } catch {
        // ignore storage errors
      }
      await handleRefreshWallet(addr);

      const personalCore = `gno.land/r/${addr}/realmforge`;
      const netDefault = GNO_NETWORKS[activeNetworkRef.current].registryRealm;
      const candidateReg =
        activeNetworkRef.current === "gnoland-1"
          ? personalCore
          : existingVault?.registryRealm?.trim() || personalCore;
      inspectGnoRealm(candidateReg, activeNetworkRef.current)
        .then((insp) => {
          if (insp.files?.length > 0) {
            setCoreRealmDeployed(true);
            setRegistryRealm(candidateReg);
            setInspection(insp);
            setInspectPath(candidateReg);
            void refreshPortfolio(addr, [candidateReg]);
            return;
          }
          throw new Error("Empty candidate registry");
        })
        .catch(() => {
          setRegistryRealm(netDefault);
          setInspectPath(netDefault);
          inspectGnoRealm(netDefault, activeNetworkRef.current)
            .then((sharedInsp) => {
              if (sharedInsp.files?.length > 0) {
                setCoreRealmDeployed(true);
                setInspection(sharedInsp);
              }
            })
            .catch(() => setCoreRealmDeployed(false));
          void refreshPortfolio(addr, [netDefault]);
        });
    },
    [appendLog, applyVaultState, handleRefreshWallet, refreshPortfolio]
  );

  const sessionBootAttemptedRef = React.useRef(false);

  // Persistent Web3 session restore on reload — never auto-logs out if Adena idle-locked or injects late
  React.useEffect(() => {
    if (sessionBootAttemptedRef.current) return;
    sessionBootAttemptedRef.current = true;

    let lastAddr = "";
    let cachedBal = "0.00";
    try {
      lastAddr =
        localStorage.getItem("realmforge_last_wallet") ||
        localStorage.getItem("gnoforge_last_wallet") ||
        "";
      cachedBal =
        localStorage.getItem("realmforge_last_wallet_gnot") ||
        localStorage.getItem("gnoforge_last_wallet_gnot") ||
        "0.00";
    } catch {
      lastAddr = "";
    }
    if (!lastAddr) return;

    void activateWalletSession(lastAddr, cachedBal);

    let cancelled = false;
    const syncWithAdenaExtension = async (delayMs: number) => {
      await new Promise((r) => setTimeout(r, delayMs));
      if (cancelled) return false;
      const acc = await tryGetSilentAdenaAccount(2000);
      if (cancelled || !acc?.address) return false;
      if (acc.address !== loadedWalletRef.current) {
        const bal = formatGnot(parseUgnotFromCoins(acc.coins));
        await activateWalletSession(acc.address, bal);
      }
      return true;
    };

    void (async () => {
      const ok = await syncWithAdenaExtension(350);
      if (!ok && !cancelled) {
        await syncWithAdenaExtension(1200);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activateWalletSession]);

  const authenticateWalletChallenge = async (params: {
    address: string;
    coinsStr?: string;
    accountNumber?: unknown;
    sequence?: unknown;
  }): Promise<{ ok: boolean; error?: string }> => {
    try {
      const chRes = await fetch(`/api/auth/wallet?address=${encodeURIComponent(params.address)}`, {
        cache: "no-store",
      });
      if (!chRes.ok) {
        const chErr = await chRes.json().catch(() => ({}));
        return {
          ok: false,
          error:
            (chErr as { error?: string }).error ||
            `Failed to issue wallet challenge (HTTP ${chRes.status}).`,
        };
      }
      const ch = (await chRes.json()) as { nonce?: string; message?: string };
      if (!ch.nonce || !ch.message) {
        return { ok: false, error: "Server returned an incomplete wallet challenge." };
      }
      const signResult = await signWalletChallengeDetailed(
        params.address,
        ch.message,
        parseUgnotFromCoins(params.coinsStr || "0ugnot")
      );
      if (!signResult.proof) {
        return {
          ok: false,
          error:
            signResult.error ||
            "Adena signature challenge was cancelled or did not open.",
        };
      }
      const proof = signResult.proof;
      const authBody =
        proof.kind === "arbitrary"
          ? {
              address: params.address,
              nonce: ch.nonce,
              arbitraryProof: proof.arbitraryProof,
            }
          : {
              address: params.address,
              nonce: ch.nonce,
              encodedTransaction: proof.encodedTransaction,
              chainId: chainNetwork || activeNetworkRef.current,
              accountNumber: String(params.accountNumber ?? "0"),
              sequence: String(params.sequence ?? "0"),
            };
      const authRes = await fetch("/api/auth/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(authBody),
      });
      if (authRes.ok) {
        appendLog(
          "success",
          "Cryptographic wallet ownership session authenticated (secp256k1 + nonce)."
        );
        return { ok: true };
      }
      const authErr = await authRes.json().catch(() => ({}));
      return {
        ok: false,
        error:
          (authErr as { error?: string }).error ||
          `Wallet signature verification failed (HTTP ${authRes.status}).`,
      };
    } catch (err: unknown) {
      return {
        ok: false,
        error: getErrorMessage(err) || "Wallet authentication error.",
      };
    }
  };

  const handleConnectWallet = async () => {
    if (!isAdenaInstalled()) {
      appendLog("warn", "Adena Wallet extension not found in this browser. Opening https://adena.app (or open RealmForge in Chrome if Adena is installed there).");
      window.open("https://adena.app", "_blank");
      return;
    }
    setWalletLoading(true);
    try {
      const acc = await connectAdenaWallet(activeNetworkRef.current);
      const localBal = formatGnot(parseUgnotFromCoins(acc.coins));
      appendLog("success", `Adena connected: ${acc.address} (${localBal} GNOT)`);
      await activateWalletSession(acc.address, localBal);
      const authRes = await authenticateWalletChallenge({
        address: acc.address,
        coinsStr: acc.coins,
        accountNumber: acc.accountNumber,
        sequence: acc.sequence,
      });
      if (!authRes.ok && authRes.error) {
        appendLog("warn", `Wallet session challenge skipped: ${authRes.error}`);
      }
    } catch (err: unknown) {
      appendLog("error", `Adena connect error: ${getErrorMessage(err)}`);
    } finally {
      setWalletLoading(false);
    }
  };

  const handleDisconnectWallet = () => {
    if (walletAddress && loadedWalletRef.current === walletAddress) {
      saveWalletVault(buildCurrentVaultSnapshot(walletAddress));
    }
    loadedWalletRef.current = null;
    void fetch("/api/auth/wallet", { method: "DELETE" }).catch(() => {});
    try {
      localStorage.removeItem("realmforge_last_wallet");
      localStorage.removeItem("realmforge_last_wallet_gnot");
      localStorage.removeItem("gnoforge_last_wallet");
      localStorage.removeItem("gnoforge_last_wallet_gnot");
    } catch {
      // ignore storage errors
    }
    setWalletAddress(null);
    setWalletGnot("0.00");
    setPortfolio(null);
    setActivities([]);
    setChatSessions([]);
    setActiveChatId(null);
    setRegistryRealm(GNO_NETWORKS[activeNetworkRef.current].registryRealm);
    setPlanTier("free");
    setAiCredits(DEFAULT_FREE_CREDITS);
    setCreditBudget(DEFAULT_FREE_CREDITS);
    setCreditHistory([]);
    setFiles(INITIAL_WORKSPACE_FILES);
    setCustomFolders(["realms", "realms/realmforge", "realms/escrow", "realms/voting", "tokens", "tests"]);
    setOpenTabIds(["realmforge-realm", "lanka-coin"]);
    setActiveFileId("realmforge-realm");
    appendLog("info", "Disconnected Adena Wallet & locked per-wallet Vault.");
  };

  const handleExportVault = () => {
    if (!walletAddress) return;
    const payload = buildCurrentVaultSnapshot(walletAddress);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `realmforge-vault-${walletAddress.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    appendLog("success", `Exported portable Wallet Vault backup (${activities.length} tx logs, ${messages.length} AI messages).`);
  };

  const handleImportVaultFile = (file: File) => {
    if (!walletAddress) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseImportedWalletVault(String(reader.result || ""), walletAddress);
        saveWalletVault(imported);
        applyVaultState(imported);
        appendLog("success", `Imported Wallet Vault (${imported.activities.length} tx logs, ${imported.messages.length} AI chats).`);
      } catch (err: unknown) {
        appendLog("error", `Vault import failed: ${getErrorMessage(err)}`);
      }
    };
    reader.readAsText(file);
  };

  // Explorer & ABI inspect
  const handleRunInspect = async (pathOverride?: string) => {
    const target = (pathOverride || inspectPath).trim();
    if (!target) return;
    if (activeTab === "history") {
      setActiveTab("explore");
    }
    setInspectPath(target);
    setInspectLoading(true);
    appendLog("info", `Querying ${activeNetwork} ABCI (vm/qfile, vm/qfuncs, vm/qrender) for ${target}...`);
    try {
      const data = await inspectGnoRealm(target);
      setInspection(data);
      setRenderedTitle(data.realmPath);
      setRenderedMarkdown(data.rendered || "(Realm has no Render output)");
      appendLog(
        "success",
        `Loaded ${data.files.length} file(s) & ${data.funcs.length} function signatures from ${data.realmPath}.`
      );
    } catch (err: unknown) {
      appendLog("error", `Inspection failed: ${getErrorMessage(err)}`);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleImportRemoteFile = async (fileName: string, realmPath: string) => {
    try {
      const content = await fetchGnoFileContent(`${realmPath}/${fileName}`);
      const id = `remote-${realmPath.replace(/\//g, "-")}-${fileName}`;
      const existing = files.find((f) => f.id === id);
      if (existing) {
        handleUpdateCode(id, content);
        handleSelectFile(id);
      } else {
        const newFile: WorkspaceFile = {
          id,
          path: `${realmPath}/${fileName}`,
          name: fileName,
          folder: realmPath,
          language: fileName.endsWith(".toml") ? "toml" : "go",
          content,
          pkgPath: realmPath,
        };
        setFiles((prev) => [newFile, ...prev]);
        handleSelectFile(id);
      }
      appendLog("success", `Imported ${fileName} straight from ${realmPath} on ${activeNetwork}.`);
    } catch (err: unknown) {
      appendLog("error", `Import failed: ${getErrorMessage(err)}`);
    }
  };

  const handleEvalExpression = async (pkgPath: string, expr: string): Promise<string> => {
    try {
      const result = await evaluateGnoExpression(pkgPath, expr);
      appendLog("success", `vm/qeval ${pkgPath}.${expr} → ${result || "(empty)"}`);
      return result || "(no output)";
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      appendLog("error", `vm/qeval error: ${msg}`);
      return `Error: ${msg}`;
    }
  };

  // Audits
  const handleRunStaticAudit = async () => {
    if (!activeFile) return;
    const report = await runStaticGnoAudit(activeFile.content, activeFile.name);
    setStaticAudit(report);
    setAiAuditResult(null);
    setActiveTab("audit");
    setShowLeft(true);
    appendLog(
      report.score >= 85 ? "success" : "warn",
      `Static Check (${activeFile.name}): ${report.score}/100 (${report.badge}) | ${report.sha256}`
    );
  };

  const recordCreditEvent = (
    action: CreditActionKind,
    label: string,
    delta: number,
    budgetDelta = 0,
    fileName?: string
  ) => {
    const cur = creditStateRef.current;
    const nextBudget = Math.max(DEFAULT_FREE_CREDITS, cur.budget + budgetDelta);
    const nextRemaining = Math.max(0, cur.remaining + delta);
    creditStateRef.current = { remaining: nextRemaining, budget: nextBudget };
    setAiCredits(nextRemaining);
    setCreditBudget(nextBudget);
    setCreditHistory((prev) => [
      {
        id: `cred-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        action,
        label,
        fileName,
        delta,
        balanceAfter: nextRemaining,
        budgetAfter: nextBudget,
        timestamp: Date.now(),
      },
      ...prev.slice(0, 119),
    ]);
  };

  const hasEnoughCredits = (mode: CreditSpendKind): boolean => {
    const cost = AI_CREDIT_COSTS[mode];
    if (creditStateRef.current.remaining < cost) {
      appendLog(
        "warn",
        `Insufficient RealmForge credits (${creditStateRef.current.remaining.toLocaleString()} left, need ${cost}). Open Account / Plan & Credits to boost!`
      );
      openPlanModal("plans");
      return false;
    }
    return true;
  };

  const consumeAiCredits = (
    mode: CreditSpendKind,
    label: string,
    fileName?: string
  ): boolean => {
    if (!hasEnoughCredits(mode)) return false;
    recordCreditEvent(mode, label, -AI_CREDIT_COSTS[mode], 0, fileName);
    return true;
  };

  const invokeAiJsonPass = async (
    mode: "audit" | "optimize",
    creditLabel: string,
    fileName: string,
    code: string
  ): Promise<Record<string, unknown> | null> => {
    if (!consumeAiCredits(mode, creditLabel, fileName)) return null;
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(walletAddress ? { "x-realmforge-wallet": walletAddress } : {}),
        },
        body: JSON.stringify({ mode, fileName, code }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(typeof data.error === "string" ? data.error : `HTTP ${res.status}`);
      }
      return data;
    } catch (err: unknown) {
      recordCreditEvent("boost", `Refund (${creditLabel} Failed)`, AI_CREDIT_COSTS[mode], 0, fileName);
      appendLog("error", `${creditLabel} error (credits refunded): ${getErrorMessage(err)}`);
      return null;
    }
  };

  const handleRunAiAudit = async () => {
    if (!activeFile) return;
    setAuditLoading(true);
    setActiveTab("audit");
    setShowLeft(true);
    const report = await runStaticGnoAudit(activeFile.content, activeFile.name);
    setStaticAudit(report);
    appendLog("info", `Running RealmAI deep security & determinism audit on ${activeFile.name}...`);
    try {
      const data = await invokeAiJsonPass("audit", "AI Security Audit", activeFile.name, activeFile.content);
      if (!data) return;
      const audit = data.audit as AiAuditResult | undefined;
      if (data.aiAvailable === false || !audit || typeof audit.score !== "number") {
        setAiAuditResult(null);
        recordCreditEvent("boost", "Refund (AI Audit Offline)", AI_CREDIT_COSTS.audit, 0, activeFile.name);
        appendLog(
          "warn",
          `${String(data.error || "Gemini AI Audit unavailable")} (credits refunded) — displaying genuine Static Score: ${report.score}/100.`
        );
      } else {
        setAiAuditResult(audit);
        appendLog(
          "success",
          `AI Audit completed (${String(data.provider || "gemini")}): AI Score ${audit.score}/100 · Static Score ${report.score}/100 — ${audit.summary}`
        );
      }
    } finally {
      setAuditLoading(false);
    }
  };

  const handleRunStaticOpt = async () => {
    if (!activeFile) return;
    const report = analyzeGnoGasAndStorage(activeFile.content);
    setStaticOpt(report);
    setAiOptResult(null);
    setActiveTab("optimize");
    setShowLeft(true);
    appendLog(
      report.efficiencyScore >= 85 ? "success" : "warn",
      `GnoVM Optimizer (${activeFile.name}): Efficiency ${report.efficiencyScore}/100 (Grade ${report.maintainabilityGrade}) · ${report.findings.length} finding(s)`
    );
  };

  const handleRunAiOptimize = async () => {
    if (!activeFile) return;
    setOptLoading(true);
    setActiveTab("optimize");
    setShowLeft(true);
    const report = analyzeGnoGasAndStorage(activeFile.content);
    setStaticOpt(report);
    appendLog("info", `Running RealmAI Gas, Storage & GnoVM Optimizer on ${activeFile.name}...`);
    try {
      const data = await invokeAiJsonPass("optimize", "AI GnoVM Optimizer", activeFile.name, activeFile.content);
      if (!data) return;
      const opt = data.optimization as AiOptimizationResult | undefined;
      if (data.aiAvailable === false || !opt || typeof opt.efficiencyScore !== "number") {
        setAiOptResult(null);
        recordCreditEvent("boost", "Refund (AI Optimizer Offline)", AI_CREDIT_COSTS.optimize, 0, activeFile.name);
        appendLog(
          "warn",
          `${String(data.error || "Gemini AI Optimizer unavailable")} (credits refunded) — displaying Static GnoVM Efficiency: ${report.efficiencyScore}/100.`
        );
      } else {
        setAiOptResult(opt);
        appendLog(
          "success",
          `AI Optimizer completed (${String(data.provider || "gemini")}): Score ${opt.efficiencyScore}/100 — ${opt.summary}`
        );
      }
    } finally {
      setOptLoading(false);
    }
  };

  const requireWalletOrConnect = async (throwOnError = false): Promise<string | null> => {
    if (!isAdenaInstalled()) {
      const msg = "Adena Wallet extension is not installed or disabled in this browser.";
      appendLog("warn", msg);
      if (throwOnError) throw new Error(msg);
      return null;
    }
    if (walletAddress) {
      // Check if Adena is unlocked; if Adena auto-locked while idle, prompt unlock cleanly before signing
      const silent = await tryGetSilentAdenaAccount(1500);
      if (silent?.address) {
        if (silent.address !== walletAddress) {
          const bal = formatGnot(parseUgnotFromCoins(silent.coins));
          await activateWalletSession(silent.address, bal);
          return silent.address;
        }
        return walletAddress;
      }
    }
    try {
      const acc = await connectAdenaWallet(activeNetworkRef.current);
      const localBal = formatGnot(parseUgnotFromCoins(acc.coins));
      await activateWalletSession(acc.address, localBal);
      return acc.address;
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      appendLog("error", `Wallet required: ${msg}`);
      if (throwOnError) throw new Error(msg);
      return null;
    }
  };

  const finalizeWalletTx = async (
    addr: string,
    entry: Omit<WalletActivityEntry, "id" | "timestamp">,
    extraRealms: string[] = []
  ) => {
    recordActivity(entry);
    await handleRefreshWallet(addr);
    void refreshPortfolio(addr, extraRealms);
  };

  const handleUpgradePlanOnChain = async (tierId: PlanTierId) => {
    const meta = PLAN_TIERS[tierId];
    if (tierId === "free" || meta.ugnotCost <= 0) {
      setPlanTier("free");
      setShowPlanModal(false);
      return;
    }
    setPlanModalError(null);
    if (activeNetworkRef.current === "gnoland-1") {
      setPlanModalError(
        "Paid GNOT credit passes run strictly on Onyx-1 Testnet. Switch top network to onyx-1 (or click Claim Free Hackathon Pass below) so your Mainnet GNOT is not spent."
      );
      return;
    }
    setPlanModalStep("Step 1/3: Connecting & unlocking Adena Wallet...");
    setUpgradingPlan(true);
    try {
      const addr = await requireWalletOrConnect(true);
      if (!addr) {
        throw new Error("Adena Wallet connection is required before checkout.");
      }

      setPlanModalStep("Checking authenticated wallet session & credit cap...");
      // Ensure cryptographic wallet auth session & check credit cap BEFORE sending funds
      const preStatusRes = await fetch("/api/credits/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "status", walletAddress: addr }),
      }).catch(() => null);
      let preStatus = preStatusRes ? await preStatusRes.json().catch(() => ({})) : {};
      if (!preStatus?.walletAuthenticated) {
        setPlanModalStep("Step 2/3: Waiting for free Adena wallet signature (approve in Adena)...");
        const silent = await tryGetSilentAdenaAccount(1500);
        const authed = await authenticateWalletChallenge({
          address: addr,
          coinsStr: silent?.coins,
          accountNumber: silent?.accountNumber,
          sequence: silent?.sequence,
        });
        if (!authed.ok) {
          throw new Error(
            authed.error ||
              "Cryptographic wallet authentication was cancelled. Approve the free Adena signature challenge before upgrading."
          );
        }
        const postAuthRes = await fetch("/api/credits/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "status", walletAddress: addr }),
        }).catch(() => null);
        preStatus = postAuthRes ? await postAuthRes.json().catch(() => ({})) : preStatus;
      }

      const currentServerBal = Number(preStatus?.serverRemaining ?? creditStateRef.current.remaining);
      if (currentServerBal + meta.credits > MAX_WALLET_CREDITS_CAP) {
        throw new Error(
          `Wallet credit cap (${MAX_WALLET_CREDITS_CAP.toLocaleString()}) would be exceeded (balance ${currentServerBal.toLocaleString()} + ${meta.credits.toLocaleString()}). Spend existing credits before purchasing another pass.`
        );
      }

      setPlanModalStep(
        `Step 3/3: Opening Adena Checkout (${meta.gnotCost} GNOT)... Click Confirm in Adena.`
      );
      appendLog(
        "info",
        `Sending ${meta.gnotCost} GNOT to Owner Treasury (${REALMFORGE_TREASURY_ADDRESS.slice(0, 8)}…${REALMFORGE_TREASURY_ADDRESS.slice(-5)}) via Adena...`
      );
      const { txHash } = await sendUgnotTransfer({
        fromAddress: addr,
        toAddress: REALMFORGE_TREASURY_ADDRESS,
        amountUgnot: meta.ugnotCost,
        memo: `RealmForge AI ${meta.name} Pass (+${meta.credits} Credits)`,
      });

      setPlanModalStep("Waiting for Onyx-1 block confirmation & crediting your Wallet Vault...");
      let verifyOk = false;
      let verifyData: {
        verified?: boolean;
        height?: string;
        serverRemaining?: number;
        error?: string;
      } = {};
      for (let attempt = 0; attempt < 3; attempt++) {
        const verifyRes = await fetch("/api/credits/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "onchain", tierId, txHash, walletAddress: addr }),
        });
        verifyData = await verifyRes.json().catch(() => ({}));
        if (verifyRes.ok && verifyData.verified) {
          verifyOk = true;
          break;
        }
        const errLower = typeof verifyData.error === "string" ? verifyData.error.toLowerCase() : "";
        if (
          (errLower.includes("not found") ||
            errLower.includes("could not find") ||
            errLower.includes("indexing") ||
            errLower.includes("internal error") ||
            errLower.includes("http 5")) &&
          attempt < 2
        ) {
          setPlanModalStep(
            `Waiting for Onyx-1 block finality (${attempt + 2}/3) for Tx ${txHash.slice(0, 10)}…`
          );
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        break;
      }

      if (!verifyOk) {
        throw new Error(
          `${verifyData.error || "On-chain payment verification failed."} (TxHash: ${txHash})`
        );
      }

      appendLog(
        "success",
        `Server verified Onyx-1 MsgSend @ Block #${verifyData.height || "latest"} (server balance: ${Number(
          verifyData.serverRemaining || 0
        ).toLocaleString()} credits).`
      );
      setPlanTier(tierId);
      recordCreditEvent("boost", `${meta.name} Pass (Adena ${meta.gnotCost} GNOT)`, meta.credits, meta.credits);
      await finalizeWalletTx(addr, {
        kind: "plan",
        title: `Upgraded to ${meta.name} Pass (+${(meta.credits / 1000).toFixed(0)}K Credits)`,
        subtitle: `Sent ${meta.gnotCost} GNOT → Treasury ${REALMFORGE_TREASURY_ADDRESS.slice(0, 8)}…${REALMFORGE_TREASURY_ADDRESS.slice(-5)}`,
        txHash,
      });
      appendLog("tx", `${meta.name} Pass activated on Onyx-1! TxHash: ${txHash}`, txHash);
      setPlanModalError(null);
      setUpgradeReceipt({
        tierId,
        tierName: meta.name,
        creditsAdded: meta.credits,
        newBalance: creditStateRef.current.remaining,
        newBudget: creditStateRef.current.budget,
        gnotPaid: meta.gnotCost,
        txHash,
      });
      setShowPlanModal(true);
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      setPlanModalError(msg);
      appendLog("error", `Plan upgrade failed: ${msg}`);
    } finally {
      setPlanModalStep(null);
      setUpgradingPlan(false);
    }
  };

  const handleClaimFreeBoost = async (tierId: PlanTierId) => {
    const meta = PLAN_TIERS[tierId];
    setPlanModalError(null);
    setPlanModalStep(`Activating free ${meta.name} Hackathon Pass...`);
    setUpgradingPlan(true);
    try {
      const verifyRes = await fetch("/api/credits/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "hackathon", tierId, walletAddress: walletAddress || "" }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok || !verifyData.verified) {
        const msg =
          verifyData.error ||
          "Hackathon Pass daily server quota reached. Switch to an Onyx-1 GNOT Boost!";
        setPlanModalError(msg);
        appendLog("warn", msg);
        return;
      }

      setPlanTier(tierId);
      recordCreditEvent("boost", `Hackathon Pass: ${meta.name}`, meta.credits, meta.credits);
      if (walletAddress) {
        recordActivity({
          kind: "plan",
          title: `Hackathon Pass: ${meta.name} (+${(meta.credits / 1000).toFixed(0)}K Credits)`,
          subtitle: "Instant Testnet Boost saved in Wallet Vault",
        });
      }
      appendLog("success", `Activated ${meta.name} Pass (+${meta.credits.toLocaleString()} RealmAI Credits)!`);
      setPlanModalError(null);
      setUpgradeReceipt({
        tierId,
        tierName: meta.name,
        creditsAdded: meta.credits,
        newBalance: creditStateRef.current.remaining,
        newBudget: creditStateRef.current.budget,
        gnotPaid: 0,
        isHackathonPass: true,
      });
      setShowPlanModal(true);
    } catch (err: unknown) {
      const msg = `Unable to claim Hackathon Pass: ${getErrorMessage(err)}`;
      setPlanModalError(msg);
      appendLog("warn", msg);
    } finally {
      setPlanModalStep(null);
      setUpgradingPlan(false);
    }
  };

  const handleStampAuditOnChain = async (stampUgnot: number) => {
    const addr = await requireWalletOrConnect();
    if (!addr || !activeFile) return;
    const report = staticAudit || (await runStaticGnoAudit(activeFile.content, activeFile.name));
    if (!isValidSha256Digest(report.sha256)) {
      appendLog("error", `Invalid source digest (${report.sha256}). Only genuine sha256 digests can be stamped on-chain.`);
      return;
    }
    const score = Number(aiAuditResult?.score ?? report.score);
    const badge = deriveSelfAttestedBadge(score);
    const summary = String(aiAuditResult?.summary || report.summary).slice(0, 220);
    const targetPath = activeFile.pkgPath || `gno.land/r/${addr}/${activeFile.name.replace(/\.gno$/, "")}`;
    const networkDefaultReg = GNO_NETWORKS[activeNetwork].registryRealm;
    const targetRegistry = registryRealm.trim() || networkDefaultReg;
    const reportHash =
      aiAuditResult?.reportHash && isValidSha256Digest(aiAuditResult.reportHash)
        ? aiAuditResult.reportHash
        : "";
    const engineLabel = aiAuditResult ? "gemini-2.5-flash+static-v3" : "realmforge-static-v3";

    setBusyAction("stamp-audit");
    try {
      let resolvedRegistry = targetRegistry;
      let regInspect: GnoRealmInspection | null = null;
      try {
        regInspect = await inspectGnoRealm(resolvedRegistry, activeNetwork);
      } catch {
        regInspect = null;
      }

      if (!regInspect?.funcs?.length && resolvedRegistry !== networkDefaultReg) {
        appendLog(
          "warn",
          `Registry ${resolvedRegistry} is not deployed on ${activeNetwork} yet — routing audit stamp to ${networkDefaultReg}.`
        );
        resolvedRegistry = networkDefaultReg;
        setRegistryRealm(networkDefaultReg);
        try {
          regInspect = await inspectGnoRealm(resolvedRegistry, activeNetwork);
        } catch {
          regInspect = null;
        }
      }

      if (!regInspect?.funcs?.length) {
        appendLog(
          "error",
          `Audit registry realm ${resolvedRegistry} was not found on ${activeNetwork}. Deploy a RealmForge core contract on ${activeNetwork} first.`
        );
        return;
      }

      setCoreRealmDeployed(true);
      const hasAttestedV3 = regInspect.funcs.some((f) => f.FuncName === "PublishAuditAttested");

      appendLog("info", `Requesting Adena signature to publish SHA-256 Audit Certificate to ${resolvedRegistry}...`);
      const { txHash } = await callGnoRealmFunction({
        caller: addr,
        pkgPath: resolvedRegistry,
        func: hasAttestedV3 ? "PublishAuditAttested" : "PublishAudit",
        args: hasAttestedV3
          ? [
              targetPath,
              report.sha256,
              reportHash,
              String(score),
              summary,
              engineLabel,
              aiAuditResult?.reportSig || "",
            ]
          : [targetPath, report.sha256, String(score), badge, summary],
        sendUgnot: stampUgnot,
        memo: `RealmForge Audit Stamp (${badge}): ${score}/100`,
      });
      appendLog("tx", `On-Chain Audit Certificate published! TxHash: ${txHash}`, txHash);
      const md = await fetchGnoRender(resolvedRegistry);
      setRenderedTitle(resolvedRegistry);
      setRenderedMarkdown(md);
      await finalizeWalletTx(
        addr,
        {
          kind: "audit",
          title: `Audit Stamped (${score}/100)`,
          subtitle: `${targetPath} · ${badge}`,
          realmPath: resolvedRegistry,
          txHash,
          score,
        },
        [resolvedRegistry]
      );
    } catch (err: unknown) {
      appendLog("error", `Stamp transaction failed: ${getErrorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  // Token Studio Actions
  const handleLaunchFactoryToken = async (opts: {
    name: string;
    symbol: string;
    decimals: number;
    supply: number;
    faucet: number;
    target?: "realmforge" | "grc20factory";
  }) => {
    const cleanSym = opts.symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!cleanSym) {
      appendLog("warn", "Enter a valid alphanumeric Token Symbol (e.g. RFRG).");
      return;
    }
    if (!hasEnoughCredits("token_launch")) return;

    const launchTarget = opts.target || "realmforge";
    if (launchTarget === "realmforge") {
      const addr = await requireWalletOrConnect();
      if (!addr) return;

      const networkDefaultReg = GNO_NETWORKS[activeNetwork].registryRealm;
      let targetReg = registryRealm.trim() || networkDefaultReg;
      try {
        const regCheck = await inspectGnoRealm(targetReg, activeNetwork);
        if (!regCheck?.funcs?.some((f) => f.FuncName === "LaunchToken")) {
          targetReg = networkDefaultReg;
        }
      } catch {
        targetReg = networkDefaultReg;
      }

      try {
        const latestRegMd = await fetchGnoRender(targetReg);
        setRegistryRenderText(latestRegMd);
        if (new RegExp(`\\(\\$${cleanSym}\\)`, "i").test(latestRegMd)) {
          appendLog(
            "warn",
            `$${cleanSym} is already registered on ${targetReg}! Pick a unique symbol or deploy Standalone.`
          );
          return;
        }
      } catch {
        // continue cleanly
      }

      setBusyAction("factory-token");
      appendLog("info", `Calling ${targetReg}.LaunchToken(${opts.name}, ${cleanSym}) via Adena...`);
      try {
        const { txHash } = await callGnoRealmFunction({
          caller: addr,
          pkgPath: targetReg,
          func: "LaunchToken",
          args: [
            opts.name,
            cleanSym,
            String(opts.decimals),
            String(opts.supply),
            String(opts.faucet),
          ],
          memo: `Launch GRC20 Token ${cleanSym} on RealmForge`,
        });
        recordCreditEvent(
          "token_launch",
          `RealmForge Token $${cleanSym}`,
          -AI_CREDIT_COSTS.token_launch,
          0,
          targetReg
        );
        appendLog(
          "tx",
          `GRC20 Token $${cleanSym} launched live on ${targetReg} (-${AI_CREDIT_COSTS.token_launch} credits)! TxHash: ${txHash}`,
          txHash
        );
        upsertPortfolioTokenSnapshot({
          addr,
          name: opts.name,
          symbol: cleanSym,
          decimals: opts.decimals,
          supplyRaw: String(opts.supply),
          faucetRaw: String(opts.faucet),
          balanceRaw: String(opts.supply),
          sourceRealm: targetReg,
        });
        setLastLaunchedToken({
          symbol: cleanSym,
          name: opts.name,
          decimals: opts.decimals,
          supplyRaw: String(opts.supply),
          faucetRaw: String(opts.faucet),
          target: "realmforge",
          realmPath: targetReg,
          txHash,
          timestamp: Date.now(),
        });
        const md = await fetchGnoRender(targetReg);
        setRegistryRenderText(md);
        setRenderedTitle(targetReg);
        setRenderedMarkdown(md);
        await finalizeWalletTx(
          addr,
          {
            kind: "token",
            title: `Launched $${cleanSym}`,
            subtitle: `${opts.name} (${opts.decimals} dec) via RealmForge`,
            realmPath: targetReg,
            symbol: cleanSym,
            txHash,
          },
          [targetReg]
        );
        setTimeout(() => {
          void fetchGnoRender(targetReg).then(setRegistryRenderText).catch(() => {});
          void refreshPortfolio(addr, [targetReg]);
        }, 3000);
      } catch (err: unknown) {
        appendLog("error", `RealmForge token launch failed: ${getErrorMessage(err)}`);
      } finally {
        setBusyAction(null);
      }
      return;
    }

    // Pre-check live grc20factory symbols before opening Adena to avoid "token already exists"
    try {
      const latestMd = await fetchGnoRender(DEFAULT_FACTORY_REALM);
      setFactoryRenderText(latestMd);
      if (new RegExp(`grc20factory:${cleanSym}(?![A-Za-z0-9_])`, "i").test(latestMd)) {
        appendLog(
          "warn",
          `$${cleanSym} already exists on ${DEFAULT_FACTORY_REALM}! Pick a new unique symbol or use Generate .gno & Deploy Standalone.`
        );
        return;
      }
    } catch {
      // continue if render lookup briefly unavailable
    }

    const addr = await requireWalletOrConnect();
    if (!addr) return;
    setBusyAction("factory-token");
    appendLog("info", `Calling ${DEFAULT_FACTORY_REALM}.New(${opts.name}, ${cleanSym}) via Adena...`);
    try {
      const { txHash } = await callGnoRealmFunction({
        caller: addr,
        pkgPath: DEFAULT_FACTORY_REALM,
        func: "New",
        args: [
          opts.name,
          cleanSym,
          String(opts.decimals),
          String(opts.supply),
          String(opts.faucet),
        ],
        memo: `Launch GRC20 Token ${cleanSym} via RealmForge`,
      });
      recordCreditEvent(
        "token_launch",
        `Factory Token $${cleanSym}`,
        -AI_CREDIT_COSTS.token_launch,
        0,
        "grc20factory"
      );
      appendLog(
        "tx",
        `Custom GRC20 Token $${cleanSym} launched live on Onyx-1 (-${AI_CREDIT_COSTS.token_launch} credits)! TxHash: ${txHash}`,
        txHash
      );
      upsertPortfolioTokenSnapshot({
        addr,
        name: opts.name,
        symbol: cleanSym,
        decimals: opts.decimals,
        supplyRaw: String(opts.supply),
        faucetRaw: String(opts.faucet),
        balanceRaw: String(opts.supply),
        sourceRealm: DEFAULT_FACTORY_REALM,
      });
      setLastLaunchedToken({
        symbol: cleanSym,
        name: opts.name,
        decimals: opts.decimals,
        supplyRaw: String(opts.supply),
        faucetRaw: String(opts.faucet),
        target: "grc20factory",
        realmPath: DEFAULT_FACTORY_REALM,
        txHash,
        timestamp: Date.now(),
      });
      const md = await fetchGnoRender(DEFAULT_FACTORY_REALM);
      setFactoryRenderText(md);
      setRenderedTitle(DEFAULT_FACTORY_REALM);
      setRenderedMarkdown(md);
      await finalizeWalletTx(addr, {
        kind: "token",
        title: `Launched $${cleanSym}`,
        subtitle: `${opts.name} (${opts.decimals} dec) via grc20factory`,
        realmPath: DEFAULT_FACTORY_REALM,
        symbol: cleanSym,
        txHash,
      });
      setTimeout(() => {
        void fetchGnoRender(DEFAULT_FACTORY_REALM).then(setFactoryRenderText).catch(() => {});
        void refreshPortfolio(addr);
      }, 3000);
    } catch (err: unknown) {
      appendLog("error", `Token launch failed: ${getErrorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateAndDeployToken = async (opts: {
    name: string;
    symbol: string;
    decimals: number;
    supply: number;
    faucet: number;
  }) => {
    const cleanSym = opts.symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") || "TOKEN";
    if (!hasEnoughCredits("token_launch")) return;
    const addr = await requireWalletOrConnect();
    if (!addr) return;
    const rawSlug = cleanSym.toLowerCase() || "customtoken";
    const slug = /^[0-9]/.test(rawSlug) ? `t_${rawSlug}` : rawSlug;
    const source = buildCustomGrc20Template({
      name: opts.name,
      symbol: cleanSym,
      decimals: opts.decimals,
      initialSupply: opts.supply,
      faucetDrip: opts.faucet,
      slug,
    });
    const newId = `token-${slug}-${Date.now()}`;
    const pkgPath = `gno.land/r/${addr}/${slug}`;
    setFiles((prev) => [
      {
        id: newId,
        path: `tokens/${slug}.gno`,
        name: `${slug}.gno`,
        folder: "tokens",
        language: "go",
        content: source,
        pkgPath,
      },
      ...prev,
    ]);
    handleSelectFile(newId);

    try {
      const existing = await inspectGnoRealm(pkgPath);
      if (existing?.files?.length) {
        setInspection(existing);
        setInspectPath(pkgPath);
        appendLog(
          "warn",
          `${pkgPath} already exists on onyx-1 — generated ${slug}.gno in editor and loaded its live functions.`
        );
        return;
      }
    } catch {
      // 404 means standalone path is available to deploy
    }

    setBusyAction("standalone-token");
    appendLog("info", `Generated ${slug}.gno and requesting Adena /vm.m_addpkg deploy at ${pkgPath}...`);
    try {
      const { txHash } = await deployGnoPackage({
        creator: addr,
        pkgName: slug,
        pkgPath,
        files: [
          { name: "gnomod.toml", body: `module = "${pkgPath}"\ngno = "0.9"\n` },
          { name: `${slug}.gno`, body: source },
        ],
        memo: `Deploy standalone GRC20 ${cleanSym} via RealmForge`,
      });
      recordCreditEvent(
        "token_launch",
        `Standalone Token $${cleanSym}`,
        -AI_CREDIT_COSTS.token_launch,
        0,
        `${slug}.gno`
      );
      appendLog(
        "tx",
        `Standalone Token Realm deployed at ${pkgPath} (-${AI_CREDIT_COSTS.token_launch} credits)! TxHash: ${txHash}`,
        txHash
      );
      upsertPortfolioTokenSnapshot({
        addr,
        name: opts.name,
        symbol: cleanSym,
        decimals: opts.decimals,
        supplyRaw: String(opts.supply),
        faucetRaw: String(opts.faucet),
        balanceRaw: String(opts.supply),
        sourceRealm: pkgPath,
      });
      setLastLaunchedToken({
        symbol: cleanSym,
        name: opts.name,
        decimals: opts.decimals,
        supplyRaw: String(opts.supply),
        faucetRaw: String(opts.faucet),
        target: "standalone",
        realmPath: pkgPath,
        txHash,
        timestamp: Date.now(),
      });
      setInspectPath(pkgPath);
      await finalizeWalletTx(
        addr,
        {
          kind: "deploy",
          title: `Deployed Standalone $${cleanSym}`,
          subtitle: `Realm ${pkgPath}`,
          realmPath: pkgPath,
          symbol: cleanSym,
          txHash,
        },
        [pkgPath]
      );
    } catch (err: unknown) {
      appendLog("error", `Standalone deploy failed: ${getErrorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimFactoryFaucet = async (
    symbol: string,
    target: "realmforge" | "grc20factory" = "grc20factory"
  ) => {
    const addr = await requireWalletOrConnect();
    const cleanSym = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!addr || !cleanSym) return;
    setBusyAction("claim-faucet");

    if (target === "realmforge") {
      const networkDefaultReg = GNO_NETWORKS[activeNetwork].registryRealm;
      let targetReg = registryRealm.trim() || networkDefaultReg;
      try {
        const regCheck = await inspectGnoRealm(targetReg, activeNetwork);
        if (!regCheck?.funcs?.some((f) => f.FuncName === "FaucetClaim")) {
          targetReg = networkDefaultReg;
        }
      } catch {
        targetReg = networkDefaultReg;
      }

      appendLog("info", `Claiming $${cleanSym} from ${targetReg}.FaucetClaim via Adena...`);
      try {
        const { txHash } = await callGnoRealmFunction({
          caller: addr,
          pkgPath: targetReg,
          func: "FaucetClaim",
          args: [cleanSym],
          memo: `Claim $${cleanSym} faucet on RealmForge`,
        });
        appendLog("tx", `Claimed $${cleanSym} tokens from ${targetReg}! TxHash: ${txHash}`, txHash);
        const md = await fetchGnoRender(targetReg);
        setRegistryRenderText(md);
        await finalizeWalletTx(
          addr,
          {
            kind: "faucet",
            title: `Claimed $${cleanSym} Faucet`,
            subtitle: `FaucetClaim via ${targetReg}`,
            realmPath: targetReg,
            symbol: cleanSym,
            txHash,
          },
          [targetReg]
        );
        setTimeout(() => {
          void fetchGnoRender(targetReg).then(setRegistryRenderText).catch(() => {});
          void refreshPortfolio(addr, [targetReg]);
        }, 3000);
      } catch (err: unknown) {
        appendLog("error", `RealmForge faucet claim failed: ${getErrorMessage(err)}`);
      } finally {
        setBusyAction(null);
      }
      return;
    }

    appendLog("info", `Claiming $${cleanSym} faucet tokens via Adena...`);
    try {
      const { txHash } = await callGnoRealmFunction({
        caller: addr,
        pkgPath: DEFAULT_FACTORY_REALM,
        func: "Faucet",
        args: [cleanSym],
        memo: `Claim $${cleanSym} faucet via RealmForge`,
      });
      appendLog("tx", `Claimed $${cleanSym} tokens! TxHash: ${txHash}`, txHash);
      const md = await fetchGnoRender(DEFAULT_FACTORY_REALM);
      setFactoryRenderText(md);
      await finalizeWalletTx(addr, {
        kind: "faucet",
        title: `Claimed $${cleanSym} Faucet`,
        subtitle: `Faucet drip via ${DEFAULT_FACTORY_REALM}`,
        realmPath: DEFAULT_FACTORY_REALM,
        symbol: cleanSym,
        txHash,
      });
      setTimeout(() => {
        void fetchGnoRender(DEFAULT_FACTORY_REALM).then(setFactoryRenderText).catch(() => {});
        void refreshPortfolio(addr);
      }, 3000);
    } catch (err: unknown) {
      appendLog("error", `Faucet claim failed: ${getErrorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  // Deploy & Call
  const preparePackageForPath = (source: string, targetPath: string, fallbackName: string) => {
    const rawSeg = targetPath.split("/").pop() || fallbackName;
    const pkgName = rawSeg.replace(/[^a-z0-9_]/gi, "_").toLowerCase() || "myrealm";
    const body = source.replace(/^(\s*package\s+)[a-zA-Z_][a-zA-Z0-9_]*/m, `$1${pkgName}`);
    return { pkgName, body };
  };

  const handleDeployCurrentRealm = async (pkgPath: string, pkgName: string) => {
    if (!activeFile || !hasEnoughCredits("deploy")) return;
    const addr = await requireWalletOrConnect();
    if (!addr) return;
    const cleanPath = pkgPath.replace(/YOUR_GNO_ADDR|YOUR_GNO_ADDRESS/g, addr).trim();
    const prepared = preparePackageForPath(activeFile.content, cleanPath, pkgName);

    // Pre-check on-chain existence before opening Adena to prevent PkgExistError
    try {
      const existing = await inspectGnoRealm(cleanPath);
      if (existing?.files?.length) {
        setInspection(existing);
        setInspectPath(cleanPath);
        appendLog(
          "warn",
          `${cleanPath} already exists on ${activeNetwork}! Loaded its ${existing.funcs.length} live functions into Runner instead — choose another file or rename path to deploy a new package.`
        );
        return;
      }
    } catch {
      // 404 means path is free — proceed cleanly with Adena deploy
    }

    setBusyAction("deploy-active");
    appendLog("info", `Deploying ${activeFile.name} to ${cleanPath} via Adena (/vm.m_addpkg)...`);
    try {
      const { txHash } = await deployGnoPackage({
        creator: addr,
        pkgName: prepared.pkgName,
        pkgPath: cleanPath,
        files: [
          { name: activeFile.name, body: prepared.body },
          { name: "gnomod.toml", body: `module = "${cleanPath}"\ngno = "0.9"\n` },
        ],
        memo: `Deploy ${activeFile.name} from RealmForge IDE`,
      });
      recordCreditEvent(
        "deploy",
        `Deployed ${prepared.pkgName}`,
        -AI_CREDIT_COSTS.deploy,
        0,
        activeFile.name
      );
      appendLog(
        "tx",
        `Deployed ${cleanPath} successfully (-${AI_CREDIT_COSTS.deploy} credits)! TxHash: ${txHash}`,
        txHash
      );
      setFiles((prev) => prev.map((f) => (f.id === activeFile.id ? { ...f, pkgPath: cleanPath } : f)));
      setInspectPath(cleanPath);
      await finalizeWalletTx(
        addr,
        {
          kind: "deploy",
          title: `Deployed ${prepared.pkgName}`,
          subtitle: `${activeFile.name} → ${cleanPath}`,
          realmPath: cleanPath,
          txHash,
        },
        [cleanPath]
      );
      inspectGnoRealm(cleanPath).then(setInspection).catch(() => {});
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      appendLog(
        "error",
        msg.includes("PkgExistError") || msg.includes("already exists")
          ? `Package already exists at ${cleanPath} (packages on Gno.land are immutable — rename Package Name to deploy a new version).`
          : `Deploy failed: ${msg}`
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeployCoreRealmForge = async (suffix = "") => {
    if (!hasEnoughCredits("deploy")) return;
    const addr = await requireWalletOrConnect();
    if (!addr) return;
    const coreFile = files.find((f) => f.id === "realmforge-realm") || INITIAL_WORKSPACE_FILES[0];
    const pkgPath = `gno.land/r/${addr}/realmforge${suffix}`;
    const prepared = preparePackageForPath(coreFile.content, pkgPath, `realmforge${suffix}`);
    setBusyAction("deploy-core");
    appendLog("info", `Deploying Core RealmForge Token & Audit Registry to ${pkgPath}...`);
    try {
      const { txHash } = await deployGnoPackage({
        creator: addr,
        pkgName: prepared.pkgName,
        pkgPath,
        files: [
          { name: "realmforge.gno", body: prepared.body },
          { name: "gnomod.toml", body: `module = "${pkgPath}"\ngno = "0.9"\n` },
        ],
        memo: `Deploy RealmForge Core Registry on ${activeNetwork}`,
      });
      recordCreditEvent(
        "deploy",
        `Core Registry (${prepared.pkgName})`,
        -AI_CREDIT_COSTS.deploy,
        0,
        "realmforge.gno"
      );
      setRegistryRealm(pkgPath);
      setCoreRealmDeployed(true);
      localStorage.setItem("realmforge_registry_realm", pkgPath);
      setInspectPath(pkgPath);
      appendLog(
        "tx",
        `RealmForge Core Registry LIVE at ${pkgPath} (-${AI_CREDIT_COSTS.deploy} credits)! TxHash: ${txHash}`,
        txHash
      );
      await finalizeWalletTx(
        addr,
        {
          kind: "deploy",
          title: `Core Registry Live (${prepared.pkgName})`,
          subtitle: pkgPath,
          realmPath: pkgPath,
          txHash,
        },
        [pkgPath]
      );
      inspectGnoRealm(pkgPath).then(setInspection).catch(() => {});
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      if (msg.includes("PkgExistError") || msg.includes("already exists")) {
        setCoreRealmDeployed(true);
        appendLog("warn", `${pkgPath} is ALREADY deployed on ${activeNetwork}! Switched card to Live Mode — click Load Live Functions.`);
      } else {
        appendLog("error", `Core Registry deploy failed: ${msg}`);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleInvokeFunc = async (pkgPath: string, funcName: string, args: string[], sendUgnot: number) => {
    const addr = await requireWalletOrConnect();
    if (!addr) return;
    setBusyAction(`call-${funcName}`);
    appendLog("info", `Calling ${pkgPath}.${funcName}(${args.join(", ")}) via Adena...`);
    try {
      const { txHash } = await callGnoRealmFunction({
        caller: addr,
        pkgPath,
        func: funcName,
        args,
        sendUgnot,
      });
      appendLog("tx", `Call ${funcName} succeeded! TxHash: ${txHash}`, txHash);
      const md = await fetchGnoRender(pkgPath);
      setRenderedTitle(pkgPath);
      setRenderedMarkdown(md);
      const actKind: WalletActivityEntry["kind"] =
        funcName === "LaunchToken"
          ? "token"
          : funcName === "MintToken" || funcName === "Mint"
          ? "mint"
          : funcName === "FaucetClaim" || funcName === "Faucet"
          ? "faucet"
          : funcName === "PublishAudit"
          ? "audit"
          : "call";
      await finalizeWalletTx(
        addr,
        {
          kind: actKind,
          title: `${funcName}(${args[0] || ""})`,
          subtitle: `Executed on ${pkgPath}`,
          realmPath: pkgPath,
          symbol: args[1] && actKind === "token" ? args[1].toUpperCase() : undefined,
          txHash,
        },
        [pkgPath]
      );
    } catch (err: unknown) {
      appendLog("error", `Call ${funcName} failed: ${getErrorMessage(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  // AI Assistant Handlers & Persistent Multi-Thread History
  const appendMessagesToChat = React.useCallback(
    (targetId: string, newMsgs: ChatMessage[], meta: { fileName: string; titleHint?: string }) => {
      const now = Date.now();
      setChatSessions((prev) => {
        const idx = prev.findIndex((s) => s.id === targetId);
        if (idx >= 0) {
          const existing = prev[idx];
          const mergedMsgs = [...existing.messages, ...newMsgs].slice(-60);
          const updated: AiChatSession = {
            ...existing,
            fileName: meta.fileName || existing.fileName,
            messages: mergedMsgs,
            updatedAt: now,
          };
          return [updated, ...prev.filter((_, i) => i !== idx)].slice(0, 30);
        }
        const created: AiChatSession = {
          id: targetId,
          title: deriveChatTitle(newMsgs, meta.fileName),
          fileName: meta.fileName,
          messages: newMsgs.slice(-60),
          createdAt: now,
          updatedAt: now,
        };
        return [created, ...prev].slice(0, 30);
      });
    },
    []
  );

  const handleNewAiChat = () => {
    setActiveChatId(null);
  };

  const handleSelectAiChat = (chatId: string) => {
    setActiveChatId(chatId);
    setShowRight(true);
  };

  const handleDeleteAiChat = (chatId: string) => {
    setChatSessions((prev) => prev.filter((s) => s.id !== chatId));
    setActiveChatId((prevId) => (prevId === chatId ? null : prevId));
  };

  const handleClearAllAiChats = () => {
    setChatSessions([]);
    setActiveChatId(null);
  };

  const handleSendAiPrompt = async (
    prompt: string,
    mode: "chat" | "audit" | "generate_tests" | "explain" = "chat"
  ) => {
    const fileName = activeFile?.name || "contract.gno";
    const modeLabel =
      mode === "audit"
        ? "AI Security Audit"
        : mode === "generate_tests"
        ? "Unit Test Generator"
        : mode === "explain"
        ? "Contract Explainer"
        : prompt.slice(0, 42) + (prompt.length > 42 ? "…" : "");
    if (!consumeAiCredits(mode, modeLabel, fileName)) return;
    setShowRight(true);
    const targetChatId =
      activeChatId || `chat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    if (!activeChatId) {
      setActiveChatId(targetChatId);
    }
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: prompt };
    appendMessagesToChat(targetChatId, [userMsg], { fileName, titleHint: prompt });
    setAiLoading(true);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(walletAddress ? { "x-realmforge-wallet": walletAddress } : {}),
        },
        body: JSON.stringify({
          mode,
          prompt,
          fileName,
          code: activeFile?.content || "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      let replyText = data.reply || "";
      if (mode === "audit") {
        if (data.aiAvailable === false || !data.audit || typeof data.audit.score !== "number") {
          setAiAuditResult(null);
          recordCreditEvent("boost", "Refund (AI Audit Offline)", AI_CREDIT_COSTS[mode], 0, fileName);
          replyText = `${data.error || "Gemini AI audit unavailable."} Credits refunded — run Static Check for deterministic Gno v0.9 findings.`;
        } else {
          setAiAuditResult(data.audit);
          const hLines = (data.audit.highlights || [])
            .map((h: AuditFinding) => `- [${String(h.severity).toUpperCase()}] ${h.rule}: ${h.message}`)
            .join("\n");
          replyText = `Security Audit Score: **${data.audit.score}/100**\n\n${data.audit.summary}\n\n${hLines}${
            data.audit.improvedSnippet ? `\n\n\`\`\`go\n${data.audit.improvedSnippet}\n\`\`\`` : ""
          }`;
        }
      } else if (data.aiAvailable === false && data.provider === "ai-unavailable") {
        recordCreditEvent("boost", "Refund (AI Unavailable)", AI_CREDIT_COSTS[mode], 0, fileName);
      }
      appendMessagesToChat(
        targetChatId,
        [{ id: `a-${Date.now()}`, role: "assistant", text: replyText, provider: data.provider }],
        { fileName }
      );
    } catch (err: unknown) {
      recordCreditEvent("boost", "Refund (AI Request Error)", AI_CREDIT_COSTS[mode], 0, fileName);
      appendMessagesToChat(
        targetChatId,
        [
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            text: `AI request error (credits refunded): ${getErrorMessage(err)}`,
          },
        ],
        { fileName }
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyAiCode = (code: string, asNewFile = false) => {
    if (asNewFile) {
      const name = `ai_generated_${Date.now().toString().slice(-4)}.gno`;
      const newId = `ai-${Date.now()}`;
      setFiles((prev) => [
        {
          id: newId,
          path: `custom/${name}`,
          name,
          folder: "custom",
          language: "go",
          content: code,
        },
        ...prev,
      ]);
      handleSelectFile(newId);
      appendLog("success", `Saved AI-generated contract as ${name}.`);
    } else if (activeFile) {
      handleUpdateCode(activeFile.id, code);
      appendLog("success", `Updated ${activeFile.name} with AI-generated Gno code.`);
    }
  };

  const handleQuickAction = (
    action: "ai_edit" | "explain" | "audit" | "optimize" | "tests" | "token" | "deploy"
  ) => {
    if (action === "token") {
      setActiveTab("token");
      setShowLeft(true);
      return;
    }
    if (action === "deploy") {
      setActiveTab("deploy");
      setShowLeft(true);
      return;
    }
    if (action === "audit") {
      handleRunAiAudit();
      return;
    }
    if (action === "optimize") {
      void handleRunStaticOpt();
      return;
    }
    if (action === "explain") {
      handleSendAiPrompt(`Explain ${activeFile?.name} concisely.`, "explain");
      return;
    }
    if (action === "tests") {
      handleSendAiPrompt(`Generate _test.gno tests for ${activeFile?.name}.`, "generate_tests");
      return;
    }
    if (action === "ai_edit") {
      handleSendAiPrompt(
        `Review ${activeFile?.name} and suggest an improved, production-ready Gno v0.9 version with full comments.`,
        "chat"
      );
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0B0F17] text-slate-100 overflow-hidden">
      <IdePreloader ready={ideBootReady} statusText={bootStatus} />
      <Web3LoginModal
        open={showLoginModal}
        loading={walletLoading}
        onClose={() => setShowLoginModal(false)}
        onConnectAdena={handleConnectWallet}
        onStartTour={handleStartTour}
      />
      <PlanCreditsModal
        open={showPlanModal}
        walletAddress={walletAddress}
        currentTier={planTier}
        aiCredits={aiCredits}
        creditBudget={creditBudget}
        creditHistory={creditHistory}
        upgrading={upgradingPlan}
        checkoutError={planModalError}
        checkoutStep={planModalStep}
        initialView={planModalView}
        upgradeReceipt={upgradeReceipt}
        onDismissReceipt={() => setUpgradeReceipt(null)}
        onDismissError={() => setPlanModalError(null)}
        onClose={() => {
          setUpgradeReceipt(null);
          setPlanModalError(null);
          setPlanModalStep(null);
          setShowPlanModal(false);
        }}
        onOpenLogin={() => {
          setPlanModalError(null);
          setPlanModalStep(null);
          setShowPlanModal(false);
          setShowLoginModal(true);
        }}
        onSwitchTier={(targetTier) => {
          setPlanModalError(null);
          if (targetTier === planTier) return;
          const prevName = PLAN_TIERS[planTier].name;
          const nextName = PLAN_TIERS[targetTier].name;
          setPlanTier(targetTier);
          setUpgradeReceipt(null);
          if (walletAddress) {
            recordActivity({
              kind: "plan",
              title: `Switched Plan: ${prevName} → ${nextName}`,
              subtitle: `Remaining ${creditStateRef.current.remaining.toLocaleString()} credits preserved in Vault`,
            });
          }
          appendLog(
            "info",
            `Plan tier switched from ${prevName} to ${nextName} (remaining ${creditStateRef.current.remaining.toLocaleString()} credits preserved).`
          );
        }}
        onUpgradeOnChain={handleUpgradePlanOnChain}
        onClaimFreeBoost={handleClaimFreeBoost}
        onClearCreditHistory={() => setCreditHistory([])}
      />
      <TopBar
        chainNetwork={chainNetwork}
        activeNetwork={activeNetwork}
        onSwitchNetwork={handleSwitchNetwork}
        blockHeight={blockHeight}
        walletAddress={walletAddress}
        walletGnot={walletGnot}
        walletLoading={walletLoading}
        planTier={planTier}
        aiCredits={aiCredits}
        onOpenLoginModal={() => setShowLoginModal(true)}
        onOpenPlanModal={() => openPlanModal("plans")}
        onDisconnectWallet={handleDisconnectWallet}
        onRefreshWallet={() => handleRefreshWallet()}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        showLeft={showLeft}
        onToggleLeft={() => setShowLeft((p) => !p)}
        showBottom={showBottom}
        onToggleBottom={() => setShowBottom((p) => !p)}
        showRight={showRight}
        onToggleRight={() => setShowRight((p) => !p)}
        onTriggerStaticCheck={handleRunStaticAudit}
        onStartTour={handleStartTour}
        tourActive={tourOpen}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {resizingPanel && (
          <div
            className={`fixed inset-0 z-50 select-none ${
              resizingPanel === "bottom" ? "cursor-row-resize" : "cursor-col-resize"
            }`}
          >
            <div className="fixed bottom-9 right-4 px-2.5 py-1 rounded-lg bg-[#0D1322]/95 border border-cyan-400/50 text-[11px] font-mono font-bold text-cyan-300 shadow-lg">
              {resizingPanel === "left"
                ? `Sidebar: ${leftWidth}px`
                : resizingPanel === "right"
                ? `RealmAI Panel: ${rightWidth}px`
                : `Terminal Height: ${bottomHeight}px`}
            </div>
          </div>
        )}

        <ActivityRail
          activeTab={activeTab}
          showLeft={showLeft}
          onSelectTab={handleSelectTab}
          onToggleAi={() => setShowRight((p) => !p)}
          showRight={showRight}
          vaultBadgeCount={portfolio?.tokens.length || 0}
        />

        {showLeft && (
          <>
            <LeftDrawer
              widthPx={leftWidth}
              isResizing={resizingPanel === "left"}
              activeTab={activeTab}
              activeNetwork={activeNetwork}
              files={files}
              customFolders={customFolders}
              activeFileId={activeFile?.id || ""}
              onSelectFile={handleSelectFile}
              onCreateFile={handleCreateFileInFolder}
              onCreateFolder={handleCreateFolder}
              onRenameFile={handleRenameFile}
              onDeleteFile={handleDeleteFile}
              onDeleteFolder={handleDeleteFolder}
              onDownloadActiveFile={handleDownloadActiveFile}
              onResetWorkspace={handleResetWorkspace}
              walletAddress={walletAddress}
              factoryRealm={DEFAULT_FACTORY_REALM}
              registryRealm={registryRealm}
              onSetRegistryRealm={(p) => setRegistryRealm(p)}
              onLaunchFactoryToken={handleLaunchFactoryToken}
              onGenerateAndDeployToken={handleGenerateAndDeployToken}
              onClaimFactoryFaucet={handleClaimFactoryFaucet}
              factoryRenderText={factoryRenderText}
              registryRenderText={registryRenderText}
              lastLaunchedToken={lastLaunchedToken}
              onOpenVault={() => {
                setActiveTab("history");
                setShowLeft(true);
              }}
              onRefreshFactory={() => {
                void fetchGnoRender(DEFAULT_FACTORY_REALM).then(setFactoryRenderText).catch(() => {});
                void fetchGnoRender(registryRealm || DEFAULT_REGISTRY_REALM)
                  .then(setRegistryRenderText)
                  .catch(() => {});
              }}
              inspectPath={inspectPath}
              onChangeInspectPath={setInspectPath}
              inspectLoading={inspectLoading}
              inspection={inspection}
              onRunInspect={handleRunInspect}
              onImportRemoteFile={handleImportRemoteFile}
              onEvalExpression={handleEvalExpression}
              staticAudit={staticAudit}
              aiAuditResult={aiAuditResult}
              auditLoading={auditLoading}
              onRunStaticAudit={handleRunStaticAudit}
              onRunAiAudit={handleRunAiAudit}
              onStampAuditOnChain={handleStampAuditOnChain}
              staticOpt={staticOpt}
              aiOptResult={aiOptResult}
              optLoading={optLoading}
              onRunStaticOpt={handleRunStaticOpt}
              onRunAiOpt={handleRunAiOptimize}
              onApplyOptimizedCode={(code) => {
                if (aiOptResult?.truncated) {
                  appendLog(
                    "warn",
                    "Blocked full-file overwrite because the AI Optimizer scanned a truncated slice."
                  );
                  return;
                }
                handleApplyAiCode(code, false);
                setStaticOpt(analyzeGnoGasAndStorage(code));
                void runStaticGnoAudit(code, activeFile?.name || "contract.gno").then((r) => {
                  setStaticAudit(r);
                  appendLog(
                    r.score >= 85 ? "success" : "warn",
                    `Post-Optimize Re-Audit (${activeFile?.name || "contract.gno"}): Security ${r.score}/100 (${r.badge})`
                  );
                });
              }}
              onOpenIntelTab={() => {
                setBottomSubTab("intel");
                setShowBottom(true);
                setBottomHeight((h) => Math.max(h, 290));
              }}
              coreRealmDeployed={coreRealmDeployed}
              onDeployCurrentRealm={handleDeployCurrentRealm}
              onDeployCoreRealmForge={handleDeployCoreRealmForge}
              onInvokeFunc={handleInvokeFunc}
              busyAction={busyAction}
              onClearBusy={() => setBusyAction(null)}
              portfolio={portfolio}
              portfolioLoading={portfolioLoading}
              activities={activities}
              messages={messages}
              chatSessions={chatSessions}
              planTier={planTier}
              aiCredits={aiCredits}
              creditBudget={creditBudget}
              creditHistoryCount={creditHistory.length}
              onConnectWallet={handleConnectWallet}
              onSyncPortfolio={() => void refreshPortfolio()}
              onOpenAiChat={() => setShowRight(true)}
              onSelectAiChat={handleSelectAiChat}
              onDeleteAiChat={handleDeleteAiChat}
              onClearAiChats={handleClearAllAiChats}
              onExportVault={handleExportVault}
              onImportVaultFile={handleImportVaultFile}
              onClearActivities={() => setActivities([])}
              onOpenUsageModal={() => openPlanModal("usage")}
            />
            <div
              role="separator"
              aria-orientation="vertical"
              title="Drag to resize Sidebar (double-click to reset)"
              onMouseDown={(e) => startPanelResize("left", e)}
              onDoubleClick={() => setLeftWidth(DEFAULT_LEFT_WIDTH)}
              className={`w-1.5 -ml-[3px] z-20 shrink-0 cursor-col-resize transition-colors ${
                resizingPanel === "left"
                  ? "bg-cyan-400/80"
                  : "bg-transparent hover:bg-cyan-400/45"
              }`}
            />
          </>
        )}

        <main className="flex-1 flex flex-col min-w-[240px] min-h-0">
          <CodeEditorPane
            files={files}
            openTabIds={openTabIds}
            activeFileId={activeFile?.id || ""}
            activeNetwork={activeNetwork}
            onSelectFile={handleSelectFile}
            onCloseTab={handleCloseTab}
            onUpdateCode={handleUpdateCode}
            onQuickAction={handleQuickAction}
          />

          {showBottom && (
            <div
              role="separator"
              aria-orientation="horizontal"
              title="Drag to resize Terminal height (double-click to reset)"
              onMouseDown={(e) => startPanelResize("bottom", e)}
              onDoubleClick={() => setBottomHeight(DEFAULT_BOTTOM_HEIGHT)}
              className={`h-1.5 -mt-[3px] z-20 shrink-0 cursor-row-resize transition-colors ${
                resizingPanel === "bottom"
                  ? "bg-cyan-400/80"
                  : "bg-transparent hover:bg-cyan-400/45"
              }`}
            />
          )}

          <BottomTerminal
            logs={logs}
            onClearLogs={() => setLogs([])}
            renderedMarkdown={renderedMarkdown}
            renderedTitle={renderedTitle}
            onRefreshRender={() =>
              fetchGnoRender(renderedTitle || inspectPath)
                .then(setRenderedMarkdown)
                .catch(() => {})
            }
            collapsed={!showBottom}
            onToggleCollapse={() => setShowBottom((p) => !p)}
            heightPx={bottomHeight}
            isResizing={resizingPanel === "bottom"}
            activeSubTab={bottomSubTab}
            onSelectSubTab={(tab) => {
              setBottomSubTab(tab);
              setShowBottom(true);
              if (tab === "intel") {
                setBottomHeight((h) => Math.max(h, 290));
              }
            }}
            activeFileName={activeFile?.name || "realmforge.gno"}
            activeFileContent={activeFile?.content || ""}
            registryRealm={registryRealm}
            inspectPath={inspectPath}
            inspection={inspection}
            activities={activities}
            onInspectRealm={handleRunInspect}
            onJumpToAuditTab={() => {
              setActiveTab("audit");
              setShowLeft(true);
            }}
            intelSection={intelSection}
            onSelectIntelSection={setIntelSection}
            activeNetwork={activeNetwork}
          />
        </main>

        {showRight && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              title="Drag to resize RealmAI Panel (double-click to reset)"
              onMouseDown={(e) => startPanelResize("right", e)}
              onDoubleClick={() => setRightWidth(DEFAULT_RIGHT_WIDTH)}
              className={`w-1.5 -mr-[3px] z-20 shrink-0 cursor-col-resize transition-colors ${
                resizingPanel === "right"
                  ? "bg-cyan-400/80"
                  : "bg-transparent hover:bg-cyan-400/45"
              }`}
            />
            <AiAssistantPanel
              activeFileName={activeFile?.name || "realmforge.gno"}
              activeCode={activeFile?.content || ""}
              messages={messages}
              chatSessions={chatSessions}
              activeChatId={activeChatId}
              loading={aiLoading}
              planTier={planTier}
              aiCredits={aiCredits}
              creditBudget={creditBudget}
              widthPx={rightWidth}
              isResizing={resizingPanel === "right"}
              onOpenPlanModal={openPlanModal}
              onSendPrompt={handleSendAiPrompt}
              onNewChat={handleNewAiChat}
              onSelectChat={handleSelectAiChat}
              onDeleteChat={handleDeleteAiChat}
              onClearAllChats={handleClearAllAiChats}
              onClose={() => setShowRight(false)}
              onApplyCode={handleApplyAiCode}
            />
          </>
        )}
      </div>

      {/* Remix-Style Bottom IDE Status Bar */}
      <footer className="h-6 px-3 bg-[#090D14] border-t border-slate-800/90 flex items-center justify-between text-[10.5px] text-slate-400 shrink-0 select-none">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex items-center gap-1.5 text-emerald-400 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            {chainNetwork || "onyx-1"} · Block #{blockHeight && blockHeight !== "0" ? Number(blockHeight).toLocaleString() : "…"}
          </span>
          <span className="hidden sm:inline text-slate-600">|</span>
          <span className="hidden sm:inline font-mono text-slate-400 truncate">
            GnoVM v0.9 · Independent Community Tool (Zero Web2 DB)
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden md:inline font-mono text-cyan-400/90 truncate max-w-[260px]">
            Registry: {registryRealm}
          </span>
          <a
            href="/terms"
            target="_blank"
            rel="noreferrer"
            className="text-slate-400 hover:text-cyan-300 transition underline-offset-2 hover:underline"
          >
            Terms & Privacy
          </a>
          <button
            type="button"
            onClick={() => setShowRight((p) => !p)}
            className="text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
          >
            RealmAI Copilot [{showRight ? "Enabled" : "Minimized"}]
          </button>
        </div>
      </footer>

      <GuidedTourOverlay
        open={tourOpen}
        stepIndex={tourStep}
        steps={TOUR_STEPS}
        onNext={() => applyTourStepNavigation(tourStep + 1)}
        onPrev={() => applyTourStepNavigation(tourStep - 1)}
        onGoToStep={applyTourStepNavigation}
        onClose={() => setTourOpen(false)}
      />
    </div>
  );
}
