# Helper for the v0/27 tests, on top of the v0/22 helper.
here=$(cd "$(dirname "$0")" && pwd)
. "$here/t22_lib.sh"
# absent <text>: the output must not hold the text.
absent() { echo "$OUT" | grep -iF -- "$1" >/dev/null && fail "unexpected '$1'"; return 0; }
# calm <id>: the card is read and confirmed, so a mark of the product reopen is cleared.
calm() { ok rederive "$1" --confirm ""; }
# product_tree: Product open; Billing proto; Login decided; Export paused; Reports stale; Archive postponed; Search rejected.
# The children are built under "what" so they can be decided, then moved under the open Product.
product_tree() {
  card product "Product"
  decided login "Login"
  decided search "Search"
  decided archive "Archive"
  decided reports "Reports"
  decided export "Export"
  decided basis "Basis"
  decided pbase "Pbase"
  ok link reports basis --type depends_on --why "reports takes from basis"
  ok link export pbase --type depends_on --why "export takes from pbase"
  ok reopen search --reason rejected --why "search lost"
  ok reopen archive --reason postponed --why "later"
  ok reopen export --reason invalidated --why "export is open"
  ok reopen reports --reason invalidated --why "reports is open"
  ok reopen pbase --reason postponed --why "pause export"
  ok reopen basis --reason invalidated --why "stale reports"
  for c in login search archive reports export; do ok move "$c" --parent product; done
  card billing "Billing" product
  ok status billing proto
}
