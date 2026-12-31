{{ trim(default(nodes.commit.output.stdout, '')) ? 'You have worked on this task before. That work is committed on this branch as ' + trim(nodes.commit.output.stdout) + ': build on it. This round fixes what is named below.' : nodes.commit.visit > 0 ? 'You have worked on this task before, in this working directory: build on that work. This round fixes what is named below.' : 'Implement this task in your working directory.' }}

Task:
{{ inputs.task }}

The project's check command is: {{ inputs.check }}
{{ inputs.quick ? 'A quicker one runs before it, and it alone when it fails: ' + inputs.quick : '' }}
A script runs it on your work after you reply.
{{ inputs.proof ? 'Then `' + inputs.proof + '` runs, to show the work to the person who decides: what it prints, and the files it leaves in the folder $PROOF_DIR. It must show what this task changes. When it does not, and it is a script of this project, extend it.' : '' }}
{{ inputs.fails_before ? 'This repairs a fault. The test files you add or change are also run on the code as it was, without the rest of your change, and the check has to fail there: write a test that shows the fault, in the files where this project keeps its tests.' : '' }}
{{ trim(default(nodes.prepare.output.stdout, '')) }}

Read the files the task names first, and others when the change needs them. Start writing as soon as you know where the change goes.
Before you reply, look at `git status` and put back what the task does not call for, such as a lock file changed by an install.
If the task contradicts itself or cannot be done as it is written, leave the files as they were and begin your reply with `BLOCKED:` and the reason. A person reads it.
When something made this work harder than it had to be (a tool that failed, a fact you had to search for, an instruction that was wrong or unclear), end your reply with one line that begins with `HINDERED:` and says what. Leave the line out when nothing did.
{{ nodes.commit.visit > 0 ? '\nNotes from earlier steps of this run. Fix each cause they name.' : '' }}
{{ nodes.commit.error ? '\nCommit refused:\n' + (nodes.commit.error.code == 'exit_code' ? or(trim(nodes.commit.output.stderr), nodes.commit.error.message) : nodes.commit.error.message) : '' }}
{{ nodes.test.error ? '\nCheck output when it failed:\n' + (nodes.test.error.code == 'exit_code' ? trim(slice(nodes.test.output.stdout, -4000) + '\n' + slice(nodes.test.output.stderr, -4000)) : nodes.test.error.message) : '' }}
{{ nodes.proof.error && !nodes.test.error ? '\nThe command that shows the work failed:\n' + (nodes.proof.error.code == 'exit_code' ? trim(slice(nodes.proof.output.stdout, -3000) + '\n' + slice(nodes.proof.output.stderr, -3000)) : nodes.proof.error.message) : '' }}
{{ nodes.review.output.verdict == 'reject' ? '\nReviewer:\n' + nodes.review.output.notes : '' }}
{{ nodes.approve.output.choice == 'changes' ? '\nPerson:\n' + or(nodes.approve.output.note, 'sent the work back without a note') : '' }}
{{ nodes.catch_up.visit > 0 && nodes.catch_up.output.round == nodes.build.visit - 1 && len(nodes.catch_up.output.conflicts) > 0 ? '\nThis work was approved, but ' + nodes.prepare.worktree.base + ' has got other work since, and the two conflict. A merge is open in your working directory. These files conflict:\n' + join(nodes.catch_up.output.conflicts, '\n') + '\nResolve each so that both changes do what they were made for, and take git\'s marks out. A picture, or a file that one side deleted, has no marks. When a file is right just as one side has it, run git add or git rm on it, or it counts as not decided. Read the other change with: git log -p HEAD..MERGE_HEAD. Do not commit and do not end the merge with git merge --abort: a script commits it.' : '' }}
{{ nodes.catch_up.visit > 0 && nodes.catch_up.output.round == nodes.build.visit - 1 && nodes.catch_up.output.unreviewed ? '\nThis branch holds more than ' + trim(nodes.commit.output.stdout) + ', the last commit that was reviewed: other commits, or a merge that was not ended. Look with git status and git log -p, finish what is half done, and take out what the task does not call for. All of it is reviewed again.' : '' }}
{{ nodes.catch_up.visit > 0 && nodes.catch_up.output.round == nodes.build.visit - 1 && !nodes.catch_up.output.unreviewed && nodes.retest.error && len(nodes.catch_up.output.conflicts) == 0 ? '\nThis work was approved, but ' + nodes.prepare.worktree.base + ' has got other work since. That is merged into this branch now, and the check fails on both together. Make them work together:\n' + (nodes.retest.error.code == 'exit_code' ? trim(slice(nodes.retest.output.stdout, -4000) + '\n' + slice(nodes.retest.output.stderr, -4000)) : nodes.retest.error.message) : '' }}
