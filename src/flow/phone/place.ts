// Where the paired phones are kept, and how rules that deny reading name it.
import { join } from "node:path"

export const phoneDir = (root: string) => join(root, ".flows", "state", "phone")
export const PHONE_FILES = "*.flows/state/phone/*"
