import assert from "node:assert/strict"
import { test } from "node:test"
import { mask } from "../../../src/flow/connect/mask.ts"
import { fromText, registerKeys } from "../../../src/flow/providers/errors.ts"

test("a provider that quotes the key it refuses does not get it into an error", () => {
  registerKeys({ XAI_API_KEY: "own-format-0123456789-abcdef", DB_PASSWORD: "postgres", XAI_REGION: "a-region-that-is-long-enough" })
  assert.equal(fromText("Bad key own-format-0123456789-abcdef").message, "Bad key ***")
  assert.equal(mask("printed own-format-0123456789-abcdef"), "printed ***")
  assert.equal(mask("postgres in a-region-that-is-long-enough"), "postgres in a-region-that-is-long-enough")
})

test("a key held by opencode is known by its shape, and ordinary names are left", () => {
  assert.equal(fromText("Bad key xai-AbCdEfGh1234567890_xyzXYZ here").message, "Bad key [redacted] here")
  assert.equal(fromText("no model grok-4-fast-reasoning").message, "no model grok-4-fast-reasoning")
})
