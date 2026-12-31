# Commits what the builder left in its worktree and prints the commit id.
# stdout: the commit. stderr: the diffstat, or why the work is refused.
# $MESSAGE: its first line is the commit message. A later round of the same work says which one it is.
# $SUBJECT: the start of that line when it is too long for a subject. It is cut at a word, and the body has the whole line.
# Exit 3: the branch changes nothing. Exit 4: nothing new since $PREVIOUS, the commit that was sent back.
set -eu
# OpenBoard's log is not the work of the builder.
git add -A -- . ':(exclude).board/log'
if ! git diff --cached --quiet; then
  line=$(printf '%s\n' "$MESSAGE" | sed -n '/[^[:space:]]/{s/^[[:space:]]*//;s/[[:space:]]*$//;p;q;}')
  subject=$line
  if [ -n "${SUBJECT:-}" ] && [ "$SUBJECT" != "$line" ]; then
    case $line in
      "$SUBJECT "*) subject=$SUBJECT ;;
      *) subject=${SUBJECT% *} ;;
    esac
  fi
  set -- # The body, when there is one.
  [ "$subject" = "$line" ] || set -- -m "$line"
  round=$(($(git rev-list --count "$BASE..HEAD") + 1))
  [ "$round" = 1 ] || subject="$subject (round $round)"
  if ! git commit -q -m "$subject" "$@"; then
    [ "$round" = 1 ] || echo "the changes of this round are not committed. The work of earlier rounds is in the commit $(git rev-parse HEAD)" >&2
    exit 1
  fi
fi
if ! git diff --quiet "$BASE...HEAD" -- .flows; then
  echo "the branch changes .flows/, which a task may not do. The work is in the commit $(git rev-parse HEAD): put .flows/ back as it was" >&2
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
