// Class-name merger of the primitives. The type scale in styles.css keeps Tailwind's own names, so the defaults know it.
import { cn as merge } from "cn"

/** Joins the class names that are there. */
export function cn(...classes: readonly (string | false | null | undefined)[]): string {
  return merge(...classes)
}
