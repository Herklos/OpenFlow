// Read before every test file. The temporary folder of macOS is reached through a link, and OpenBoard keeps no private file behind one.
import { realpathSync } from "node:fs"
import { tmpdir } from "node:os"

process.env.TMPDIR = realpathSync(tmpdir())
