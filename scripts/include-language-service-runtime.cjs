// The compilers read these declarations at runtime. electron-builder normally drops .d.ts files.
module.exports = (file) => /\/node_modules\/(?:typescript\/lib\/lib(?:\.[^/]+)?|@vue\/language-core\/types\/[^/]+)\.d\.ts$/.test(file.replace(/\\/g, "/"))
