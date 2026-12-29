// Preview in use
import { Preview, useResource } from "voss"

const still =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#7a8fa6"/><circle cx="11" cy="4" r="1.5" fill="#f4d58d"/><path d="M0 7 5 4l4 3 3-2 4 2v2H0z" fill="#3d4f5f"/></svg>'
  )

export default function Still() {
  const read = useResource(() => new Promise<{ url: string }>((done) => setTimeout(() => done({ url: still }), 600)))
  return <Preview label="The harbor at dawn" ratio={16 / 9} url={read.data?.url} read={read} />
}
