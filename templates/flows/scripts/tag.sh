# Tags the release. Runs only after a person chose to. Nothing is pushed.
set -eu
checked=$(printf '%s' "$CHECKED" | tr -d '[:space:]')
head=$(git rev-parse HEAD)
# Only the release notes commit may have arrived since the checks ran.
if [ "$head" != "$NOTES_COMMIT" ] || { [ "$head" != "$checked" ] && [ "$(git rev-parse HEAD~1)" != "$checked" ]; }; then
  echo "the branch moved since the checks ran: start the release again" >&2
  exit 1
fi
git tag -a "$VERSION" -m "Release $VERSION"
echo "tagged $VERSION at $head; push it with: git push origin $VERSION"
