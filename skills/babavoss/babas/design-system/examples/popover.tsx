// Popover in use
import { Button, Popover, PopoverContent, PopoverTrigger, Text } from "voss"

export default function Length() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">94 min</Button>
      </PopoverTrigger>
      <PopoverContent>
        <Text>4 min over the slot. Reel 3 is the longest.</Text>
      </PopoverContent>
    </Popover>
  )
}
