// Colors in use
import { Grid, Inline, Text } from "voss"

const names = ["foreground", "muted-foreground", "subtle-foreground", "border", "muted", "accent"]
const meanings = ["selection", "chart-1", "success", "warning", "destructive", "primary"]

export default function Colors() {
  return (
    <Grid min={150}>
      {[...names, ...meanings].map((name) => (
        <Inline key={name} wrap={false}>
          <span style={{ width: 20, height: 20, borderRadius: 10, background: `var(--${name})` }} />
          <Text as="span">{name}</Text>
        </Inline>
      ))}
    </Grid>
  )
}
