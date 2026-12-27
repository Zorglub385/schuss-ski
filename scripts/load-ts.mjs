// Charge les modules TypeScript de l'application dans les robots, sans étape de compilation.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ts = require('typescript-api')
export const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..')

export function loader(mocks = {}) {
  const cache = new Map()
  return function loadTs(file) {
    const full = path.resolve(root, file)
    if (cache.has(full)) return cache.get(full)
    const js = ts.transpileModule(fs.readFileSync(full, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText
    const mod = { exports: {} }
    cache.set(full, mod.exports)
    new Function('require', 'module', 'exports', js)((id) => mocks[id] ?? (id.startsWith('.') ? loadTs(path.join(path.dirname(full), `${id}.ts`)) : require(id)), mod, mod.exports)
    return mod.exports
  }
}
