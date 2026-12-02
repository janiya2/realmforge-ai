package gnoforge

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
)

func expectPanic(t *testing.T, fn func()) {
	panicked := false
	func() {
		defer func() {
			if recover() != nil {
				panicked = true
			}
		}()
		fn()
	}()
	uassert.True(t, panicked)
}

func TestLaunchTokenFaucetCooldownAndTransfer(cur realm, t *testing.T) {
	alice := testutils.TestAddress("alice")
	bob := testutils.TestAddress("bob")

	testing.SetOriginCaller(alice)
	LaunchToken(cross(cur), "Lanka Coin", "LKRX", 6, 1000000, 500)

	uassert.Equal(t, 1, TotalTokens())
	uassert.Equal(t, int64(1000000), TokenSupply("LKRX"))
	uassert.Equal(t, int64(1000000), TokenBalanceOf("LKRX", alice))

	// Bob's first faucet claim succeeds
	testing.SetOriginCaller(bob)
	FaucetClaim(cross(cur), "LKRX")
	uassert.Equal(t, int64(500), TokenBalanceOf("LKRX", bob))
	uassert.Equal(t, int64(1000500), TokenSupply("LKRX"))

	// Immediate second claim by Bob must panic due to per-wallet cooldown
	expectPanic(t, func() {
		FaucetClaim(cross(cur), "LKRX")
	})

	// Bob transfers to Alice
	TransferToken(cross(cur), "LKRX", alice, 200)
	uassert.Equal(t, int64(300), TokenBalanceOf("LKRX", bob))
	uassert.Equal(t, int64(1000200), TokenBalanceOf("LKRX", alice))
}

func TestPublishAuditHistoryValidationAndRender(cur realm, t *testing.T) {
	auditor := testutils.TestAddress("auditor")
	testing.SetOriginCaller(auditor)

	validHash1 := "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
	validHash2 := "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

	// Invalid hash must panic
	expectPanic(t, func() {
		PublishAudit(
			cross(cur),
			"gno.land/r/demo/defi/grc20factory",
			"fnv32:deadbeef",
			90,
			"VERIFIED_SECURE",
			"Invalid non-sha256 hash should be rejected.",
		)
	})

	// Two audits for the same target must preserve full append-only history (no overwrite)
	PublishAudit(
		cross(cur),
		"gno.land/r/demo/defi/grc20factory",
		validHash1,
		72,
		"REVIEW_RECOMMENDED",
		"Initial check found missing cooldown guard.",
	)
	PublishAuditWithEngine(
		cross(cur),
		"gno.land/r/demo/defi/grc20factory",
		validHash2,
		94,
		"VERIFIED_SECURE",
		"Fixed cooldown and validated arithmetic boundaries.",
		"gemini-2.5-flash+static-v2",
	)

	uassert.Equal(t, 2, TotalAudits())
	uassert.Equal(t, 2, GetAuditCountForTarget("gno.land/r/demo/defi/grc20factory"))

	summary := GetAuditSummary("gno.land/r/demo/defi/grc20factory")
	uassert.True(t, strings.Contains(summary, "VERIFIED_SECURE"))
	uassert.True(t, strings.Contains(summary, "rev=2/2"))

	renderedTarget := Render("audit/gno.land/r/demo/defi/grc20factory")
	uassert.True(t, strings.Contains(renderedTarget, "Audit History (2 Revisions)"))
	uassert.True(t, strings.Contains(renderedTarget, validHash1))
	uassert.True(t, strings.Contains(renderedTarget, validHash2))

	jsonOut := GetRegistryJSON()
	uassert.True(t, strings.Contains(jsonOut, validHash1))
	uassert.True(t, strings.Contains(jsonOut, validHash2))
	uassert.True(t, strings.Contains(jsonOut, "gemini-2.5-flash+static-v2"))
}
