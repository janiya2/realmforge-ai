package gnoforge

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/uassert/v0"
)

func TestLaunchTokenFaucetAndTransfer(cur realm, t *testing.T) {
	alice := testutils.TestAddress("alice")
	bob := testutils.TestAddress("bob")

	testing.SetOriginCaller(alice)
	LaunchToken(cross(cur), "Lanka Coin", "LKRX", 6, 1000000, 500)

	uassert.Equal(t, 1, TotalTokens())
	uassert.Equal(t, int64(1000000), TokenSupply("LKRX"))
	uassert.Equal(t, int64(1000000), TokenBalanceOf("LKRX", alice))

	// Bob claims from faucet
	testing.SetOriginCaller(bob)
	FaucetClaim(cross(cur), "LKRX")
	uassert.Equal(t, int64(500), TokenBalanceOf("LKRX", bob))
	uassert.Equal(t, int64(1000500), TokenSupply("LKRX"))

	// Bob transfers to Alice
	TransferToken(cross(cur), "LKRX", alice, 200)
	uassert.Equal(t, int64(300), TokenBalanceOf("LKRX", bob))
	uassert.Equal(t, int64(1000200), TokenBalanceOf("LKRX", alice))
}

func TestPublishAuditAndRender(cur realm, t *testing.T) {
	auditor := testutils.TestAddress("auditor")
	testing.SetOriginCaller(auditor)

	PublishAudit(
		cross(cur),
		"gno.land/r/demo/defi/grc20factory",
		"sha256:9f86d081884c7d659a2feaa0c55ad015",
		94,
		"VERIFIED_SECURE",
		"Checked auth boundaries and grc20 overflow safety.",
	)

	uassert.Equal(t, 1, TotalAudits())
	summary := GetAuditSummary("gno.land/r/demo/defi/grc20factory")
	uassert.True(t, strings.Contains(summary, "VERIFIED_SECURE"))
	uassert.True(t, strings.Contains(summary, "score=94/100"))

	rendered := Render("")
	uassert.True(t, strings.Contains(rendered, "Lanka Coin"))
	uassert.True(t, strings.Contains(rendered, "VERIFIED_SECURE"))

	jsonOut := GetRegistryJSON()
	uassert.True(t, strings.Contains(jsonOut, "LKRX"))
	uassert.True(t, strings.Contains(jsonOut, "9f86d081884c7d659a2feaa0c55ad015"))
}
