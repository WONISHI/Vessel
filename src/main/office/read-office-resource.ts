import { readFile, realpath } from "node:fs/promises"
import { isAbsolute, relative } from "node:path"
import { brotliDecompress } from "node:zlib"
import { promisify } from "node:util"

const decompress = promisify(brotliDecompress)

/**
 * Packaged Office files may be stored as .br; callers keep the original URL, MIME and bytes.
 * Development still reads the raw pinned runtime. Decode per request instead of retaining another full runtime cache.
 * Both candidates require realpath containment: a compressed-file symlink must not bypass the server's path checks.
 */
export async function readOfficeResource(root: string, file: string): Promise<Buffer> {
  const canonicalRoot = await realpath(root)
  for (const compressed of [false, true]) {
    let target: string
    try { target = await realpath(file + (compressed ? ".br" : "")) }
    catch (error) { if (!compressed && (error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error }
    const offset = relative(canonicalRoot, target)
    if (offset === ".." || offset.startsWith("../") || offset.startsWith("..\\") || isAbsolute(offset)) throw new Error("Office resource is outside its root")
    const bytes = await readFile(target)
    return compressed ? decompress(bytes) : bytes
  }
  throw new Error("Office resource not found")
}
