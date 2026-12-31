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

{{ nodes.facts.output.commit == trim(nodes.commit.output.stdout) ? 'A script counted this about the change:\n' + nodes.facts.output.text + '\nFewer tests, a test that is switched off and a changed package file each need a reason in the task.' : '' }}
{{ inputs.fails_before ? 'This repairs a fault. A script ran its tests on the code as it was, and the check failed there. See for yourself that they fail because of the fault, and not because of something else, such as a name that did not exist yet.' : '' }}
{{ nodes.catch_up.visit > 0 && nodes.catch_up.output.unreviewed ? 'The branch held work after the last review that nobody had looked at. Look at all of the change again.' : nodes.catch_up.visit > 0 ? 'This work was approved before. Then ' + nodes.prepare.worktree.base + ' got other work, which is now merged into this branch, and the builder made the two fit together.' + (len(nodes.catch_up.output.conflicts) > 0 ? ' They conflicted in ' + join(nodes.catch_up.output.conflicts, ', ') + ': see that neither side was simply dropped.' : '') + ' See that both changes still do what they were made for.' : '' }}
{{ trim(default(inputs.rules, '')) ? 'Rules of this project, each learned from a fault. Look at the change with each of them, and name the id of the rule in `rule` when one is broken:\n' + trim(inputs.rules) : '' }}

{{ inputs.proof ? 'The command `' + inputs.proof + '` ran on this commit to show the work. It left ' + len(nodes.proof.artifacts) + ' files' + (len(nodes.proof.artifacts) > 0 ? ': ' + slice(join(pluck(nodes.proof.artifacts, 'name'), ', '), 0, 1500) : '') + '. Look at them. The end of what it printed:\n' + slice(nodes.proof.output.stdout, -3000) + '\nReject when it does not show what the task changes, or shows something wrong: a person decides on it.' : '' }}

What the builder says (a claim, not proof). It was written before a script, commit.sh, committed the changes as
the commit above, so where it says that they are not committed, they are by now:
{{ nodes.build.output.text }}

What you asked for in your last review of this work, or empty:
{{ nodes.review.output.verdict == 'reject' ? nodes.review.output.notes : '' }}

Look at the list of changed files too. A file the task does not call for (a lock file after an install, generated files, a reformatted neighbour) is a reason to reject: name it, and ask for it to be put back.

Verdict `accept`, `reject` (put the failing clause and what a fix must show in `notes`) or `blocked` (the check cannot run here).
Give each thing you found as one entry of `findings`, also when you accept: `weight` is `blocker` (wrong or unsafe), `should_fix` or `minor`, `where` the file and line, `what` what goes wrong. A `blocker` or `should_fix` means `reject`. Name only what you saw in this change.
When something made this review harder than it had to be, say in one sentence what, in `hindered`.
