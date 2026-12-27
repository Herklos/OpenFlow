Review the work on this branch against the task. You did not write it.

Task:
{{ inputs.task }}

Commit under review: {{ trim(nodes.commit.output.stdout) }}
Base: {{ nodes.build.worktree.base }}
Read the change with: git diff {{ nodes.build.worktree.base }}...{{ trim(nodes.commit.output.stdout) }}
The check command is `{{ inputs.check }}`. It passed in a script. Run it yourself too.
Do not change any file: a review that leaves the tree changed fails. If the check would write files
git does not ignore, rely on the script's run and say so.

What the builder says (a claim, not proof):
{{ nodes.build.output.text }}

What you asked for in your last review of this work, or empty:
{{ nodes.review.output.verdict == 'reject' ? nodes.review.output.notes : '' }}

Verdict `accept`, `reject` (put the failing clause and what a fix must show in `notes`) or `blocked` (the check cannot run here).
