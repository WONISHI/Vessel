import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import type { Plugin } from "vite"

/** Guest player assets are text injected into remote pages, not app dependencies. */
export function plyrAssetsPlugin(): Plugin {
  const id = "virtual:vessel-plyr-assets"
  const directory = dirname(createRequire(import.meta.url).resolve("plyr"))
  return {
    name: "vessel-plyr-assets",
    resolveId(source) { return source === id ? `\0${id}` : undefined },
    load(source) {
      if (source !== `\0${id}`) return
      return Object.entries({ script: "plyr.min.js", css: "plyr.css", sprite: "plyr.svg" }).map(([name, filename]) => {
        const path = join(directory, filename)
        this.addWatchFile(path)
        return `export const ${name} = ${JSON.stringify(readFileSync(path, "utf8"))};`
      }).join("\n")
    }
  }
}
