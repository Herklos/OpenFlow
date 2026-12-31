# Runs the command that shows the work ($PROOF) in the current directory, for the person who decides on the merge.
# stdout: what the command prints, and last, once it has worked, which commit it shows. Files it leaves in $PROOF_DIR, such as screenshots, are
# kept with the run and shown beside the question. A command that prints nothing and leaves no file fails.
# What it shows is not judged here: that is for the reviewer and the person.
set -u
# Another command in it must not take the settings of this step for its own.
command=$PROOF
commit=$(git rev-parse HEAD) || exit 1
unset PROOF
# In the working directory, where the engine looks for files to keep, and ignored by git through a file of its own:
# it is never committed and never counts as a change.
folder=$PWD/.openflow-proof
PROOF_DIR=$folder/files
export PROOF_DIR
rm -rf "$folder"
mkdir -p "$PROOF_DIR" && echo '*' >"$folder/.gitignore" || exit 1
said=$(mktemp) || exit 1
trap 'rm -f "$said"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# `tee` would hide how the command ended.
sh -c "$command" </dev/null >"$said"
code=$?
cat "$said"
[ "$code" = 0 ] || { echo "the proof command failed: $command" >&2; exit "$code"; }
[ -s "$said" ] || [ -n "$(find "$PROOF_DIR" -type f)" ] || { echo "the proof command printed nothing and left no file in \$PROOF_DIR: $command" >&2; exit 1; }
[ "$(git rev-parse HEAD)" = "$commit" ] || { echo "the proof command moved the branch away from $commit, so it shows something else: $command" >&2; exit 1; }
# Such as code the check generates. Said, so that nobody takes the pictures for those of the commit alone.
changed=$(git -c core.quotePath=false status --porcelain -- . ':(exclude).board/log' ':(exclude).flows/records' | cut -c4- | head -10)
[ -z "$changed" ] || printf 'These files were not as in the commit:\n%s\n' "$changed"
echo "Commit $commit"
