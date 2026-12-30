// The palette for a drawing that CSS cannot reach
import { useEffect, useRef } from "react"
import { usePalette } from "voss"

const levels = [4, 9, 6, 14, 11, 18, 12, 7, 15, 10, 5, 8]

export default function Wave() {
  const palette = usePalette()
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const drawing = canvas.current!.getContext("2d")!
    drawing.clearRect(0, 0, 192, 40)
    drawing.fillStyle = getComputedStyle(canvas.current!).getPropertyValue("--chart-1")
    levels.forEach((level, i) => drawing.fillRect(i * 16, 20 - level, 10, level * 2))
  }, [palette])
  return <canvas ref={canvas} width={192} height={40} />
}
