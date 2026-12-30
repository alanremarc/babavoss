// A slot that the baba fills with something of its own.
import type { ReactNode } from "react"
import { Layout } from "./slot.tsx"

/** For what no other layout does. It gives the whole slot, and the parts inside have their usual look. */
export function Custom({ children }: { children?: ReactNode }) {
  return <Layout name="Custom">{children}</Layout>
}
