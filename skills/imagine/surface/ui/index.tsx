// Imagine's page: the home at / is the direction with the project's boards beneath it; a board's path opens its stage.
// Moving between them is zooming in and out of one surface, so the two never share chrome.
import { useTab } from "babavoss/ui"
import Home from "./home.tsx"
import Stage from "./stage.tsx"

export default function Imagine() {
  const { route } = useTab()

  return route.startsWith("/boards/") ? <Stage /> : <Home />
}
