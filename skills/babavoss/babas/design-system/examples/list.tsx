// List in use
import { List, Row, Rows } from "voss"

export default function Films() {
  return (
    <List>
      <Rows title="Need work">
        <Row
          id="harbor"
          title="Harbor"
          detail="Two shots have no sound"
          mark={{ tone: "warning", label: "Not ready" }}
          onOpen={() => {}}
        />
      </Rows>
      <Rows title="All films">
        <Row id="circuit" title="Lake Circuit" value="12 scenes" onOpen={() => {}} />
        <Row id="night" title="Night drive" value="8 scenes" onOpen={() => {}} />
      </Rows>
    </List>
  )
}
