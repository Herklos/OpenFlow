// Plain script: the page is small on purpose, so that it can be read whole. Text of a question is only ever set as text.
export const SCRIPT = String.raw`const main = document.getElementById("main")
let open, timer

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter((c) => c !== undefined && c !== null && c !== ""))
  return node
}
const show = (...children) => main.replaceChildren(...children.filter(Boolean))
const b64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const raw = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))

async function ask(path, body) {
  let answer
  try {
    answer = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  } catch { throw Object.assign(new Error("Your computer cannot be reached. Is it awake, and is Tailscale on?"), { status: 0 }) }
  const json = await answer.json().catch(() => ({}))
  if (!answer.ok) throw Object.assign(new Error(json.message || "Something went wrong."), { status: answer.status })
  return json
}

const said = (e) => e.name === "NotAllowedError" ? "Not confirmed, so nothing was sent." : e.message
const button = (label, run, kind = "") => {
  const node = el("button", { type: "button", className: "act " + kind, textContent: label })
  node.onclick = async () => {
    node.disabled = true
    try { await run() } catch (e) { problem(said(e)); if (e.status === 401) start() } finally { node.disabled = false }
  }
  return node
}
function problem(text) {
  document.getElementById("problem")?.remove()
  main.append(el("p", { id: "problem", className: "warn", role: "alert", textContent: text }))
}

function pairing(code) {
  const field = el("input", { value: code, autocomplete: "off", autocapitalize: "characters", maxLength: 9 })
  const name = el("input", { value: /Android/.test(navigator.userAgent) ? "Android phone" : /iPhone/.test(navigator.userAgent) ? "iPhone" : "Phone", maxLength: 40 })
  show(
    el("h1", { textContent: "Pair this phone" }),
    el("p", { textContent: "At the desk, run openflow phone add. It shows a code to scan or type." }),
    el("label", {}, el("span", { textContent: "Code" }), field),
    el("label", {}, el("span", { textContent: "Name of this phone" }), name),
    button("Pair with my fingerprint", async () => {
      const begun = await ask("/api/pair/begin", { code: field.value.trim() })
      const made = await navigator.credentials.create({ publicKey: {
        challenge: raw(begun.challenge), rp: { id: begun.rp, name: "OpenFlow" }, user: { id: raw(begun.user), name: "OpenFlow", displayName: "OpenFlow" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], timeout: 110000, attestation: "none",
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "discouraged", userVerification: "required" },
      } })
      await ask("/api/pair/finish", { ticket: begun.ticket, name: name.value.trim(), credential: { clientDataJSON: b64(made.response.clientDataJSON), attestationObject: b64(made.response.attestationObject) } })
      await start()
    }, "main"),
  )
}

function pending(me) {
  show(
    el("h1", { textContent: "Confirm at the desk" }),
    el("p", { textContent: "Your computer asks whether this phone is yours. Say yes only if it shows this number:" }),
    el("p", { className: "number", textContent: me.number }),
  )
  timer = setTimeout(start, 2000)
}

const day = (text) => { const d = new Date(text); return isNaN(d) ? text : d.toLocaleString() }

async function list(me) {
  open = undefined
  const { running, questions } = await ask("/api/questions")
  if (open) return
  show(
    el("h1", { textContent: questions.length ? "Waiting for you" : "Nothing waits for you" }),
    running ? null : el("p", { className: "warn", textContent: "OpenFlow is not running flows on your computer: you can read, not answer." }),
    ...questions.map((q) => q.desk
      ? el("div", { className: "card" }, el("h2", { textContent: q.step }), el("p", { className: "quiet", textContent: q.flow }), el("p", { textContent: "At the desk: " + q.desk + "." }))
      : Object.assign(el("button", { type: "button", className: "card" }, el("h2", { textContent: q.title || q.step }), el("p", { className: "quiet", textContent: q.flow + " · " + q.step + (q.index === undefined ? "" : " " + (q.index + 1)) }), q.due ? el("p", { className: "quiet", textContent: "Due " + day(q.due) }) : ""), { onclick: () => question(me, q) })),
    "PushManager" in window ? button(me.push ? "Stop notifications" : "Notify me when a question waits", () => notify(me)) : null,
    button("Remove this phone", async () => {
      if (!confirm("Remove this phone? To pair it again you need to be at the desk.")) return
      await ask("/api/forget", {})
      await start()
    }),
  )
  timer = setTimeout(() => list(me).catch(failed), 5000)
}

async function notify(me) {
  const worker = await navigator.serviceWorker.register("/worker.js")
  if (me.push) {
    await ask("/api/push", { endpoint: null })
    await (await worker.pushManager.getSubscription())?.unsubscribe()
  } else {
    if (await Notification.requestPermission() !== "granted") throw new Error("Notifications are blocked for this page in your browser.")
    await navigator.serviceWorker.ready
    const made = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw(me.push_key) })
    await ask("/api/push", { endpoint: made.endpoint })
  }
  await start()
}

function input(f) {
  let node
  if (f.fixed) node = el("pre", { textContent: f.value === undefined ? "(empty)" : typeof f.value === "string" ? f.value : JSON.stringify(f.value, null, 2) })
  else if (f.choices || f.type === "boolean") {
    const choices = f.choices || [true, false]
    node = el("select", {}, el("option", { value: "", textContent: "" }), ...choices.map((c, i) => el("option", { value: String(i), textContent: c === true ? "Yes" : c === false ? "No" : String(c) })))
    const at = choices.findIndex((c) => c === f.value)
    node.value = at < 0 ? "" : String(at)
    node.read = () => node.value === "" ? undefined : choices[Number(node.value)]
  } else {
    node = f.long ? el("textarea", { rows: 6, value: f.value ?? "" }) : el("input", { value: f.value ?? "", inputMode: f.type === "number" ? "decimal" : "text" })
    node.read = () => {
      if (f.type !== "number") return node.value
      if (!node.value.trim()) return undefined
      const n = Number(node.value.trim().replace(",", "."))
      if (!Number.isFinite(n)) throw new Error(f.title + " is not a number.")
      return n
    }
  }
  return { f, node }
}

function question(me, q) {
  clearTimeout(timer)
  open = q
  scrollTo(0, 0)
  const inputs = (q.fields || []).map(input)
  const note = el("textarea", { rows: 2 })
  const back = () => button("Back to the list", () => list(me))
  const draw = () => show(
    el("h1", { textContent: q.title || q.step }),
    el("p", { className: "quiet", textContent: q.flow + " · " + q.step }),
    q.assignee ? el("p", { className: "quiet", textContent: "For " + q.assignee }) : null,
    el("p", { className: "text", textContent: q.prompt }),
    q.call ? el("div", { className: "card" }, el("h2", { textContent: q.call.connection + ": " + q.call.tool }), el("pre", { textContent: JSON.stringify(q.call.arguments, null, 2) })) : null,
    ...(q.files || []).map((f, n) => f.missing
      ? el("p", { className: "warn", textContent: f.name + " is missing" })
      : el("p", {}, el("a", { href: "/api/file?question=" + encodeURIComponent(q.id) + "&n=" + n, textContent: f.name }), f.changed ? el("span", { className: "warn", textContent: " has changed since the question was asked" }) : "")),
    q.more_files ? el("p", { className: "warn", textContent: q.more_files + " more files are shown at the desk only." }) : null,
    ...inputs.map(({ f, node }) => el("label", {}, el("span", { textContent: f.title + (f.unit ? " (" + f.unit + ")" : "") + (f.required ? " *" : "") }), f.description ? el("small", { className: "quiet", textContent: f.description }) : "", f.uncertain ? el("small", { className: "warn", textContent: "Check this: it may have been read wrong." }) : "", node)),
    el("label", {}, el("span", { textContent: "Note" }), note),
    ...q.options.map((o) => button(o.label, () => choose(me, q, o, inputs, note.value, draw), o.recommended ? "main" : "")),
    back(),
  )
  draw()
}

async function choose(me, q, option, inputs, note, again) {
  const fields = {}
  for (const { f, node } of inputs) {
    if (!node.read) continue
    const value = node.read()
    if (value !== undefined && !(value === "" && f.value === undefined)) fields[f.name] = value
    else if (value === undefined && f.value !== undefined) fields[f.name] = null
  }
  const begun = await ask("/api/answer/begin", { question: q.id, choice: option.id, note, fields })
  show(
    el("h1", { textContent: option.label }),
    el("p", { textContent: q.title || q.step }),
    option.description ? el("p", { className: "quiet", textContent: option.description }) : null,
    el("div", { className: "card" }, el("h2", { textContent: "What this sets off" }), begun.effect ? el("p", { className: "warn", textContent: begun.effect }) : "", begun.then ? el("p", { textContent: begun.then }) : "", begun.effect || begun.then ? "" : el("p", { textContent: "OpenFlow found no step before the next question that sends, publishes, runs a program or asks an agent." })),
    button("Confirm with my fingerprint", async () => {
      const got = await navigator.credentials.get({ publicKey: { challenge: raw(begun.challenge), allowCredentials: [{ type: "public-key", id: raw(begun.passkey) }], userVerification: "required", timeout: 110000 } })
      const r = got.response
      await ask("/api/answer/finish", { ask: begun.ask, credential: { id: got.id, clientDataJSON: b64(r.clientDataJSON), authenticatorData: b64(r.authenticatorData), signature: b64(r.signature) } })
      show(el("h1", { textContent: "Answered" }), el("p", { textContent: option.label + ". The run goes on." }), button("Back to the list", () => list(me), "main"))
    }, "main"),
    button("Change my answer", async () => again()),
  )
}

function failed(e) {
  if (e.status === 401) return start()
  show(el("h1", { textContent: "OpenFlow" }), el("p", { className: "warn", role: "alert", textContent: e.message }), button("Try again", start, "main"))
}

async function start() {
  clearTimeout(timer)
  const code = /^#pair=([A-Za-z0-9-]{8,9})$/.exec(location.hash)?.[1]
  if (code) history.replaceState(null, "", "/")
  let me
  try { me = await ask("/api/me") } catch (e) {
    if (e.status === 401) return pairing(code || "")
    return failed(e)
  }
  if (code && me.status === "active") return pairing(code)
  if (me.status === "pending") return pending(me)
  return list(me).catch(failed)
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && !open && main.childElementCount && !document.querySelector("input")) start() })
start()
`
