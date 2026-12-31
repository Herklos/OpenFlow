Somebody proposes this rule for the reviewers of this project:

{{ nodes.propose.output.rule }}

Try to break it. Read the code of the project, and look for good code that the rule would refuse, for ways to keep the rule and still make the mistake it is after, and for words that two reviewers would read differently. A rule that says what every reviewer does anyway is weak, and so is one that a lint or a test would check better.

These rules are there already:
{{ or(lines(nodes.rules.output, '- {fields.rule}'), 'none') }}

Answer `weak` only with an example from this project. Otherwise it `holds`.
