// Layout and text for babas: named steps in place of utility classes, so a view needs no stylesheet of its own.
import { Component } from "react"
import type { ComponentProps, HTMLAttributes, ReactNode } from "react"
import { cn } from "./cn.ts"
import type { DotMark } from "./dot.tsx"
import { Heading } from "./heading.tsx"

export type Gap = "none" | "xs" | "sm" | "md" | "lg" | "xl"
const gaps: Record<Gap, string> = {
  none: "gap-0",
  xs: "gap-1",
  sm: "gap-2",
  md: "gap-4",
  lg: "gap-6",
  xl: "gap-10",
}
type Align = "start" | "center" | "end" | "stretch" | "baseline"
const aligns: Record<Align, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
  baseline: "items-baseline",
}
/** Every part also takes what a plain element takes: `className`, `style`, events, `ref`. */
type Box = ComponentProps<"div">

/** Things under each other. */
export function Stack({ gap = "md", align = "stretch", className, ...rest }: Box & { gap?: Gap; align?: Align }) {
  return <div className={cn("flex min-w-0 flex-col", gaps[gap], aligns[align], className)} {...rest} />
}

/** Things beside each other. They wrap when the column is too narrow. */
export function Inline({
  gap = "sm",
  align = "center",
  between = false,
  wrap = true,
  className,
  ...rest
}: Box & {
  gap?: Gap
  align?: Align
  /** Pushes the first and the last to the edges. */
  between?: boolean
  wrap?: boolean
}) {
  return (
    <div
      data-slot="inline"
      className={cn(
        "flex min-w-0",
        wrap && "flex-wrap",
        between && "justify-between",
        gaps[gap],
        aligns[align],
        className
      )}
      {...rest}
    />
  )
}

/** Equal cells, as many beside each other as fit at `min` pixels. */
export function Grid({ gap = "sm", min = 160, className, style, ...rest }: Box & { gap?: Gap; min?: number }) {
  return (
    <div
      className={cn("grid min-w-0", gaps[gap], className)}
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}px, 100%), 1fr))`, ...style }}
      {...rest}
    />
  )
}

/** A titled part of a screen. Its content lines up with the text of the rows around it. */
export function Section({
  title,
  mark,
  action,
  className,
  children,
  ...rest
}: ComponentProps<"section"> & {
  /** A dot after the title that says how things stand with this part. */
  mark?: DotMark
  /** A control for this part, such as a small icon button, at the end of its title. */
  action?: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className={cn("min-w-0 px-2.5 [&_[data-slot=facts]]:px-0 [&_[data-slot=rows]]:-mx-2.5", className)}
      {...rest}
    >
      {title && <Heading title={title} mark={mark} action={action} className="pb-1.5" />}
      {children}
    </section>
  )
}

/** A raised surface for one thing that stands apart, such as a preview. Lists need none. */
export function Card({ className, ...rest }: Box) {
  return <div className={cn("min-w-0 rounded-2xl border border-border-subtle bg-card p-4", className)} {...rest} />
}

/** The part of a view that scrolls, filling the height that is left. It fades out where there is more, down and across. */
export function Scroll({ className, ...rest }: Box) {
  return <div className={cn("pane flex-1", className)} {...rest} />
}

export type Tone = "default" | "muted" | "subtle" | "danger" | "success" | "warning"
const tones: Record<Tone, string> = {
  default: "",
  muted: "text-muted-foreground",
  subtle: "text-subtle-foreground",
  danger: "text-destructive",
  success: "text-success",
  warning: "text-warning",
}
export type TextSize = "note" | "small" | "body" | "read" | "title" | "display"
const sizes: Record<TextSize, string> = {
  note: "text-xs",
  small: "text-sm",
  body: "text-base",
  read: "text-[0.9375rem]/relaxed",
  title: "text-lg",
  display: "text-2xl tracking-tight",
}

/** Words in one of six sizes. `body` is 13 px for short text, `read` 15 px for text somebody reads through. A span keeps the size around it. */
export function Text({
  as: As = "p",
  size = As === "span" ? undefined : "body",
  tone = "default",
  strong = false,
  mono = false,
  truncate = false,
  selectable = false,
  className,
  ...rest
}: HTMLAttributes<HTMLElement> & {
  as?: "p" | "span" | "div" | "h2" | "h3" | "label" | "time"
  size?: TextSize
  tone?: Tone
  strong?: boolean
  mono?: boolean
  /** Keeps it on one line and fades out what does not fit. */
  truncate?: boolean
  selectable?: boolean
}) {
  return (
    <As
      className={cn(
        "min-w-0 tabular-nums",
        size && sizes[size],
        tones[tone],
        strong && "font-medium",
        mono && "font-mono",
        truncate ? "truncate" : "[overflow-wrap:anywhere] whitespace-pre-line",
        selectable && "select-text",
        className
      )}
      {...rest}
    />
  )
}

/** Styles the plain HTML inside it for reading: headings, paragraphs, lists, tables, quotes and code. */
export function Prose({ className, ...rest }: ComponentProps<"article">) {
  return (
    <article
      className={cn(
        `mx-auto max-w-[740px] px-5 pt-8 pb-28 text-[14px] leading-[1.75] [overflow-wrap:anywhere] sm:px-10 sm:pt-10
        [&_h1]:mb-5 [&_h1]:text-[26px] [&_h1]:leading-tight [&_h1]:font-semibold [&_h1]:tracking-tight
        [&_h2]:mt-9 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight
        [&_h3]:mt-6 [&_h3]:font-semibold [&_p]:my-3 [&_strong]:font-semibold
        [&_blockquote]:my-5 [&_blockquote]:border-l-2 [&_blockquote]:border-selection/60 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground
        [&_ul]:list-disc [&_ol]:list-decimal [&_li]:my-2 [&_li]:pl-1 [&_li::marker]:text-subtle-foreground [&_:is(ol,ul)]:pl-5
        [&_pre]:my-4 [&_pre]:overflow-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-4
        [&_pre>code]:scroll-fade [&_pre>code]:block [&_pre>code]:overflow-x-auto
        [&_code]:text-[.9em] [&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-accent [&_:not(pre)>code]:px-1
        [&_table]:w-full [&_table]:text-base [&_:is(td,th)]:border-b [&_:is(td,th)]:py-2 [&_:is(td,th)]:pr-4 [&_th]:text-left`,
        className
      )}
      {...rest}
    />
  )
}

/** Source text or a command. A click selects all of it. */
export function Code({ children, className }: { children: string; className?: string }) {
  return (
    <pre className={cn("rounded-2xl bg-muted px-4 py-3 font-mono text-sm leading-relaxed select-all", className)}>
      <code className="scroll-fade block overflow-x-auto">{children}</code>
    </pre>
  )
}

/** Keeps a failure in the part that caused it. Every slot of a page layout and `mount` already have one around their content. */
export class Safe extends Component<{ children?: ReactNode }, { failure: string }> {
  state = { failure: "" }
  static getDerivedStateFromError(error: unknown) {
    return { failure: error instanceof Error ? error.message : String(error) }
  }
  render(): ReactNode {
    if (!this.state.failure) return this.props.children
    return (
      <Section>
        <Text role="alert" tone="danger">
          {"This part failed: " + this.state.failure}
        </Text>
      </Section>
    )
  }
}
