export const STYLE = `:root { color-scheme: light dark; --line: light-dark(#c9ccd1, #3b4048); --quiet: light-dark(#565c66, #a5acb8); --page: light-dark(#fff, #14171b); --ink: light-dark(#14171b, #f2f4f7); --warn: light-dark(#8a4b00, #ffb85c) }
* { box-sizing: border-box }
body { margin: 0; background: var(--page); color: var(--ink); font: 17px/1.5 system-ui, sans-serif }
main { max-width: 640px; margin: 0 auto; padding: 20px 16px 64px }
h1 { font-size: 22px; margin: 0 0 16px }
h2 { font-size: 18px; margin: 0 }
p { margin: 8px 0 }
.quiet { color: var(--quiet); font-size: 15px }
.warn { color: var(--warn) }
.card { border: 1px solid var(--line); border-radius: 8px; padding: 16px; margin: 0 0 16px; overflow-wrap: anywhere }
button.card { display: block; width: 100%; text-align: left; background: none; color: inherit; font: inherit }
.text { white-space: pre-wrap; overflow-wrap: anywhere }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 14px; border: 1px solid var(--line); border-radius: 8px; padding: 12px }
label { display: block; margin: 16px 0 }
label > span { display: block; font-weight: 600 }
input, textarea, select { width: 100%; min-height: 48px; padding: 10px; font: inherit; color: inherit; background: var(--page); border: 1px solid var(--quiet); border-radius: 8px }
.act { display: block; width: 100%; min-height: 52px; margin: 12px 0 0; padding: 10px 16px; font: inherit; font-weight: 600; color: var(--ink); background: var(--page); border: 1px solid var(--ink); border-radius: 8px }
.act.main { background: var(--ink); color: var(--page) }
.act:disabled { opacity: .5 }
.number { font-size: 40px; letter-spacing: 6px; font-variant-numeric: tabular-nums }
:focus-visible { outline: 3px solid #2b7de9; outline-offset: 2px }
`
