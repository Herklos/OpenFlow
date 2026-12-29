// The files of the phone's page. They are the same for everyone and hold nothing of the project.
import { SCRIPT } from "./script.ts"
import { STYLE } from "./style.ts"
import { WORKER } from "./worker.ts"

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>OpenFlow</title>
<link rel="icon" href="data:,">
<link rel="manifest" href="/app.webmanifest" crossorigin="use-credentials">
<link rel="stylesheet" href="/app.css">
<script type="module" src="/app.js"></script>
</head>
<body><main id="main" aria-live="polite"></main></body>
</html>
`

const js = "text/javascript; charset=utf-8"

export const PAGE: Record<string, { type: string; body: string }> = {
  "/": { type: "text/html; charset=utf-8", body: HTML },
  "/app.js": { type: js, body: SCRIPT },
  "/worker.js": { type: js, body: WORKER },
  "/app.css": { type: "text/css; charset=utf-8", body: STYLE },
  "/app.webmanifest": { type: "application/manifest+json", body: JSON.stringify({ name: "OpenFlow", short_name: "OpenFlow", start_url: "/", display: "standalone" }) },
}
