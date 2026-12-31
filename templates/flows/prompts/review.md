Review the work on this branch against the task. You did not write it.

Task:
{{ inputs.task }}

Commit under review: {{ trim(nodes.commit.output.stdout) }}
Base: {{ nodes.prepare.worktree.base }}
Read the change with: git diff {{ nodes.prepare.worktree.base }}...{{ trim(nodes.commit.output.stdout) }}
The check command is `{{ inputs.check }}`. It passed in a script. Run it yourself too.
{{ trim(default(nodes.prepare.output.stdout, '')) }}
Do not change any file: a review that leaves the tree changed fails. If the check would write files
git does not ignore, rely on the script's run and say so.

What the builder says (a claim, not proof). It was written before a script, commit.sh, committed the changes as
the commit above, so where it says that they are not committed, they are by now:
{{ nodes.build.output.text }}

What you asked for in your last review of this work, or empty:
{{ nodes.review.output.verdict == 'reject' ? nodes.review.output.notes : '' }}

Look at the list of changed files too. A file the task does not call for (a lock file after an install, generated files, a reformatted neighbour) is a reason to reject: name it, and ask for it to be put back.

Verdict `accept`, `reject` (put the failing clause and what a fix must show in `notes`) or `blocked` (the check cannot run here).
