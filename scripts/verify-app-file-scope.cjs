/* eslint-disable @typescript-eslint/no-require-imports */
const { createRequire } = require("node:module")
const { readdirSync } = require("node:fs")
const { dirname, join } = require("node:path")
const includeLanguageServiceRuntime = require("./include-language-service-runtime.cjs")

/** Reject accidental project-wide inclusion, even if the package still starts. */
function verifyAppFileScope(archive) {
  const builderRequire = createRequire(require.resolve("electron-builder"))
  const asar = createRequire(builderRequire.resolve("app-builder-lib"))("@electron/asar")
  asar.uncache(archive)
  const entries = new Set(asar.listPackage(archive).map(entry => entry.replace(/^\//, "")))
  const unexpected = new Set()
  for (const entry of entries) {
    const first = entry.split("/")[0]
    if (!["out", "node_modules", "package.json"].includes(first)) unexpected.add(first)
  }
  if (unexpected.size) throw new Error(`Unexpected application package roots: ${[...unexpected].join(", ")}. Check platform files allowlists.`)
  console.log("Packaged application scope OK: out, production dependencies, package.json")

  for (const [dependency, folder] of [["typescript", "lib"], ["@vue/language-core", "types"]]) {
    const source = join(dirname(require.resolve(`${dependency}/package.json`)), folder)
    for (const name of readdirSync(source)) {
      if (!includeLanguageServiceRuntime(join(source, name))) continue
      const entry = `node_modules/${dependency}/${folder}/${name}`
      if (!entries.has(entry)) throw new Error(`Missing language-service runtime declaration: ${entry}`)
    }
  }
  console.log("Packaged TypeScript and Vue declaration files OK")
}

module.exports = { verifyAppFileScope }
