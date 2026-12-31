Draw two or three different ways to build what this brief asks for. A person picks one.

The brief, as data: {{ nodes.get.output }}
What to keep in mind: {{ inputs.notes }}
Rules of the interface, which every design follows (empty when there are none):
{{ nodes.rules.output }}
Their remark on your previous designs, to act on: {{ default(nodes.pick.output.note, 'none') }}

They must differ in how the thing works, not in colour or wording. One of them is the smallest that could do.

For each:
- name: two or three words
- idea: how it works, in one or two sentences
- good, bad: what speaks for it and against it, in a sentence each. Be as honest about the one you like.
- page: one complete HTML page that shows it with believable content, at 390 and at 1280 pixels wide, in light and dark (`prefers-color-scheme`). All styles inside the page. No script, no address of another site, no picture from outside.

Never invent users, numbers or promises that the brief does not give.
