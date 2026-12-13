// Host browser entry point.
import { createRoot } from "react-dom/client"
import { Shell } from "./shell.tsx"
import "./styles.css"

createRoot(document.getElementById("root")!).render(<Shell />)
