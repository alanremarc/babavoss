// A way out of a baba: to another baba in Voss, or to another site in a new tab.
import type { ReactNode } from "react"
import { ArrowUpRight } from "lucide-react"
import { voss } from "../adapters/baba.ts"
import { cn } from "../ui/cn.ts"

const outside = (href: string) => /^https?:/.test(href)

/** Leads to another site in a new tab, or to another baba by its address in Voss. */
export function Link({ href, children, className }: { href: string; children?: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      title={href}
      className={cn(
        "rounded-sm underline decoration-border underline-offset-3 outline-offset-2 hover:decoration-current",
        className
      )}
      onClick={(e) => {
        // The sandbox opens nothing by itself.
        e.preventDefault()
        void voss.open(href)
      }}
    >
      {children ?? href}
      {outside(href) && <ArrowUpRight aria-hidden className="ml-0.5 inline size-3 text-subtle-foreground" />}
    </a>
  )
}
