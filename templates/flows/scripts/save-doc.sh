# Saves stdin as $DIR/<date>-<title>.md, commits that one file and prints {"path","commit"}.
set -eu
case "$DIR" in
  ""|/*|*..*|.flows*|.git*|*[!A-Za-z0-9_./-]*) echo "not a folder inside the project: $DIR" >&2; exit 1 ;;
esac
slug=$(printf '%s' "$TITLE" | tr 'A-Z\n' 'a-z-' | LC_ALL=C tr -cs 'a-z0-9' '-' | cut -c1-60 | sed 's/^-*//; s/-*$//')
[ -n "$slug" ] || slug=document
body=$(cat)
[ -n "$body" ] || { echo "the document is empty" >&2; exit 1; }
mkdir -p "$DIR"
base="$DIR/$(date -u +%Y-%m-%d)-$slug"
path="$base.md"
n=1
while [ -e "$path" ] && [ "$(cat "$path")" != "$body" ]; do
  n=$((n + 1))
  path="$base-$n.md"
done
printf '%s\n' "$body" > "$path"
git add -- "$path"
if ! git diff --cached --quiet -- "$path"; then git commit -q -m "docs: add $path" -- "$path"; fi
printf '{"path":"%s","commit":"%s"}\n' "$path" "$(git rev-parse HEAD)"
