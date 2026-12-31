# Commits what the builder left in its worktree and prints the commit id.
# stdout: the commit. stderr: the diffstat, or why the work is refused.
# $MESSAGE: its first line is the commit message. A later round of the same work says which one it is.
# $SUBJECT: the start of that line when it is too long for a subject. It is cut at a word, and the body has the whole line.
# Exit 3: the branch changes nothing. Exit 4: nothing new since $PREVIOUS, the commit that was sent back.
set -eu
# A file that both sides changed and that is still exactly one side's was not looked at: a picture, or a file that one side
# deleted, has no marks to take out. `git add` or `git rm` says that it was meant.
if git rev-parse --verify --quiet MERGE_HEAD >/dev/null; then
  untouched=$(git -c core.quotePath=false ls-files --unmerged | while IFS= read -r line; do
    path=${line#*"	"}
    entry=${line%%"	"*}
    entry=${entry#* }
    [ "${entry#* }" != 1 ] || continue
    if [ -d "$path" ] || { [ -f "$path" ] && [ "$(git hash-object -- "$path")" = "${entry% *}" ]; }; then printf '%s\n' "$path"; fi
  done | sort -u)
  if [ -n "$untouched" ]; then
    echo "both sides changed these files, and each is still as one side left it. Decide on each: make it what both want, or run git add (or git rm) on it when it is right as it is:" >&2
    printf '%s\n' "$untouched" >&2
    exit 1
  fi
fi
# OpenBoard's log is not the work of the builder.
git add -A -- . ':(exclude).board/log'
# A merge that catch-up.mjs left open for the builder ends with this commit, once git's marks are gone from the files.
merging=
if git rev-parse --verify --quiet MERGE_HEAD >/dev/null; then merging=1; fi
other=
if [ -n "$merging" ]; then other=MERGE_HEAD
else
  # Or the builder ended it, against what it was told.
  other=$(git rev-list --merges --first-parent -n 1 "$BASE..HEAD")
  [ -z "$other" ] || other=$other^2
fi
if [ -n "$other" ]; then
  # What came unchanged from the other side may hold such lines for a reason, as a test of a merge tool does.
  marks=$(git diff --cached --name-only --diff-filter=d -z "$other" | xargs -0 sh -c '[ $# = 0 ] || git --literal-pathspecs grep --cached -lE "^(<{7}|>{7}) " -- "$@"' sh || :)
  if [ -n "$marks" ]; then
    echo "these files still have the marks of a conflict (<<<<<<< and >>>>>>>). Resolve each, keeping what both sides want:" >&2
    printf '%s\n' "$marks" >&2
    exit 1
  fi
fi
if [ -n "$merging" ] || ! git diff --cached --quiet; then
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
  round=$(($(git rev-list --count --no-merges "$BASE..HEAD") + 1))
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
