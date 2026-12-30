import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluate } from "../../../src/flow/def/index.ts"

const gist = (text: unknown) => evaluate("gist(t)", { t: text as string })

test("what a message says without what differs each time", () => {
  const table: [string | null, string][] = [
    ["Disk 91% full on db-1 at 2026-03-05T10:32:07Z", "disk full on db-1 at"],
    ["Disk 94% full on DB-1 at 11:02", "disk full on db-1 at"],
    ["Disk 94 % full on db-1 at 11:02:59.123+01:00", "disk full on db-1 at"],
    ["Latency 3.2s (limit 120ms), 4.5GB free, 1,234.50 rows, -7 left, 1h30m", "latency limit free rows left"],
    ["Down for 1 minute on srv12", "down for on srv12"],
    ["Down for 25 minutes on srv12", "down for on srv12"],
    ["eu-west-3 http2 node_7 v1.2.3: 5xx!", "eu-west-3 http2 node_7 v1.2.3 5xx"],
    ["Job 123e4567-e89b-12d3-a456-426614174000 (commit 3f9a2b1c0d) failed at 0x1F", "job commit failed at"],
    ["deadbeef cafe1234", "deadbeef"],
    ["Ping 10.0.0.1:8080 and fe80::1ff:fe23:4567:890a, ::1 lost", "ping 10.0.0.1 and fe80::1ff:fe23:4567:890a ::1 lost"],
    ["host:fe80::1 down, host:fe80::2 up", "host fe80::1 down host fe80::2 up"],
    ["ip:2001:db8::1 ip:::1 lost", "ip 2001:db8::1 ip ::1 lost"],
    ["client:2001:db8:0:1:12:34:56:78 x", "client 2001:db8:0:1:12:34:56:78 x"],
    ["db:2001:db8:0:1:12:34:56:79 x", "db 2001:db8:0:1:12:34:56:79 x"],
    ["mac:00:11:22:33:44:55 gone", "mac 00:11:22:33:44:55 gone"],
    ["Thu, 05 Mar 2026 10:32 GMT: backup failed", "backup failed"],
    ["March 5th, 2026 - backup failed on 05/03/2026 at 9:15 PM", "backup failed on at"],
    ["Mar  5 23:59:01 host1 sshd[4242]: refused", "host1 sshd refused"],
    ["Échec de la sauvegarde — Zürich", "echec de la sauvegarde zurich"],
    ["you may retry", "you may retry"],
    ["request_id:123e4567-e89b-12d3-a456-426614174000 failed", "request_id failed"],
    ["db:123e4567-e89b-12d3-a456-426614174000 lost", "db lost"],
    ["time:2026-03-05T10:32:07Z failed", "time failed"],
    ["ts:2026-03-05T10:32:07.123Z x", "ts x"],
    ["ts:10:32:07.123Z date:Mar 5 2026 x", "ts date x"],
    ["used 4.5 GB of 512 MB in 3 s, 2 min, 5 h, 7 ms", "used of in"],
    ["3 B, 8 KB, 2 TB, 40 KiB, 100 Mbps, 3 GHz, 5 µs", ""],
    ["3 servers, 2 boxes, 5 tries, 1 bad disk, 4 us regions", "servers boxes tries bad disk us regions"],
    ["12 34 %", ""],
    ["", ""],
    [null, ""],
  ]
  for (const [text, said] of table) assert.equal(gist(text), said, String(text))
})

test("at most 200 characters, and a large text is quick", () => {
  assert.equal((gist("word ".repeat(100)) as string).length, 199)
  const started = performance.now()
  for (const piece of ["a", "1", "1.", "a-", "1:", "::", "1h", "jan ", "0"]) gist(piece.repeat(1024 * 1024 / piece.length))
  assert.ok(performance.now() - started < 3000)
})
