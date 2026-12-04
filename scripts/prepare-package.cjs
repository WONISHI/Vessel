/* eslint-disable @typescript-eslint/no-require-imports -- electron-builder loads a CommonJS beforePack hook. */
const { execFileSync } = require("node:child_process")
const path = require("node:path")

module.exports = async () => {
  await require("./prepare-office-runtime.cjs")()
  execFileSync(process.execPath, [path.join(__dirname, "../packages/@vessel/clipper/scripts/build.cjs")], { stdio: "inherit", cwd: path.resolve(__dirname, "..") })
}
