// Icons in use
import { Bell, Calendar, Film, Search, Star } from "lucide-react"
import { Inline } from "voss"

export default function Icons() {
  return (
    <Inline gap="md">
      {[Bell, Calendar, Film, Search, Star].map((Icon, i) => (
        <Icon key={i} size={16} />
      ))}
    </Inline>
  )
}
