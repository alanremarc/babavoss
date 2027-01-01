// A slot that the baba fills with something of its own.
import { useContext } from "react"
import type { ReactNode } from "react"
import { Layout, SlotPlace } from "./slot.tsx"

/** For what no other layout does. It gives the whole slot, and the parts inside have their usual look. */
export function Custom({ children }: { children?: ReactNode }) {
  const { heading } = useContext(SlotPlace)
  return (
    <Layout name="Custom" data-tools-pad>
      {heading && <div className="mx-auto w-full max-w-2xl shrink-0 px-2 pt-1 pb-3">{heading}</div>}
      {children}
    </Layout>
  )
}
