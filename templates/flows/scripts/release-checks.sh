# Release checks. stdout: the commits to release. stderr: the checked commit id, alone, on success.
set -eu
fail() { echo "$1" >&2; exit 1; }
git check-ref-format "refs/tags/$VERSION" || fail "not a valid tag name: $VERSION"
git rev-parse --verify --quiet "refs/tags/$VERSION" >/dev/null && fail "the tag $VERSION already exists"
# The log of OpenBoard and the records change while flows run: they do not hold a release up.
git diff --quiet -- . ':(exclude).board/log' ':(exclude).flows/records' && git diff --cached --quiet || fail "the checkout has uncommitted changes"
head=$(git rev-parse HEAD)
# The check's own output goes to a file: stderr is kept for the commit id.
log=$(mktemp)
trap 'rm -f "$log"' EXIT
if ! sh -c "$CHECK" >"$log" 2>&1; then
  tail -c 4000 "$log" >&2
  fail "the check failed: $CHECK"
fi
last=$(git describe --tags --abbrev=0 2>/dev/null || true)
git log --pretty='%h %s' ${last:+"$last..HEAD"} | head -200
echo "$head" >&2
