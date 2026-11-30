import { showCopyFeedback, clearCopyFeedback } from "@/lib/copy-feedback"

export const showCodeCopyFeedback = (button: HTMLButtonElement) => showCopyFeedback(button, true)
export const clearCodeCopyFeedback = clearCopyFeedback
