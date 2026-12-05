# Complete eSearch integration in Vessel

Upstream: https://github.com/xushengfeng/eSearch
Revision: 1d3490cd288d583fd397f174d026a072ceda8d95 (15.8.0)
License: GPL-3.0; see upstream/LICENSE.

The original src/, lib/, assets/, package.json and build resource manifest are
vendored without changes. The full capture, settings, OCR editor, image editor,
video recorder/editor, live pin and translation renderers are built together.
No eSearch application executable, Electron runtime or child application is
started. Vessel imports the module into its own Electron main process.

Vessel's build adapter changes only host integration:
- Namespace store and IPC channels and restrict them to owned local top frames.
- Use Vessel-owned screenshot windows, a dedicated session and data directory.
- Keep the host lifecycle, tray, menus and startup under Vessel's control.
  Original screenshot tool hotkeys remain available alongside Vessel's entry
  shortcut. Closing/restarting the capture module never exits Vessel.
- Expose capture/settings/pin entry points to Vessel.
- Embed the complete settings renderer in Vessel's settings content area, with
  isolated IPC ownership and cleanup when leaving the screenshot category.
- Capture the initial macOS desktop frame through Vessel's main process before
  showing the eSearch overlay, and keep the overlay on the selected display.
- Initialize the capture toolbar at 32px (including a one-time migration of the
  original 48px size); later user changes in the original settings are retained.
- Bridge Electron 44's ClipboardItem API to Vessel Electron 39's native clipboard.
- Resolve native model/assets paths outside ASAR while retaining Node module
  resolution in ASAR. Native operations stay in this existing Electron process.

The original toolbar, defaults, keyboard bindings, screen/window recognition,
selection, editing tools, long-capture listener/stitcher and file formats are not
replaced by Vessel implementations. Build-time offline resources use upstream's
beforePack manifest (OCR, segmentation, Fira Code and Bergamot runtime).

Build: node scripts/prepare-esearch-full.mjs
Prepare offline assets: node scripts/prepare-esearch-full-assets.cjs
Vessel builds ensure these resources automatically; cached files are reused.
Integration source: electron-host.ts and the above build scripts.
