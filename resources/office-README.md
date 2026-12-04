# Local ONLYOFFICE runtime

SDK: `wasm-onlyoffice-sdk` (AGPL-3.0-or-later).
Runtime source: https://github.com/oonxt/wasm-onlyoffice-demo/tree/gh-pages
Editor version: v9.3.0.24-1. Runtime files and fonts retain upstream notices.

Download https://codeload.github.com/oonxt/wasm-onlyoffice-demo/tar.gz/refs/heads/gh-pages
Extract `v9.3.0.24-1` and `x2t` into `resources/office`, then run:

```
node scripts/prepare-office.cjs
npm run build
```

The preparation script replaces remote HTML base URLs with local paths and decompresses x2t's Brotli files. Development reads these raw assets. Before packaging, `scripts/prepare-package.cjs` generates a separate lossless Brotli stage under `build/office-runtime/`; electron-builder copies that stage, not the downloaded source. `read-office-resource.ts` restores the original bytes on demand while preserving the original URLs and MIME types. No second uncompressed installed copy is created.

The stage retains all fonts and engines and uses the existing English/Simplified Chinese/Traditional Chinese UI language selection. A manifest records stored and original SHA-256 hashes. Preparation and `afterPack` both verify the actual bytes and reject raw duplicates. With the pinned runtime, payload size is approximately 479.8 MiB before compression and 187.4 MiB after compression, excluding the small manifest. These are installed resource sizes, not DMG/ZIP download sizes. Run `node scripts/prepare-office-runtime.cjs` to regenerate and verify the stage independently.

Runtime assets are intentionally excluded from Git (~700 MB in the downloaded source); prepare them before packaging on another machine. No document server is required. Documents are processed in the local browser/WASM runtime. Save As uses a native file dialog. Fonts and format compatibility depend on the upstream runtime. See [packaging context](../docs/performance/离线资源无损打包.md) for the storage format, verification and failure modes.
