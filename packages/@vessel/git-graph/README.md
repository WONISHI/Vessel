# Git Graph local port

Upstream: https://github.com/mhutchie/vscode-git-graph
Revision: `d7f43f429a9e024e896bac9fc65fdc530935c812` (`develop`, version 1.30.0).

This snapshot is for private/local use, as requested. The upstream
[LICENSE](upstream/LICENSE) does not grant permission to distribute derivative
works. Microsoft and Octicons notices are retained under `upstream/licenses`.
All three notices are also included in the isolated Webview document.

## What is ported

Only the separate project Git Graph tab mounts
`src/renderer/src/components/git-graph/original-view.tsx`, running the actual
upstream `web` scripts and CSS. The Git activity's history page retains its
existing `@tomplum/react-git-log` tree and file/diff panes. Alternative history
themes are still under evaluation; no theme selector or replacement is enabled.

| Original feature | Vessel integration |
| --- | --- |
| Graph, table, refs, stashes, uncommitted changes | Original `Graph` and `GitGraphView` classes |
| Branch multiselect, remote visibility, pagination, column resizing/visibility/sorting | Original dropdown, controls and table handlers |
| Find, regex/case matching, keyboard navigation | Original find widget and shortcuts; workspace search button delegates into the frame |
| Inline/bottom details, file tree/list, two-commit comparisons | Original details and comparison views |
| Branch/tag/commit/stash/file menus and confirmation dialogs | Original context-menu/dialog code and original message dispatcher |
| Checkout, branch/tag operations, fetch/pull/push, merge/rebase/cherry-pick/revert/reset, stash actions | Original `DataSource`, using Vessel's Git executable and credential bridge |
| Repository settings, remote/user configuration, issue linking, pull-request links | Original settings widget and configuration model |
| Code reviews and view/repository preferences | Persisted in `git-graph-state.json` under the app's user-data directory |
| Avatars | Original `AvatarManager`, with a persistent local image cache |
| Repository configuration import/export | Original `.vscode/vscode-git-graph.json` conversion and validation |
| Automatic repository refresh | Original `RepoFileWatcher`, backed by native filesystem watching |
| File/diff editor, terminal, clipboard, archive picker, external URLs | Vessel host equivalents; historical files use read-only Monaco |
| Extension settings editor | Vessel editor generated from all original setting definitions |

Repository selection is supplied by Vessel: each project tab stays bound to its
own root, and the Git page uses its repository chooser. Requests cannot switch a
bound view to a different repository through the Webview protocol.

## Host adaptations

- `src/shared/original-git-graph-plugin.ts` compiles the original shared-scope
  scripts together, including enums from both `src/types.ts` and `web/global.d.ts`.
- The iframe has scripts enabled without same-origin privileges. Requests and
  state updates are checked against the frame and a fresh per-instance token.
  Its CSP permits the bundled scripts/styles and data images only.
- The app CSP includes build-generated SHA-256 hashes for the bridge and original
  Webview script, because `srcdoc` inherits its parent's policy. Bootstrap data is
  a separate JSON data block so changing repositories never invalidates those hashes.
- The VS Code configuration/URI/event interfaces are replaced by
  `upstream/src/vessel-host.ts`. `DataSource` uses a buffer-preserving Vessel Git
  launcher instead of the extension's separate askpass server; `iconv-lite`
  remains a production dependency for the original encoding support.
- `dispatcher.ts` retains the original request switch. Host services provide
  persistence, code review records, clipboard, archive selection and editor actions.
- `web/main.ts` measures `innerWidth`/`innerHeight` instead of outer window size
  so the original layout also reacts to iframe/dock resizing.
- Interactive terminal commands retain argument arrays until shell quoting, so
  ref names are not concatenated directly into shell commands.
- The original complete UI handles its own graph column sizing; it uses the
  available viewport width without a horizontal page scrollbar.

The standalone `GitCommitGraph` component in the renderer remains available for
embedding only the original graph engine. It is independent of the full Webview.

## Repository settings localization

`web/settingsWidget.ts` renders Chinese labels, descriptions, tooltips and related
forms for repository identity, initial branches, user details, remotes, issue
linking and pull request creation. `web/dialog.ts` supplies Chinese default
cancel/close/error controls. Translate static UI strings at their source; do not
replace text in the rendered DOM, where English words may be repository names,
user details, remote names, URLs or regex patterns. Keep control IDs, request
commands and persisted configuration keys unchanged so saving and refreshes use
the original protocol. The runtime test checks these boundaries with English
repository data, issue validation/saving and both pull request configuration steps.

The find widget, commit/tag metadata, comparison summaries and detail controls also
use Chinese UI strings. Default short/long/relative dates are localized, while an
explicit ISO preference and the user's local timezone are preserved. The long-date
Intl formatter is shared rather than constructed for each row or tooltip. Date
tests cover default/ISO/relative formats, future timestamps and formatter reuse.

## Verification

`tests/main/original-git-graph.test.ts` exercises real temporary repositories,
including refs/stashes, details/comparison, branch/tag actions, settings and
review persistence, revision/working file actions, root isolation and native
watcher cleanup. macOS native watch tests need an environment that allows
filesystem event subscriptions; a restricted sandbox can report `EMFILE`.

`tests/renderer/original-git-graph-runtime.test.ts` executes the original scripts
against that Git backend and exercises search, details, comparison, context menus,
an actual rename action and repository settings. The React bridge tests cover
frame isolation, state restoration, repository changes and in-flight theme changes.

The reusable graph engine has exact SVG golden comparisons against unmodified
upstream output. Independent Electron previews also verify visible columns,
details, context menus and repository settings. Real remote network operations
and avatar providers have not been exercised against external accounts.
