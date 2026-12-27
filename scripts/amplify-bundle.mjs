import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// The adapter bundles pg as CommonJS inside ESM chunks. Give its dynamic
// require helper access to Node built-ins without changing global scope.
const server = '.amplify/compute/default/server'
for (const name of readdirSync(server, { recursive: true })) {
  if (!name.endsWith('.js')) continue
  const file = join(server, name)
  const source = readFileSync(file, 'utf8')
  if (!source.includes('Dynamic require of') || source.includes('const require = ')) continue
  writeFileSync(
    file,
    "import { createRequire as nodeRequire } from 'node:module'\nconst require = nodeRequire(import.meta.url)\n" +
      source,
  )
}
