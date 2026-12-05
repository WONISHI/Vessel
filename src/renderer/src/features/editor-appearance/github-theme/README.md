GitHub Theme editor palettes vendored from GitHub.github-vscode-theme 6.3.5.

Upstream: https://github.com/primer/github-vscode-theme

The JSON files are unmodified official GitHub Light Default / GitHub Dark Default / GitHub Dark Dimmed themes. `monaco.ts` maps TextMate scopes to the Monarch tokens used by Vessel. VS Code workbench colors are not applied to the Vessel shell.

Project Vue/TypeScript semantic colors come from the existing TypeScript/Volar worker, requested only for the visible range. Monaco receives mapped source spans and readonly modifiers; it needs explicit semantic token theme rules because its standalone theme service does not apply VS Code’s semantic scope fallback. The shared script grammar distinguishes JSDoc tags and TypeScript primitive types while retaining Monaco’s native string/comment/regex states.
