import assert from "node:assert/strict"
import { test } from "node:test"
import { cronWords } from "../../../src/flow/host/cron-words.ts"

test("common cron lines read as words, others stay as written", () => {
  const words = {
    "0 9 * * 1-5": "every weekday at 09:00", "0 8 1 * *": "on day 1 of each month at 08:00", "30 7 * * 1": "every Monday at 07:30",
    "5 22 * * *": "every day at 22:05", "*/15 * * * *": "every 15 minutes", "0 * * * *": "every hour",
    "0 9 * 1 *": 'cron "0 9 * 1 *"', "0 9 1 * 1": 'cron "0 9 1 * 1"', "0 9,17 * * *": 'cron "0 9,17 * * *"',
  }
  for (const [cron, text] of Object.entries(words)) assert.equal(cronWords(cron), text)
})
