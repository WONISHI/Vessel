/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs/promises")
const path = require("node:path")

// Only bundles produced and verified in this builder process can be removed.
const bundles = new Set()
function rememberMacBundle(context) {
  if (context.electronPlatformName !== "darwin" || !context.targets?.length || context.targets.some(target => target.name === "dir")) return
  bundles.add(path.resolve(context.appOutDir, `${context.packager.appInfo.productFilename}.app`))
}

/** Runs after every archive, installer and update manifest has finished building. */
async function cleanupMacPackage(result) {
  const current = [...bundles]
  bundles.clear()
  const mac = [...result.platformToTargets].find(([platform]) => platform.nodeName === "darwin")?.[1]
  // --dir builds intentionally retain their runnable application.
  if (!mac?.size || mac.has("dir") || !result.artifactPaths.some(file => /\.(dmg|zip|pkg)$/i.test(file))) return []
  for (const artifact of result.artifactPaths) {
    const stat = await fs.stat(artifact)
    if (!stat.isFile() || !stat.size) throw new Error(`Refusing to clean macOS staging: missing/empty artifact ${artifact}`)
  }
  const output = await fs.realpath(result.outDir)
  for (const bundle of current) {
    const parent = path.dirname(bundle)
    // Never follow symlinks or remove installed apps, prepackaged input or arbitrary directories.
    if (path.dirname(parent) !== path.resolve(result.outDir) || !/^mac(?:-(?:arm64|x64|universal))?$/.test(path.basename(parent))) continue
    const stat = await fs.lstat(bundle).catch(error => { if (error.code === "ENOENT") return null; throw error })
    if (!stat?.isDirectory() || stat.isSymbolicLink() || await fs.realpath(parent) !== path.join(output, path.basename(parent))) continue
    await fs.access(path.join(bundle, "Contents/Info.plist"))
    await fs.rm(bundle, { recursive: true })
    console.log(`Removed packaged macOS staging bundle: ${bundle}`)
  }
  return []
}

module.exports = cleanupMacPackage
module.exports.rememberMacBundle = rememberMacBundle
