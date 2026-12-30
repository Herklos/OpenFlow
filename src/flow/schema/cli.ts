// `schema`: what an editor needs to complete the keys of a flow file and to underline mistakes.
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { flowSchema } from "./flow.ts"
import { checkedRoot, parse, USAGE, type Command } from "../cli/common.ts"

const FILE = ".flows/flow.schema.json"

export const schema: Command = async (context, argv) => {
  const args = parse(argv, { write: "boolean" }, 0, 0, USAGE.schema)
  const text = JSON.stringify(flowSchema(), null, 1)
  if (!args.flag("write")) {
    context.out(text)
    return 0
  }
  writeFileSync(join(checkedRoot(context), FILE), `${text}\n`)
  context.out([
    `wrote ${FILE}`,
    "In an editor with the YAML language server (the YAML extension of VS Code, Neovim, Zed), either",
    "  begin a flow with the line   # yaml-language-server: $schema=../flow.schema.json",
    `  or set   "yaml.schemas": { "${FILE}": ".flows/flows/*.yaml" }   for all of them`,
    "Run this again after an update of openflow.",
  ].join("\n"))
  return 0
}
