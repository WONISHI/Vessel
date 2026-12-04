/* eslint-disable @typescript-eslint/no-require-imports -- Shared by build hooks and verification scripts. */
const fs = require("node:fs/promises")
const path = require("node:path")
const { createHash } = require("node:crypto")
const { brotliCompressSync, brotliDecompressSync, gzipSync, gunzipSync, constants } = require("node:zlib")

const manifestName = "vessel-resource-manifest.json"
const hash = bytes => createHash("sha256").update(bytes).digest("hex")

/**
 * 2026-12: preserve every runtime byte, font and model; reduce installed size through lossless storage.
 * Work in a fresh staging directory. The downloaded source tree remains usable by development tools.
 * The manifest proves decompressed equality and records actual savings, not estimated archive savings.
 */
async function packOfflineResources(source, destination, { format = "br", include = () => true, compress = () => true } = {}) {
  source = path.resolve(source); destination = path.resolve(destination)
  if (source === destination || destination.startsWith(source + path.sep) || source.startsWith(destination + path.sep)) throw new Error("Resource staging must be separate from its source")
  if (!["br", "gzip"].includes(format)) throw new Error("Unsupported offline compression format")
  await fs.mkdir(path.dirname(destination), { recursive: true })
  const temporary = await fs.mkdtemp(destination + "-staging-")
  const manifest = { version: 1, files: {}, originalBytes: 0, storedBytes: 0 }
  try {
    async function walk(directory) {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name)
        const relative = path.relative(source, file).split(path.sep).join("/")
        if (entry.isSymbolicLink()) throw new Error(`Offline resources must not contain symlinks: ${relative}`)
        if (!include(file, entry)) continue
        if (entry.isDirectory()) { await walk(file); continue }
        if (!entry.isFile()) continue
        const bytes = await fs.readFile(file)
        let output = bytes, encoding = "identity", target = relative
        if ((bytes.length >= 4096 || format === "gzip") && !/license|thirdpartynotices/i.test(entry.name) && compress(relative)) {
          const packed = format === "br" ? brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }) : gzipSync(bytes, { level: 9 })
          // Gzip model chunks are always encoded: the Worker can route every hash URL without another manifest fetch.
          if (format === "gzip" || packed.length + 128 < bytes.length) {
            const restored = format === "br" ? brotliDecompressSync(packed) : gunzipSync(packed)
            if (!bytes.equals(restored)) throw new Error(`Lossless resource verification failed: ${relative}`)
            output = packed; encoding = format; target += format === "br" ? ".br" : ".gz"
          }
        }
        const outputPath = path.join(temporary, target)
        await fs.mkdir(path.dirname(outputPath), { recursive: true })
        await fs.writeFile(outputPath, output)
        manifest.files[relative] = { file: target, encoding, size: bytes.length, sha256: hash(bytes), storedSize: output.length, storedSha256: hash(output) }
        manifest.originalBytes += bytes.length; manifest.storedBytes += output.length
      }
    }
    await walk(source)
    await fs.writeFile(path.join(temporary, manifestName), JSON.stringify(manifest))
    await fs.rm(destination, { recursive: true, force: true })
    await fs.rename(temporary, destination)
    return manifest
  } catch (error) { await fs.rm(temporary, { recursive: true, force: true }); throw error }
}

/** Check the staged/packaged files themselves; packaging must not silently restore raw duplicates. */
async function verifyOfflineResources(directory) {
  const manifest = JSON.parse(await fs.readFile(path.join(directory, manifestName), "utf8"))
  if (manifest.version !== 1) throw new Error("Unsupported offline resource manifest")
  for (const [name, entry] of Object.entries(manifest.files)) {
    const target = path.resolve(directory, entry.file)
    if (!target.startsWith(path.resolve(directory) + path.sep)) throw new Error("Invalid offline resource path")
    const packed = await fs.readFile(target)
    if (packed.length !== entry.storedSize || hash(packed) !== entry.storedSha256) throw new Error(`Packed resource corrupted: ${name}`)
    const bytes = entry.encoding === "br" ? brotliDecompressSync(packed) : entry.encoding === "gzip" ? gunzipSync(packed) : packed
    if (bytes.length !== entry.size || hash(bytes) !== entry.sha256) throw new Error(`Restored resource corrupted: ${name}`)
    if (entry.encoding !== "identity" && await fs.stat(path.join(directory, name)).then(() => true, () => false)) throw new Error(`Duplicate raw offline resource packaged: ${name}`)
  }
  return manifest
}

module.exports = { packOfflineResources, verifyOfflineResources, manifestName }
