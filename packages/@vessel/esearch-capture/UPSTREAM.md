# Legacy capture adapter (inactive)

This former reduced integration is no longer built, packaged or used by Vessel.
The active complete integration is `packages/@vessel/esearch-full`. Its renderer,
main-process features and original settings replace this adapter. Legacy sources
remain available for migration and historical algorithm tests only.

# eSearch capture integration

Source: https://github.com/xushengfeng/eSearch
Revision: `1d3490cd288d583fd397f174d026a072ceda8d95`
License: GPL-3.0 (see upstream/LICENSE).

Vessel adapts the capture renderer, settings, native screen access and IPC. Native OS operations remain in Vessel’s sandboxed main/preload bridge. Recorder, online services, live-window pins and the separate eSearch application are not bundled.

## Vessel changes

- The upstream capture UI, Fabric tools, image encoding, edge detection and long-image stitcher are reused.
- Screen access, clipboard, save dialogs and mouse passthrough are handled by the sandboxed Vessel bridge.
- Store, translation and OCR hooks use local Vessel adapters. Debug frame archives and arbitrary application launch are disabled.
- Size-bar arithmetic is parsed without eval. Fonts use system fonts. Capture and pin entry points are separated.
- Saving supports PNG, JPEG, WebP and BMP. The separate eSearch recorder, live pins, online search and photo/video editor are excluded.
- Runtime assets are generated locally by scripts/prepare-esearch-capture.mjs; no separate Electron application or runtime is bundled.

The original GPL license and the adapted capture sources are included in the packaged application under Resources/licenses/esearch-capture. Third-party JavaScript/WASM dependencies retain their own licenses.
