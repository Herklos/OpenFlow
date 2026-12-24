# Commits what the builder left in its worktree and prints the commit id.
# stdout: the commit. stderr: the diffstat, or why the work is refused.
set -eu
git add -A
if ! git diff --cached --quiet; then git commit -q -m "$MESSAGE"; fi
if ! git diff --quiet "$BASE...HEAD" -- .flows; then
  echo "the branch changes .flows/, which a task may not do" >&2
  exit 1
fi
git diff --stat "$BASE...HEAD" >&2
git rev-parse HEAD
