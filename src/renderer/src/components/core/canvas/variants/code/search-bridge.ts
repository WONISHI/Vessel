import type { WorkspaceContextType } from "@/components/workspace/types/workspace"

type CodePosition = { lineNumber: number; column: number }
type CodeEditor = { getValue(): string; revealLineInCenter(line: number): void; revealPositionInCenter?(position: CodePosition): void; setPosition(position: CodePosition): void; focus(): void }
export const codeEditors = new Map<string, CodeEditor>()
const pendingPositions = new Map<string, CodePosition>()

export function revealPendingCodeLocation(path: string, editor: Pick<CodeEditor, "revealLineInCenter" | "revealPositionInCenter" | "setPosition" | "focus">) {
  const position = pendingPositions.get(path)
  if (!position) return
  pendingPositions.delete(path)
  editor.setPosition(position)
  if (editor.revealPositionInCenter) editor.revealPositionInCenter(position)
  else editor.revealLineInCenter(position.lineNumber)
  editor.focus()
}

export function openCodeLocation(openFile: WorkspaceContextType["openWorkspaceFile"], path: string, position: CodePosition) {
  pendingPositions.set(path, position)
  openFile({ path, name: path.split(/[\\/]/).pop() || path, type: "file" })
  const editor = codeEditors.get(path)
  if (editor) revealPendingCodeLocation(path, editor)
}
