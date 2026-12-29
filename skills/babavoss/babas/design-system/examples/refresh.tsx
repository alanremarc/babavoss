// Refresh in use
import { Refresh, useResource } from "voss"

export default function Again() {
  const { busy, refresh } = useResource(() => new Promise((done) => setTimeout(done, 600)))
  return <Refresh busy={busy} onClick={refresh} />
}
