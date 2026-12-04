import { script, css, licenses } from "virtual:vessel-original-git-graph"
import type { OriginalGraphBootstrap } from "../../../../shared/original-git-graph"
import { originalGraphBridge, originalGraphScriptForHtml } from "../../../../shared/original-git-graph-bridge"

const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")
/** The original Webview shell, styles and scripts, isolated from Vessel CSS and globals. */
export function originalGraphDocument(bootstrap: OriginalGraphBootstrap, token: string, state: unknown, dark: boolean) {
  const palette = bootstrap.initialState.config.graph.colours
  const graphStyles = palette.map((colour, index) => `--git-graph-color${index}:${colour};`).join("")
  const selectors = palette.map((_, index) => `[data-color="${index}"]{--git-graph-color:var(--git-graph-color${index});}`).join("")
  const theme = `:root{--vscode-font-family:system-ui,-apple-system,sans-serif;--vscode-editor-font-family:ui-monospace,SFMono-Regular,monospace;--vscode-focusBorder:#16a34a;--vscode-textLink-foreground:#0085d9;--vscode-textLink-activeForeground:#006bb0;--vscode-gitDecoration-addedResourceForeground:#16a34a;--vscode-gitDecoration-deletedResourceForeground:#dc2626;--vscode-gitDecoration-modifiedResourceForeground:#b7791f;--vscode-editor-findMatchHighlightBackground:#f8da6780;--vscode-editor-findMatchHighlightBorder:#d6a000;--vscode-inputOption-activeBackground:#16a34a25;--vscode-inputOption-activeBorder:#16a34a;--vscode-inputValidation-errorBackground:#b91c1c20;--vscode-inputValidation-errorBorder:#dc2626;--vscode-scrollbar-shadow:#0002;--vscode-widget-shadow:#0003;--vscode-menu-border:#80808060;--vscode-menu-separatorBackground:#80808050;--vscode-menu-selectionBackground:#80808020;--vscode-menu-selectionBorder:transparent;--vscode-selection-background:#0085d930;${graphStyles}}
    body.vscode-light{--vscode-editor-background:#fff;--vscode-editor-foreground:#24292f;--vscode-editorSuggestWidget-foreground:#24292f;--vscode-editorWidget-background:#f5f5f5;--vscode-menu-background:#fff;--vscode-menu-foreground:#24292f;--vscode-menu-selectionForeground:#24292f;--vscode-input-background:#fafafa;--vscode-input-foreground:#24292f;--vscode-input-placeholderForeground:#9196a1}
    body.vscode-dark{--vscode-editor-background:#22272e;--vscode-editor-foreground:#cdd9e5;--vscode-editorSuggestWidget-foreground:#cdd9e5;--vscode-editorWidget-background:#2d333b;--vscode-menu-background:#2d333b;--vscode-menu-foreground:#cdd9e5;--vscode-menu-selectionForeground:#fff;--vscode-input-background:#1c2128;--vscode-input-foreground:#cdd9e5;--vscode-input-placeholderForeground:#8b949e}
    body{font:13px var(--vscode-font-family);color:var(--vscode-editor-foreground)}${selectors}`
  const data = json({ ...bootstrap, token, state: state ?? null })
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${token}'; style-src 'unsafe-inline'; img-src data:; font-src data:;"><title>Git Graph</title><style>${css}\n${theme}</style></head>
    <body class="${dark ? "vscode-dark" : "vscode-light"}"><div id="view" tabindex="-1"><div id="controls">
      <span id="repoControl"><span class="unselectable">仓库： </span><div id="repoDropdown" class="dropdown"></div></span>
      <span id="branchControl"><span class="unselectable">分支： </span><div id="branchDropdown" class="dropdown"></div></span>
      <label id="showRemoteBranchesControl"><input type="checkbox" id="showRemoteBranchesCheckbox" tabindex="-1"><span class="customCheckbox"></span>显示远程分支</label>
      <div id="findBtn" title="搜索"></div><div id="terminalBtn" title="打开当前仓库的终端"></div><div id="settingsBtn" title="仓库设置"></div><div id="fetchBtn"></div><div id="refreshBtn"></div>
    </div><div id="content"><div id="commitGraph"></div><div id="commitTable"></div></div><div id="footer"></div></div><div id="scrollShadow"></div>
    <script id="vessel-git-graph-bootstrap" type="application/json">${data}</script><script nonce="${token}">${originalGraphBridge}</script><script nonce="${token}">${originalGraphScriptForHtml(script)}</script><!-- ${licenses.replace(/--/g, "—")} --></body></html>`
}
