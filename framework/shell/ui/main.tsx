// Shell browser entry point.
import { createRoot } from "react-dom/client"
import Shell from "./index.tsx"
import "./styles.css"

createRoot(document.getElementById("root")!).render(<Shell />)
