// Collection in use
import { useState } from "react"
import { Collection } from "voss"

const reels = [
  { id: "1", title: "Reel 1", meta: "18 min", heading: "Locked" },
  { id: "2", title: "Reel 2", meta: "21 min", heading: "Open" },
]

export default function Reels() {
  const [reel, setReel] = useState("1")
  return <Collection id="reels" items={reels} selected={reel} onSelect={setReel} />
}
