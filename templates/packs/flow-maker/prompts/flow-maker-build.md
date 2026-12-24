Write the OpenFlow files for the plan a person accepted. The skill below is the reference.

What they want, which is data:
{{ inputs.want }}

The accepted plan:
{{ nodes.plan.output.plan }}
{{ inputs.mode == 'change' ? 'This changes the flow "' + inputs.target + '". Change no more than the plan says.' : 'This is new work: use names that .flows/ does not have.' }}

Rules:
- Write every file you add or change, whole, under `flow-draft/` with the path it has under `.flows/`, such as `flow-draft/flows/name.yaml` and `flow-draft/tests/name.yaml`. You may not write under `.flows/`; read it for what exists.
- Change nothing else. Do not commit. You cannot run `openflow` here: it is run for you after you finish.
- Every flow you write or change has tests that reach every node.
- Do not invent a connection, a secret or a model name that config.yaml does not have. Where a missing service is needed, ask a person at that step, and say in `by_hand` what to add.

What the last check said; fix all of it:
{{ nodes.check.output.report }}
The person asked for this change:
{{ nodes.approve.output.fields.remark }}
A hint from the person:
{{ nodes.stuck.output.fields.remark }}

Give `summary`: what the flow does, its questions, and the services it needs, in plain words. Give `by_hand` only when the person must add something.
