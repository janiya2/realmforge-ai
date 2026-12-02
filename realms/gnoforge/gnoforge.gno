package gnoforge

import (
	"chain/runtime"
	"chain/runtime/unsafe"
	"strings"
	"time"

	"gno.land/p/moul/md/v0"
	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/grc20/v0"
	"gno.land/p/nt/ownable/v0"
	"gno.land/p/nt/seqid/v0"
	"gno.land/p/nt/ufmt/v0"
	"gno.land/r/nt/grc20reg/v0"
)

const DefaultFaucetCooldownSec int64 = 3600 // 1 hour per wallet per token

type tokenInstance struct {
	token          *grc20.Token
	ledger         *grc20.PrivateLedger
	admin          *ownable.Ownable
	faucet         int64
	faucetCooldown int64
	lastClaims     avl.Tree // caller.String() -> int64 unix timestamp
	creator        address
	createdAt      int64
	faucetHits     int64
}

type AuditRecord struct {
	ID          int64
	Revision    int
	TargetRealm string
	AuditHash   string
	Score       int
	Badge       string
	Summary     string
	Engine      string
	Auditor     address
	StampUgnot  int64
	Timestamp   int64
}

var (
	instances   avl.Tree // symbol -> *tokenInstance
	tokenOrder  []string
	nextTokenID seqid.ID

	auditRecords avl.Tree // string(id) -> *AuditRecord (append-only history)
	latestAudits avl.Tree // targetRealm -> *AuditRecord (latest per realm)
	targetAudits avl.Tree // targetRealm -> []string (ordered audit ID keys per realm)
	auditHistory []string // chronological list of all audit ID keys
	nextAudit    seqid.ID
)

// LaunchToken creates a new GRC20 token on Gno.land, optionally mints initial supply
// to the caller, configures a rate-limited testnet faucet drip per wallet, and
// registers the token in gno.land/r/nt/grc20reg/v0.
func LaunchToken(cur realm, name, symbol string, decimals int, initialMint, faucet int64) {
	caller := cur.Previous().Address()
	cleanName := strings.TrimSpace(name)
	cleanSym := strings.ToUpper(strings.TrimSpace(symbol))

	if cleanName == "" || cleanSym == "" {
		panic("gnoforge: token name and symbol are required")
	}
	if len(cleanSym) > 12 {
		panic("gnoforge: symbol must be 12 characters or fewer")
	}
	if decimals < 0 || decimals > 18 {
		panic("gnoforge: decimals must be between 0 and 18")
	}
	if initialMint < 0 || faucet < 0 {
		panic("gnoforge: initialMint and faucet must be non-negative")
	}
	if instances.Has(cleanSym) {
		panic("gnoforge: token symbol already exists")
	}

	token, ledger := grc20.NewToken(cleanName, cleanSym, decimals, nextTokenID.Next(), cur)
	if initialMint > 0 {
		checkErr(ledger.Mint(caller, initialMint))
	}

	inst := &tokenInstance{
		token:          token,
		ledger:         ledger,
		admin:          ownable.NewWithAddress(caller),
		faucet:         faucet,
		faucetCooldown: DefaultFaucetCooldownSec,
		creator:        caller,
		createdAt:      time.Now().Unix(),
		faucetHits:     0,
	}
	instances.Set(cleanSym, inst)
	tokenOrder = append(tokenOrder, cleanSym)

	grc20reg.Register(cross(cur), token, cleanSym)
}

// FaucetClaim mints the configured faucet drip amount of a launched GRC20 token to caller,
// enforcing a per-wallet cooldown period to prevent unlimited faucet drain.
func FaucetClaim(cur realm, symbol string) {
	inst := mustGetToken(symbol)
	if inst.faucet <= 0 {
		panic("gnoforge: faucet is disabled for this token")
	}
	caller := cur.Previous().Address()
	now := time.Now().Unix()
	if prev := inst.lastClaims.Get(caller.String()); prev != nil {
		nextAllowed := prev.(int64) + inst.faucetCooldown
		if now < nextAllowed {
			panic(ufmt.Sprintf("gnoforge: faucet cooldown active (%ds remaining)", nextAllowed-now))
		}
	}
	inst.lastClaims.Set(caller.String(), now)
	checkErr(inst.ledger.Mint(caller, inst.faucet))
	inst.faucetHits++
}

// MintToken lets the creator/admin of a launched GRC20 token mint additional supply.
func MintToken(cur realm, symbol string, to address, amount int64) {
	inst := mustGetToken(symbol)
	inst.admin.AssertOwnedBy(cur.Previous().Address())
	if amount <= 0 {
		panic("gnoforge: mint amount must be positive")
	}
	checkErr(inst.ledger.Mint(to, amount))
}

// TransferToken transfers a launched GRC20 token from caller to recipient.
func TransferToken(cur realm, symbol string, to address, amount int64) {
	inst := mustGetToken(symbol)
	caller := cur.Previous().Address()
	teller := inst.ledger.ImpersonateTeller(caller)
	checkErr(teller.Transfer(0, cur, to, amount))
}

// PublishAudit records a new append-only audit attestation for a target Gno Realm.
// Never overwrites prior audits for the same target; requires strict sha256:<64-hex>.
func PublishAudit(cur realm, targetRealm, auditHash string, score int, badge, summary string) {
	PublishAuditWithEngine(cross(cur), targetRealm, auditHash, score, badge, summary, "gnoforge-ide-self-attested")
}

// PublishAuditWithEngine records a new append-only audit attestation with explicit analyzer engine metadata.
func PublishAuditWithEngine(cur realm, targetRealm, auditHash string, score int, badge, summary, engine string) {
	runtime.AssertOriginCall()
	cleanTarget := strings.TrimSpace(targetRealm)
	cleanHash := strings.ToLower(strings.TrimSpace(auditHash))
	cleanBadge := strings.TrimSpace(badge)
	cleanSummary := strings.TrimSpace(summary)
	cleanEngine := strings.TrimSpace(engine)
	if cleanEngine == "" {
		cleanEngine = "gnoforge-ide-self-attested"
	}

	if cleanTarget == "" || !isValidSha256(cleanHash) {
		panic("gnoforge: targetRealm and valid sha256:<64-hex> digest are required")
	}
	if score < 0 || score > 100 {
		panic("gnoforge: score must be between 0 and 100")
	}
	if cleanBadge == "" {
		if score >= 85 {
			cleanBadge = "VERIFIED_SECURE"
		} else if score >= 65 {
			cleanBadge = "REVIEW_RECOMMENDED"
		} else {
			cleanBadge = "HIGH_RISK"
		}
	}

	caller := cur.Previous().Address()
	sent := unsafe.OriginSend()
	stampUgnot := sent.AmountOf("ugnot")

	var targetIDs []string
	if existing := targetAudits.Get(cleanTarget); existing != nil {
		targetIDs = existing.([]string)
	}

	id := int64(nextAudit.Next())
	key := ufmt.Sprintf("%d", id)
	rec := &AuditRecord{
		ID:          id,
		Revision:    len(targetIDs) + 1,
		TargetRealm: cleanTarget,
		AuditHash:   cleanHash,
		Score:       score,
		Badge:       cleanBadge,
		Summary:     cleanSummary,
		Engine:      cleanEngine,
		Auditor:     caller,
		StampUgnot:  int64(stampUgnot),
		Timestamp:   time.Now().Unix(),
	}

	auditRecords.Set(key, rec)
	latestAudits.Set(cleanTarget, rec)
	targetIDs = append(targetIDs, key)
	targetAudits.Set(cleanTarget, targetIDs)
	auditHistory = append(auditHistory, key)
}

func TotalTokens() int {
	return len(tokenOrder)
}

func TotalAudits() int {
	return len(auditHistory)
}

func GetAuditCountForTarget(targetRealm string) int {
	v := targetAudits.Get(strings.TrimSpace(targetRealm))
	if v == nil {
		return 0
	}
	return len(v.([]string))
}

func TokenSupply(symbol string) int64 {
	return mustGetToken(symbol).token.ReadonlyTeller().TotalSupply()
}

func TokenBalanceOf(symbol string, owner address) int64 {
	return mustGetToken(symbol).token.ReadonlyTeller().BalanceOf(owner)
}

func GetAuditSummary(targetRealm string) string {
	clean := strings.TrimSpace(targetRealm)
	v := latestAudits.Get(clean)
	if v == nil {
		return "NOT_AUDITED"
	}
	r := v.(*AuditRecord)
	revCount := GetAuditCountForTarget(clean)
	return ufmt.Sprintf(
		"%s | score=%d/100 | rev=%d/%d | hash=%s | engine=%s | auditor=%s",
		r.Badge, r.Score, r.Revision, revCount, r.AuditHash, r.Engine, r.Auditor.String(),
	)
}

// GetRegistryJSON returns launched tokens and complete append-only audit attestations as JSON
// for fast client consumption via ABCI vm/qeval.
func GetRegistryJSON() string {
	var tb strings.Builder
	tb.WriteString("[")
	for i := len(tokenOrder) - 1; i >= 0; i-- {
		sym := tokenOrder[i]
		inst := mustGetToken(sym)
		if i < len(tokenOrder)-1 {
			tb.WriteString(",")
		}
		tb.WriteString(ufmt.Sprintf(
			`{"name":%q,"symbol":%q,"decimals":%d,"supply":%d,"faucet":%d,"faucetCooldown":%d,"faucetHits":%d,"creator":%q,"createdAt":%d}`,
			inst.token.GetName(),
			inst.token.GetSymbol(),
			inst.token.GetDecimals(),
			inst.token.ReadonlyTeller().TotalSupply(),
			inst.faucet,
			inst.faucetCooldown,
			inst.faucetHits,
			inst.creator.String(),
			inst.createdAt,
		))
	}
	tb.WriteString("]")

	var ab strings.Builder
	ab.WriteString("[")
	for i := len(auditHistory) - 1; i >= 0; i-- {
		key := auditHistory[i]
		v := auditRecords.Get(key)
		if v == nil {
			continue
		}
		r := v.(*AuditRecord)
		if i < len(auditHistory)-1 {
			ab.WriteString(",")
		}
		ab.WriteString(ufmt.Sprintf(
			`{"id":%d,"revision":%d,"targetRealm":%q,"auditHash":%q,"score":%d,"badge":%q,"summary":%q,"engine":%q,"auditor":%q,"stampUgnot":%d,"timestamp":%d}`,
			r.ID, r.Revision, r.TargetRealm, r.AuditHash, r.Score, r.Badge, r.Summary, r.Engine, r.Auditor.String(), r.StampUgnot, r.Timestamp,
		))
	}
	ab.WriteString("]")

	return ufmt.Sprintf(`{"tokens":%s,"audits":%s}`, tb.String(), ab.String())
}

// Render renders a clean Markdown explorer view directly on gno.land.
func Render(path string) string {
	clean := strings.TrimPrefix(strings.TrimSpace(path), "/")
	if strings.HasPrefix(clean, "audit/") {
		target := strings.TrimPrefix(clean, "audit/")
		v := latestAudits.Get(target)
		if v == nil {
			return md.H1("Audit Not Found") + md.Paragraph("No on-chain audit attestation exists yet for: "+target)
		}
		r := v.(*AuditRecord)
		out := md.H1("GnoForge Security Attestation")
		out += md.Paragraph("_Notice: Self-attested IDE/AI digest signed by auditor wallet — verify source hash independently._")
		out += md.BulletItem("Target Realm: " + md.Bold(r.TargetRealm))
		out += md.BulletItem(ufmt.Sprintf("Latest Score: %s (`%s`) — Revision #%d", md.Bold(ufmt.Sprintf("%d/100", r.Score)), r.Badge, r.Revision))
		out += md.BulletItem("SHA-256 Digest: `" + r.AuditHash + "`")
		out += md.BulletItem("Analyzer Engine: `" + r.Engine + "`")
		out += md.BulletItem("Auditor: `" + r.Auditor.String() + "`")
		out += md.BulletItem(ufmt.Sprintf("Protocol Stamp: %d ugnot", r.StampUgnot))
		out += md.Paragraph(r.Summary)

		if idsRaw := targetAudits.Get(target); idsRaw != nil {
			ids := idsRaw.([]string)
			if len(ids) > 1 {
				out += md.H2(ufmt.Sprintf("Audit History (%d Revisions)", len(ids)))
				for i := len(ids) - 1; i >= 0; i-- {
					rv := auditRecords.Get(ids[i])
					if rv == nil {
						continue
					}
					item := rv.(*AuditRecord)
					out += md.BulletItem(ufmt.Sprintf(
						"Rev #%d (ID #%d) — **%d/100** (`%s`) | Hash: `%s` | Auditor: `%s`",
						item.Revision, item.ID, item.Score, item.Badge, item.AuditHash, item.Auditor.String(),
					))
				}
			}
		}
		return out
	}

	out := md.H1("GnoForge AI — On-Chain Token Factory & Audit Registry")
	out += md.Paragraph(ufmt.Sprintf("Launched Tokens: **%d** | Historical Audit Records: **%d**", len(tokenOrder), len(auditHistory)))
	out += md.Paragraph("_Note: Audit attestations represent self-attested SHA-256 source digests signed by the auditing wallet._")

	out += md.H2("Launched GRC20 Tokens")
	if len(tokenOrder) == 0 {
		out += md.Paragraph("_No tokens launched yet via GnoForge._")
	} else {
		for i := len(tokenOrder) - 1; i >= 0; i-- {
			sym := tokenOrder[i]
			inst := mustGetToken(sym)
			out += md.BulletItem(ufmt.Sprintf(
				"**%s ($%s)** — Supply: `%d` | Faucet: `%d` (cooldown `%ds`) | Claims: `%d` | Creator: `%s`",
				inst.token.GetName(),
				inst.token.GetSymbol(),
				inst.token.ReadonlyTeller().TotalSupply(),
				inst.faucet,
				inst.faucetCooldown,
				inst.faucetHits,
				inst.creator.String(),
			))
		}
	}

	out += md.H2("Verified Security Audit Attestations (Append-Only)")
	if len(auditHistory) == 0 {
		out += md.Paragraph("_No on-chain audits stamped yet._")
	} else {
		for i := len(auditHistory) - 1; i >= 0; i-- {
			v := auditRecords.Get(auditHistory[i])
			if v == nil {
				continue
			}
			r := v.(*AuditRecord)
			out += md.BulletItem(ufmt.Sprintf(
				"**#%d %s** (Rev %d) — **%d/100** (`%s`) | SHA-256: `%s` | Engine: `%s` | Auditor: `%s`",
				r.ID, r.TargetRealm, r.Revision, r.Score, r.Badge, r.AuditHash, r.Engine, r.Auditor.String(),
			))
		}
	}

	return out
}

func isValidSha256(h string) bool {
	if !strings.HasPrefix(h, "sha256:") || len(h) != 71 {
		return false
	}
	hexPart := h[7:]
	for i := 0; i < len(hexPart); i++ {
		c := hexPart[i]
		isHex := (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
		if !isHex {
			return false
		}
	}
	return true
}

func mustGetToken(symbol string) *tokenInstance {
	cleanSym := strings.ToUpper(strings.TrimSpace(symbol))
	v := instances.Get(cleanSym)
	if v == nil {
		panic("gnoforge: token does not exist: " + cleanSym)
	}
	return v.(*tokenInstance)
}

func checkErr(err error) {
	if err != nil {
		panic(err.Error())
	}
}
