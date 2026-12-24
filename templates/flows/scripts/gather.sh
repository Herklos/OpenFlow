# Prints source material for planning. `gather.sh activity` adds a week of commits.
set -eu
if [ "${1:-}" = activity ]; then
  echo "## Commits of the last 7 days"
  git log --since="7 days ago" --date=short --pretty='%ad %h %s' | head -100
fi
for dir in docs/roadmap docs/specs; do
  [ -d "$dir" ] || continue
  for file in "$dir"/*.md; do
    [ -f "$file" ] || continue
    printf '\n## %s\n' "$file"
    head -60 "$file"
  done
done
