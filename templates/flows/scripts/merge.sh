# Merges the reviewed commit ($COMMIT) into $BASE in the main checkout. Runs only after a person chose to.
set -eu
[ -n "$COMMIT" ] || { echo "there is no commit to merge" >&2; exit 1; }
if git merge-base --is-ancestor "$COMMIT" HEAD; then echo "already merged"; exit 0; fi
branch=$(git symbolic-ref --quiet --short HEAD || echo "")
if git show-ref --verify --quiet "refs/heads/$BASE" && [ "$branch" != "$BASE" ]; then
  echo "the checkout is on '$branch', not on '$BASE': check out '$BASE' and retry" >&2
  exit 1
fi
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "the checkout has uncommitted changes: commit or stash them and retry" >&2
  exit 1
fi
if ! git diff --quiet "HEAD...$COMMIT" -- .flows; then
  echo "the commit changes .flows/: merge it by hand if you mean to" >&2
  exit 1
fi
if ! git merge --no-ff --no-edit "$COMMIT"; then
  git merge --abort 2>/dev/null || true
  echo "the merge has conflicts and was undone: merge $COMMIT by hand" >&2
  exit 1
fi
