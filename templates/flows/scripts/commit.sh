# Commits what the builder left in its worktree and prints the commit id.
# stdout: the commit. stderr: the diffstat, or why the work is refused.
# $MESSAGE: its first line is the commit message. A later round of the same work says which one it is.
# Exit 3: the branch changes nothing. Exit 4: nothing new since $PREVIOUS, the commit that was sent back.
set -eu
# OpenBoard's log is not the work of the builder.
git add -A -- . ':(exclude).board/log'
if ! git diff --cached --quiet; then
  line=$(printf '%s\n' "$MESSAGE" | sed -n '/[^[:space:]]/{s/^[[:space:]]*//;s/[[:space:]]*$//;p;q;}')
  round=$(($(git rev-list --count "$BASE..HEAD") + 1))
  [ "$round" = 1 ] || line="$line (round $round)"
  git commit -q -m "$line"
fi
if ! git diff --quiet "$BASE...HEAD" -- .flows; then
  echo "the branch changes .flows/, which a task may not do" >&2
  exit 1
fi
if git diff --quiet "$BASE...HEAD"; then
  echo "the builder changed nothing: the branch has no difference from $BASE" >&2
  exit 3
fi
git diff --stat "$BASE...HEAD" >&2
git rev-parse HEAD
if [ "$(git rev-parse HEAD)" = "${PREVIOUS:-}" ]; then
  echo "the builder changed nothing after the work was sent back" >&2
  exit 4
fi
