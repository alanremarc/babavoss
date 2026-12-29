// Own part in use
import { Text } from "voss"

const share = { Edit: 60, Sound: 25, Color: 15 }

export default function Share() {
  return (
    <div style={{ display: "flex", gap: 2, height: 40 }}>
      {Object.entries(share).map(([name, percent]) => (
        <div
          key={name}
          style={{
            flex: percent,
            padding: "10px 12px",
            borderRadius: 8,
            background: "var(--accent)",
            overflow: "hidden",
          }}
        >
          <Text as="span">{name}</Text>
        </div>
      ))}
    </div>
  )
}
