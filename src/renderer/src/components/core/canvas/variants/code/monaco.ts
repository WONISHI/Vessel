import "@/components/core/canvas/variants/code/locale"
import "./context-menu.css"
import { loader } from "@monaco-editor/react"
import * as monaco from "monaco-editor"
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker"
import CssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker"
import HtmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker"
import JsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker"
import TsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker"
import { registerVueHighlighting } from "./vue-highlighting"
import { registerScriptHighlighting } from "./script-highlighting"
import { registerVueFormatting } from "./vue-formatting"
import { registerJsonHighlighting } from "./json-highlighting"
import { setSearchEditorModels } from "@/pages/search/editor-models"
import { getOwnedCodeModels, onOwnedCodeModelsChange } from "../../session/code-model"
import { registerLinkedTagEditing } from "./linked-tag-editing"
import { registerEmmetCompletions } from "./emmet-provider"
self.MonacoEnvironment = {
  /** Returns worker. */
  getWorker(_id, label) {
    if (label === "json") return new JsonWorker()
    if (["css", "scss", "less"].includes(label)) return new CssWorker()
    if (["html", "handlebars", "razor"].includes(label)) return new HtmlWorker()
    if (["typescript", "javascript"].includes(label)) return new TsWorker()
    return new EditorWorker()
  }
}
// Project diagnostics run in a Node worker with tsconfig and actual dependency resolution.
for (const defaults of [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults]) {
  defaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: true })
}
registerJsonHighlighting(monaco)
registerScriptHighlighting(monaco)
registerVueHighlighting(monaco)
registerVueFormatting(monaco)
registerLinkedTagEditing(monaco)
registerEmmetCompletions(monaco)
loader.config({ monaco })
// Search open tabs, including hidden retained editors; exclude definition/diff preview models.
setSearchEditorModels({ getModels: getOwnedCodeModels, onDidCreateModel: onOwnedCodeModelsChange })
export { monaco }
