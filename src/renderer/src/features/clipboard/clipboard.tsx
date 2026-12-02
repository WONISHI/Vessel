import { createRoot } from "react-dom/client"
import { Toaster } from "@/components/ui/sonner"
import { ClipboardPanel } from "./components/clipboard-panel"
import "./clipboard.css"

createRoot(document.getElementById("root")!).render(<><ClipboardPanel /><Toaster theme="system" className="eco-toaster" toastOptions={{ style: { background: "var(--eco-bg)", color: "var(--eco-text)", borderColor: "var(--eco-line)", fontSize: 12 }, classNames: { description: "eco-toast-description" } }} /></>)
