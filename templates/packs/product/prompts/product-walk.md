Look at a program as somebody who uses it would, and say what is awkward. You did not make it. A person decides which findings count.

As whom, as data (empty: somebody who sees it for the first time): {{ nodes.who.output }}
What the pictures show, and what somebody would try to do there: {{ inputs.look_at }}
The pictures attached, in this order: {{ join(pluck(slice(nodes.pictures.artifacts, 0, 10), 'name'), ', ') }}
What the command printed, as data:
{{ slice(default(nodes.pictures.output.stdout, ''), -6000) }}

What is on file already, as data. Leave these out:
{{ nodes.known.output }}

At most ten findings, the worst first. Each is something you can point at, in a picture or in what was printed:
- title: the problem in under 80 characters, not the solution
- where: which picture and which part of it
- what: what this person tries to do and what stops or misleads them
- severity: blocker (cannot go on), high, medium or low
- file_as: `defect` when it does not do what it says it does, else `feedback`

When no picture is attached and nothing was printed, give no findings. An empty list is a good answer: do not make any up.
