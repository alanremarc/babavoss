// Page in use
import { Page } from "voss"

const card = `<body style="margin:0;height:100vh;display:grid;place-items:center;font:600 28px system-ui;background:#7cc3ea;color:#123">Hold on the rope</body>`

export default function Phone() {
  // In a dynamic baba, the same Page can show a static one at "/_/embed/atlas/editor?clip=42".
  return <Page title="Scene 12" url={"data:text/html," + encodeURIComponent(card)} size={{ width: 390, height: 844 }} />
}
