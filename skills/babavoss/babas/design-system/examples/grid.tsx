// Grid in use
import { Card, Grid, Text } from "voss"

export default function Shots() {
  return (
    <Grid min={120}>
      {["Wide", "Two-shot", "Close-up", "Insert"].map((name) => (
        <Card key={name}>
          <Text>{name}</Text>
        </Card>
      ))}
    </Grid>
  )
}
