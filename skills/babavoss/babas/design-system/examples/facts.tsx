// Facts in use
import { Facts, Status, exactly } from "voss"

export default function Export() {
  return <Facts rows={{ State: <Status value="completed" />, Finished: exactly(Date.now()), Size: "2.4 GB" }} />
}
