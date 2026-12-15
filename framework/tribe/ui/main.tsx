// Host browser entry point: a session's shell, or, on the page the front door serves at its own address, the sessions.
import { createRoot } from "react-dom/client"
import { SessionsPage } from "./pages/sessions.tsx"
import { Shell } from "./shell.tsx"
import "./styles.css"

const front = document.querySelector('meta[name="babavoss:front"]') !== null

createRoot(document.getElementById("root")!).render(front ? <SessionsPage /> : <Shell />)
