// Progress in use
import { Progress, Stack } from "voss"

export default function Shoot() {
  return (
    <Stack>
      <Progress label="Rendered" value={0.4} />
      <Progress
        label="Scenes"
        parts={[
          { title: "shot", count: 18, tone: "success" },
          { title: "in the edit", count: 5, tone: "busy" },
          { title: "waiting on you", count: 2, tone: "warning" },
          { title: "next", count: 7, tone: "muted" },
        ]}
      />
    </Stack>
  )
}
