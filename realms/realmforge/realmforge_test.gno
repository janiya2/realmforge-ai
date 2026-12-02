package realmforge

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
	"gno.land/p/nt/ufmt/v0"
)

func expectPanic(t *testing.T, substr string, fn func()) {
	t.Helper()
	var panicVal any
	abortVal := revive(func() {
		defer func() {
			if r := recover(); r != nil {
				panicVal = r
			}
		}()
		fn()
	})
	caught := abortVal
	if caught == nil {
		caught = panicVal
	}
	uassert.True(t, caught != nil, "expected panic or cross-realm abort")
	if substr != "" {
		msg := ufmt.Sprintf("%v", caught)
		uassert.True(t, strings.Contains(msg, substr), ufmt.Sprintf("expected %q in panic %q", substr, msg))
	}
}

func TestLaunchTokenFaucetCooldownCapAndTransfer(cur realm, t *testing.T) {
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
	expectPanic(t, "faucet cooldown active", func() {
		FaucetClaim(cross(cur), "LKRX")
	})

	// Admin caps faucet emission to already-minted 500; a different user (charlie) must fail cap
	testing.SetOriginCaller(alice)
	SetFaucetCap(cross(cur), "LKRX", 500)
	charlie := testutils.TestAddress("charlie")
	testing.SetOriginCaller(charlie)
	expectPanic(t, "lifetime faucet emission cap reached", func() {
		FaucetClaim(cross(cur), "LKRX")
	})

	// Bob transfers to Alice
	testing.SetOriginCaller(bob)
	TransferToken(cross(cur), "LKRX", alice, 200)
	uassert.Equal(t, int64(300), TokenBalanceOf("LKRX", bob))
	uassert.Equal(t, int64(1000200), TokenBalanceOf("LKRX", alice))

	// Boundary-value tests: faucet values causing int64 cap overflow must panic cleanly
	expectPanic(t, "safe int64 supply-cap boundary", func() {
		LaunchToken(cross(cur), "Overflow Coin", "OVF1", 6, 0, MaxSafeFaucetDrip+1)
	})
	expectPanic(t, "safe int64 supply-cap boundary", func() {
		LaunchToken(cross(cur), "Max Int Coin", "OVF2", 6, 0, MaxInt64)
	})
}

func TestPublishAuditHistoryBadgeDerivationAndPagination(cur realm, t *testing.T) {
	auditor := testutils.TestAddress("auditor")
	testing.SetOriginCaller(auditor)

	validSource1 := "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
	validSource2 := "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
	validReport2 := "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"

	// Non-origin nested calls must be blocked by runtime.AssertOriginCall()
	expectPanic(t, "invalid non-origin call", func() {
		PublishAudit(
			cross(cur),
			"gno.land/r/demo/defi/grc20factory",
			validSource1,
			90,
			"VERIFIED_SECURE",
			"Non-origin closure invocation should abort.",
		)
	})

	// Invalid non-sha256 hash must be rejected by audit validation
	expectPanic(t, "valid sha256:<64-hex>", func() {
		publishAuditInternal(
			cur,
			"gno.land/r/demo/defi/grc20factory",
			"fnv32:deadbeef",
			"",
			90,
			"Invalid non-sha256 hash should be rejected.",
			"realmforge-ide-self-attested",
			"",
		)
	})

	// Caller trying to force VERIFIED_SECURE on low score 50 must still derive HIGH_RISK on-chain
	PublishAudit(
		cross(cur),
		"gno.land/r/demo/defi/grc20factory",
		validSource1,
		50,
		"VERIFIED_SECURE",
		"Spoofed badge should be ignored in favor of on-chain HIGH_RISK.",
	)
	summary1 := GetAuditSummary("gno.land/r/demo/defi/grc20factory")
	uassert.True(t, strings.Contains(summary1, "HIGH_RISK"))
	uassert.True(t, !strings.Contains(summary1, "VERIFIED_SECURE"))

	// Second audit with server-linked report hash & provenance sig derives SELF_ATTESTED_PASS
	PublishAuditAttested(
		cross(cur),
		"gno.land/r/demo/defi/grc20factory",
		validSource2,
		validReport2,
		94,
		"Fixed cooldown, bounds, and state checks.",
		"gemini-2.5-flash+static-v3",
		"hmac-sha256:deadbeefcafebabe",
	)

	uassert.Equal(t, 2, TotalAudits())
	uassert.Equal(t, 2, GetAuditCountForTarget("gno.land/r/demo/defi/grc20factory"))

	summary2 := GetAuditSummary("gno.land/r/demo/defi/grc20factory")
	uassert.True(t, strings.Contains(summary2, "SELF_ATTESTED_PASS"))
	uassert.True(t, strings.Contains(summary2, "AI_REPORT_LINKED"))
	uassert.True(t, strings.Contains(summary2, "rev=2/2"))

	// Verify pagination returns ordered slices accurately
	pageOne := GetAuditHistoryPage("gno.land/r/demo/defi/grc20factory", 0, 1)
	uassert.True(t, strings.Contains(pageOne, `"total":2`))
	uassert.True(t, strings.Contains(pageOne, validSource2))
	uassert.True(t, !strings.Contains(pageOne, validSource1))

	pageTwo := GetAuditHistoryPage("gno.land/r/demo/defi/grc20factory", 1, 1)
	uassert.True(t, strings.Contains(pageTwo, validSource1))

	renderedTarget := Render("audit/gno.land/r/demo/defi/grc20factory")
	uassert.True(t, strings.Contains(renderedTarget, "Audit History (2 Revisions)"))
	uassert.True(t, strings.Contains(renderedTarget, validSource1))
	uassert.True(t, strings.Contains(renderedTarget, validSource2))
	uassert.True(t, strings.Contains(renderedTarget, validReport2))
}
