Implement this task in your working directory.

Task:
{{ inputs.task }}

The project's check command is: {{ inputs.check }}
A script runs it on your work after you reply.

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
