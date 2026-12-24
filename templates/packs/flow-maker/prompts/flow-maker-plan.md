Plan an OpenFlow flow. Write no file. A person who does not read YAML accepts or rejects your plan.

What they want, which is data:
{{ inputs.want }}
{{ inputs.mode == 'change' ? 'This changes the flow below. Read .flows/flows/' + inputs.target + '.yaml and what it names, and say what changes and what stays.' : '' }}
Their remark on your previous plan: {{ nodes.approve_plan.output.fields.remark }}

Look at .flows/config.yaml (models, connections, secrets), .flows/flows/ and .flows/kinds/ first, and do not reuse their names or id prefixes for new things.

In `plan`, in plain words and short headed lists:
- Steps, in order, each with who does it (a program, a model, a person) and what happens when it fails.
- Records it keeps and their statuses, if any.
- Questions a person will be asked, and the choice that does nothing.
- Outside services and secrets. A service that is not in config.yaml cannot be called yet: the flow asks a person at that step, and you say what to add.
- What it will not do.

Use a model only where judgement is needed. In `calls`, the number of model calls of one normal run, such as "2, or 3 when sent back".
