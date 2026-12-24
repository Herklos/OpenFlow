# Backlog

Ideas agreed on but not built. The flow format rejects unknown keys, so each of these can add its own key later without breaking existing files.

## Flow groups (domains) with their own screens

Flows can be grouped into a field or domain, and each flow or domain declares one or more screens to follow its work: the regular graph, a board, connectors, and others.

- A group would be a file of its own that lists its flows, so a flow does not have to name its group and may belong to several.
- Every screen reads the same thing: runs, folded from `events.ndjson`. A board screen maps node status to columns; the graph screen is what exists today.
- The web server already returns whole run states rather than graph-only payloads, so a new screen needs no new engine data.
