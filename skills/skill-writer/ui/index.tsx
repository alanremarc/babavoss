// The screen of a skill-writer: the skill's files by when they are read, the open one, and in it the changes to decide on

import { useCallback, useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { CheckIcon, FileIcon, ListTreeIcon, MinusIcon, XIcon } from "lucide-react"
import { reachOf, ROOT_FILE, routeOf, skillFacts } from "../facts.ts"
import type { Check, FileFact, ProposalFact, SkillFacts } from "../facts.ts"
import { parseDoc } from "../grammar.ts"
import type { Block } from "../grammar.ts"
import { resolveLink } from "../skill.ts"
import { Line, Prose } from "./lines.tsx"
import type { Follow } from "./lines.tsx"

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Sends one action, and tells whether it was done. */
type Run = (action: string, payload: unknown) => Promise<boolean>

/** The view of the file that is open, kept up to date, and the one way to act. The screen holds no other copy of the work. */
function useSession(screen: BabavossScreen) {
  const [current, setCurrent] = useState<ScreenView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const route = useRef(routeOf(ROOT_FILE))

  /** An answer can arrive after a newer one, or for a file that is no longer open. */
  const take = useCallback((next: ScreenView) => {
    if (next.view.route === route.current) {
      setCurrent((now) => (now && next.gen < now.gen ? now : next))
    }
  }, [])

  const show = useCallback(
    (path: string) => {
      route.current = routeOf(path)
      setError(null)
      screen.view(route.current).then(take, (err: unknown) => setError(messageOf(err)))
    },
    [screen, take]
  )

  useEffect(() => {
    const stop = screen.subscribe(take)

    show(ROOT_FILE)

    return stop
  }, [screen, take, show])

  const run: Run = async (action, payload) => {
    try {
      const { result } = await screen.act(action, payload, { route: route.current })

      setError(result.ok ? null : result.reason)
      take(await screen.view(route.current))

      return result.ok
    } catch (err) {
      setError(messageOf(err))

      return false
    }
  }

  return { view: current?.view ?? null, run, show, error }
}

function FileButton({
  file,
  isOpen,
  waiting,
  onOpen,
}: {
  file: FileFact
  isOpen: boolean
  waiting: number
  onOpen: () => void
}) {
  const Icon = file.shape === "structured" ? ListTreeIcon : FileIcon

  return (
    <button
      type="button"
      aria-current={isOpen}
      title={`${file.path}, ${file.shape}`}
      className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-note hover:bg-hover aria-[current=true]:bg-picked"
      onClick={onOpen}
    >
      <Icon size={13} className="shrink-0 text-soft" />
      <span className="min-w-0 flex-1 truncate">{file.path.split("/").pop()}</span>
      <span className="min-w-3 text-right text-meta text-accent tabular-nums">{waiting || ""}</span>
    </button>
  )
}

const GROUPS = [
  ["always", "Always read"],
  ["led", "Read when needed"],
  ["lost", "Nothing leads here"],
] as const

function Files({ facts, open }: { facts: SkillFacts; open: (path: string) => void }) {
  return (
    <nav
      aria-label="Files of the skill"
      className="shrink-0 border-line p-3 max-sm:border-b sm:w-52 sm:overflow-y-auto sm:border-r"
    >
      {GROUPS.map(([reach, title]) => {
        const files = facts.files.filter((file) => reachOf(file) === reach)

        return files.length === 0 ? null : (
          <section key={reach} className="mb-3">
            <h2 className="px-2 pb-1 text-meta text-soft">{title}</h2>
            {files.map((file) => (
              <FileButton
                key={file.path}
                file={file}
                isOpen={facts.open?.path === file.path}
                waiting={facts.proposals.filter((one) => one.file === file.path).length}
                onOpen={() => open(file.path)}
              />
            ))}
          </section>
        )
      })}
    </nav>
  )
}

function Button({
  main = false,
  disabled = false,
  onClick,
  children,
}: {
  main?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={`h-7 rounded-md border px-2.5 text-note font-medium disabled:opacity-40 ${main ? "border-transparent bg-ink text-ground enabled:hover:opacity-90" : "border-line enabled:hover:bg-hover"}`}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

const Raw = ({ text, isOld = false }: { text: string; isOld?: boolean }) =>
  text ? (
    <pre
      className={`overflow-x-auto py-1 font-mono text-note whitespace-pre-wrap ${isOld ? "text-soft line-through" : ""}`}
    >
      {text}
    </pre>
  ) : null

/** One change, where it would go: what it takes out struck through, what it puts in, why, and the person's two answers. */
function Proposal({
  one,
  facts,
  asLines,
  follow,
  run,
}: {
  one: ProposalFact
  facts: SkillFacts
  asLines: boolean
  follow: Follow
  run: Run
}) {
  const note = facts.notes.find((each) => each.id === one.note)
  const lines = (text: string) =>
    parseDoc(text).blocks.map((block) => <Line key={block.line} block={block} follow={follow} />)

  return (
    <section aria-label={`Proposal ${one.id}`} className="my-1.5 rounded-md border border-accent/50 px-3 py-2">
      {one.does === "delete" ? (
        <p>Delete this file</p>
      ) : asLines && one.fits ? (
        <>
          {one.removed && <div className="text-soft line-through opacity-70">{lines(one.removed)}</div>}
          {lines(one.added)}
        </>
      ) : (
        <>
          <Raw text={one.removed} isOld />
          <Raw text={one.added} />
        </>
      )}
      <div className="mt-1.5 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-48 flex-1 text-note text-soft">
          <p>{one.why}</p>
          {note && <p>From a note: {note.text}</p>}
          {!one.fits && <p className="text-warn">The file has changed since, so this no longer fits.</p>}
        </div>
        <div className="flex gap-1.5">
          <Button onClick={() => void run("decline", { id: one.id })}>Decline</Button>
          <Button main disabled={!one.fits} onClick={() => void run("accept", { id: one.id })}>
            Accept
          </Button>
        </div>
      </div>
    </section>
  )
}

const Checks = ({ checks }: { checks: readonly Check[] }) => (
  <>
    {checks.map((check) => (
      <p key={check.text} className="py-0.5 text-note text-warn first-letter:uppercase">
        {check.text}
      </p>
    ))}
  </>
)

/** Whether a change takes out lines of a block. */
const touches = (one: ProposalFact, block: Block): boolean =>
  one.fits && one.removed !== "" && one.line <= block.end && one.line + one.removed.split("\n").length > block.line

/** The block after which a change is shown, or -1 for before them all. */
const placeOf = (one: ProposalFact, blocks: readonly Block[]): number =>
  blocks.findLastIndex((block) => (one.removed ? block.line <= one.line : block.end < one.line))

function Structured({
  blocks,
  checks,
  proposals,
  ...rest
}: {
  blocks: readonly Block[]
  checks: readonly Check[]
  proposals: readonly ProposalFact[]
  facts: SkillFacts
  follow: Follow
  run: Run
}) {
  const at = (place: number) =>
    proposals
      .filter((one) => placeOf(one, blocks) === place)
      .map((one) => <Proposal key={one.id} one={one} asLines {...rest} />)
  const isWithin = (check: Check, block: Block): boolean =>
    check.line !== undefined && check.line >= block.line && check.line <= block.end

  return (
    <>
      <Checks checks={checks.filter((check) => !blocks.some((block) => isWithin(check, block)))} />
      {at(-1)}
      {blocks.map((block, i) => (
        <div key={block.line}>
          {/* A change shows the lines it takes out itself. */}
          {!proposals.some((one) => touches(one, block)) && <Line block={block} follow={rest.follow} />}
          <Checks checks={checks.filter((check) => isWithin(check, block))} />
          {at(i)}
        </div>
      ))}
    </>
  )
}

function DropButton({ id, run }: { id: string; run: Run }) {
  return (
    <button
      type="button"
      title="Remove"
      aria-label={`Remove ${id}`}
      className="flex size-5 shrink-0 items-center justify-center rounded text-soft opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100"
      onClick={() => void run("drop", { id })}
    >
      <XIcon size={12} />
    </button>
  )
}

/** When an agent loads the skill, and the requests that sentence is held against. */
function Starts({ facts, run }: { facts: SkillFacts; run: Run }) {
  return (
    <section aria-label="When the skill starts" className="mb-5">
      <p>{facts.description}</p>
      {facts.cases.length > 0 && (
        <ul className="mt-2 grid gap-x-5 text-note sm:grid-cols-2">
          {[...facts.cases]
            .sort((a, b) => Number(b.fires) - Number(a.fires))
            .map((one) => (
              <li
                key={one.id}
                className="group flex min-h-6 items-center gap-1.5"
                title={one.fires ? "Should start the skill" : "Should not start it"}
              >
                {one.fires ? (
                  <CheckIcon size={12} className="shrink-0 text-good" />
                ) : (
                  <MinusIcon size={12} className="shrink-0 text-soft" />
                )}
                <span className={`min-w-0 ${one.fires ? "" : "text-soft"}`}>“{one.ask}”</span>
                <DropButton id={one.id} run={run} />
              </li>
            ))}
        </ul>
      )}
    </section>
  )
}

/** What went wrong with the skill, and what is open: the person's way to say it, whatever file they look at. */
function Notes({ facts, run }: { facts: SkillFacts; run: Run }) {
  const [draft, setDraft] = useState("")
  const add = async () => {
    if (draft.trim() && (await run("note", { text: draft }))) {
      setDraft("")
    }
  }

  return (
    <section aria-label="Notes" className="mt-10 border-t border-line pt-4">
      <h2 className="pb-1 text-meta text-soft">Notes: what went wrong, and what is open</h2>
      <ul>
        {facts.notes.map((note) => (
          <li key={note.id} className="group flex min-h-7 items-center gap-2 text-note">
            <span className="min-w-0 flex-1">{note.text}</span>
            {!facts.proposals.some((one) => one.note === note.id) && <DropButton id={note.id} run={run} />}
          </li>
        ))}
      </ul>
      <input
        aria-label="Add a note"
        placeholder="Add a note for the agent"
        value={draft}
        className="mt-1 h-8 w-full rounded-md border border-line bg-field px-2.5 text-note placeholder:text-soft"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            void add()
          }
        }}
      />
    </section>
  )
}

function Page({ screen }: { screen: BabavossScreen }) {
  const { view, run, show, error } = useSession(screen)
  const main = useRef<HTMLElement>(null)
  const facts = view && skillFacts(view.facts)
  const path = facts?.open?.path

  // In braces: the browser answers with a promise, and React would take that for a cleanup.
  useEffect(() => {
    main.current?.scrollTo(0, 0)
  }, [path])
  if (!facts || !path) {
    return <p className="flex h-full items-center justify-center text-soft">{error ?? ""}</p>
  }

  const open = facts.open!
  const file = facts.files.find((one) => one.path === path)
  const checks = facts.checks.filter((check) => check.file === path)
  const proposals = facts.proposals.filter((one) => one.file === path)
  /** Changes to files that are not there have no page of their own. */
  const homeless = facts.proposals.filter((one) => !facts.files.some((each) => each.path === one.file))
  const follow: Follow = (target) => {
    const to = /^[a-z][a-z0-9+.-]*:/i.test(target) ? null : resolveLink(path, target.replace(/#.*$/, ""))

    return to && facts.files.some((one) => one.path === to) ? () => show(to) : undefined
  }
  const lead = file?.from.find((one) => one.when)

  return (
    <div className="flex h-full max-sm:flex-col max-sm:overflow-y-auto">
      {facts.files.length > 0 && <Files facts={facts} open={show} />}
      <main ref={main} className="min-w-0 flex-1 sm:overflow-y-auto">
        <div className="mx-auto max-w-2xl px-6 py-5">
          <header className="mb-3 flex flex-wrap items-baseline gap-x-2">
            <h1 className="text-title font-semibold">
              {path === ROOT_FILE ? facts.name || "New skill" : path.split("/").pop()}
            </h1>
            {file && (
              <p className="text-note text-soft">
                {file.shape === "structured" ? "Structured" : "Freeform"}
                {file.lines ? `, ${file.lines} lines` : ""}
                {lead ? `, opened from “${lead.when}”` : ""}
              </p>
            )}
          </header>
          <p role="status" className="min-h-4 text-note text-danger">
            {error ?? facts.trouble ?? ""}
          </p>

          {path === ROOT_FILE && <Starts facts={facts} run={run} />}
          {path === ROOT_FILE &&
            homeless.map((one) => (
              <div key={one.id}>
                <h2 className="pt-3 text-note font-medium">New file: {one.file}</h2>
                <Proposal one={one} facts={facts} asLines={false} follow={follow} run={run} />
              </div>
            ))}

          {open.blocks ? (
            <Structured
              blocks={open.blocks}
              checks={checks}
              proposals={proposals}
              facts={facts}
              follow={follow}
              run={run}
            />
          ) : (
            <>
              <Checks checks={checks} />
              {proposals.map((one) => (
                <Proposal key={one.id} one={one} facts={facts} asLines={false} follow={follow} run={run} />
              ))}
              {open.text === undefined ? (
                <p className="text-soft">{facts.files.length > 0 ? open.missing : "Nothing is written yet."}</p>
              ) : /\.md$/i.test(path) ? (
                <Prose text={open.text} follow={follow} />
              ) : (
                <div className="prose-text">
                  <pre>{open.text}</pre>
                </div>
              )}
            </>
          )}
          <Notes facts={facts} run={run} />
        </div>
      </main>
    </div>
  )
}

const screen = window.__babavossScreen
const root = createRoot(document.getElementById("app")!)

root.render(screen ? <Page screen={screen} /> : <p className="p-4 text-soft">Open this page with babavoss open.</p>)
