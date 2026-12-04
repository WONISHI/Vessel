/* eslint-disable @typescript-eslint/no-require-imports -- electron-builder hook helper. */
const path = require("node:path")
const { createRequire } = require("node:module")
const { packOfflineResources, verifyOfflineResources } = require("./pack-offline-resources.cjs")
let preparing

async function prepareOfficeRuntime() {
  const root = path.resolve(__dirname, ".."), config = require("../package.json").build
  const source = path.join(root, "resources/office"), destination = path.join(root, "build/office-runtime")
  const builderRequire = createRequire(require.resolve("electron-builder"))
  const { FileMatcher } = builderRequire("app-builder-lib/out/fileMatcher")
  const patterns = config.extraResources.find(resource => resource.to === "office").filter
  const include = new FileMatcher(source, destination, value => value, patterns).createFilter()
  const manifest = await packOfflineResources(source, destination, { format: "br", include })
  await verifyOfflineResources(destination)
  console.log(`Office lossless runtime: ${(manifest.originalBytes / 2 ** 20).toFixed(1)} -> ${(manifest.storedBytes / 2 ** 20).toFixed(1)} MiB (fonts and engines retained)`)
  return manifest
}

// Multiple architecture targets in one builder process share the same immutable assets.
module.exports = () => preparing ??= prepareOfficeRuntime().catch(error => { preparing = undefined; throw error })
if (require.main === module) module.exports().catch(error => { console.error(error); process.exitCode = 1 })
