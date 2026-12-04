# Original Git Graph components (local use)

Upstream: https://github.com/mhutchie/vscode-git-graph
Pinned revision: `d7f43f429a9e024e896bac9fc65fdc530935c812` (`develop`).
Copyright (c) 2019-present, mhutchie. Read [the original license](upstream/LICENSE).
This port was requested for private, local use. The upstream license does not grant
permission to distribute derivative works; this code must not be included in a
published Vessel build without the author's permission.

`OriginalGitGraphView` is used only by the separate project Git Graph tab.
The Git activity's history page retains its existing `@tomplum/react-git-log`
tree, branch scope controls, commit file list and diff panes. Adding alternative
themes there remains an evaluation, with no theme selector or replacement enabled.
The separate tab runs the original frontend, menus, dialogs, settings, find widget and
details/comparison UI with the original Git backend and message dispatcher.
See [the full port documentation](../../../../../packages/@vessel/git-graph/README.md).
The components below remain the standalone graph-only embedding API.

`GitCommitGraph` is the reusable React component. It takes the original `GitCommit`
model, HEAD hash, optional row height/style, and layout/selection callbacks. It
does not access Electron, Git, VS Code, or Vessel's page model.
The original LICENSE is imported as a build asset as well as retained in source.
Mount it inside a `position: relative` element containing your commit rows (24px
by default). Its SVG overlays the graph column; `onLayout` reports the required
width, row colours and muted rows. `engineRef` exposes the original query and
expansion API. Editor/menu CSS variables can supply an embedding application's
colours; graph-specific selectors work without the Vessel table wrapper.
`fitToColumn` enables horizontal SVG scaling with unchanged row heights. The table
uses this with responsive columns so all metadata fits the current viewport;
long text is ellipsized and keeps its full text in a hover title.

`upstream/graph.ts` contains the complete original Branch, Vertex and Graph classes:
path discovery, lane allocation, colour reuse, rounded/angular paths, uncommitted
nodes, stashes, missing parents at pagination boundaries, expansions, ancestor
queries, keyboard traversal and node tooltips. The layout and SVG geometry are
unchanged. Host adaptations:

- ES module imports/exports and a small graph-only type subset.
- Pass the mount element directly; give every instance unique mask/gradient IDs.
- Scope row lookup and tooltip selectors to the component, replacing webview globals.
- Remove the dependency on the extension's dialog manager, expose tooltip cleanup
  and disposal, and use the current TypeScript timer type.
- Translate tooltip visibility checks into the embedded viewport's coordinates,
  and add explicit types for modern strict TypeScript (no algorithm changes).
- Original graph CSS is scoped to the graph host and its local tooltip surface.

`GitGraphTable` supplies React rows, combined local/remote badges, tags, date,
author, short hash, controlled selection, keyboard traversal and local find.
`adapter.ts` is the standalone API's only dependency on Vessel data types.
The full view uses its original data model directly; settings, code reviews,
issue linking, avatars and Git actions are handled by its host bridge.

`tests/fixtures/original-git-graph.json` was produced by executing the unmodified
upstream `web/graph.ts` at the pinned revision. Tests compare exact SVG paths,
node geometry, colours, dimensions, parent/child queries and merge muting for
merges, octopus merges, disconnected roots, missing parents, uncommitted changes,
stashes, angular style and expanded rows. No upstream checkout is needed to run
the tests.
