Implement this task in your working directory.

Task:
{{ inputs.task }}

The project's check command is: {{ inputs.check }}
A script runs it on your work after you reply.

Read the files the task names first, and others when the change needs them. Start writing as soon as you know where the change goes.
Before you reply, look at `git status` and put back what the task does not call for, such as a lock file changed by an install.
If the task contradicts itself or cannot be done as it is written, leave the files as they were and begin your reply with `BLOCKED:` and the reason. A person reads it.

Notes from earlier steps of this run (empty on the first pass). Fix each cause they name.

Commit refused:
{{ nodes.commit.output.exit_code ? nodes.commit.output.stderr : '' }}

Check output when it failed:
{{ nodes.test.output.exit_code ? slice(nodes.test.output.stdout, -4000) : '' }}
{{ nodes.test.output.exit_code ? slice(nodes.test.output.stderr, -4000) : '' }}

Reviewer:
{{ nodes.review.output.verdict == 'reject' ? nodes.review.output.notes : '' }}

Person:
{{ nodes.approve.output.choice == 'changes' ? nodes.approve.output.note : '' }}
