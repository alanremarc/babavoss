// The round in the sidebar: its goal and its proposals, each with what can be done to it

import { useState, type KeyboardEvent } from "react"
import { PencilIcon, PlusIcon } from "lucide-react"
import { Button, Input, Sidebar, Textarea } from "babavoss/ui"
import { ShellSection } from "./shell.tsx"
import { DOT, type PageFacts, type ProposalFact, type ProposalStatus, type Run } from "./facts.ts"

const GROUPS: readonly { status: ProposalStatus; label: string }[] = [
  { status: "open", label: "Open" },
  { status: "settled", label: "Settled" },
  { status: "dropped", label: "Dropped" },
]

function onEnter(submit: () => void, cancel: () => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      submit()
    } else if (event.key === "Escape") {
      cancel()
    }
  }
}

function Reason({ text }: { text: string | null }) {
  return text ? <p className="text-meta text-destructive">{text}</p> : null
}

function Goal({ goal, canSet, run }: { goal: string; canSet: boolean; run: Run }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [reason, setReason] = useState<string | null>(null)
  const unset = goal === "none yet"
  const save = async () => {
    const refused = await run("goal", { text: draft ?? "" })

    setReason(refused)
    if (!refused) {
      setDraft(null)
    }
  }

  return (
    <Sidebar.Section
      title="Goal"
      action={
        canSet && draft === null ? (
          <Button variant="ghost" size="icon-xs" tip="Change the goal" aria-label="Change the goal" onClick={() => setDraft(unset ? "" : goal)}>
            <PencilIcon />
          </Button>
        ) : undefined
      }
    >
      {draft === null ? (
        <p className={unset ? "text-body text-muted-foreground" : "text-body text-foreground"}>{unset ? "No goal yet" : goal}</p>
      ) : (
        <>
          <Input
            autoFocus
            value={draft}
            placeholder="What this round is after"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onEnter(() => void save(), () => setDraft(null))}
          />
          <Reason text={reason} />
        </>
      )}
    </Sidebar.Section>
  )
}

function ProposalRow({
  proposal,
  about,
  picked,
  offered,
  run,
  onPick,
  onShow,
}: {
  proposal: ProposalFact
  /** The heading of the section it is about, while the design has it. */
  about: string | undefined
  picked: boolean
  offered: ReadonlySet<string>
  run: Run
  onPick: (id: number | null) => void
  onShow: (key: string) => void
}) {
  const [why, setWhy] = useState<string | null>(null)
  const [reason, setReason] = useState<string | null>(null)
  const send = async (action: string, payload: Record<string, unknown> = {}) => {
    const refused = await run(action, { id: proposal.id, ...payload })

    setReason(refused)
    if (!refused) {
      setWhy(null)
    }
  }
  const open = proposal.status === "open"

  return (
    <div className={picked ? "rounded-md bg-accent" : "rounded-md"}>
      <button
        type="button"
        aria-expanded={picked}
        className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-start text-body text-foreground hover:bg-muted"
        onClick={() => onPick(picked ? null : proposal.id)}
      >
        <span aria-hidden className={`mt-1.5 size-1.5 shrink-0 rounded-full ${DOT[proposal.status]}`} />
        <span className={picked ? "min-w-0 flex-1" : "line-clamp-2 min-w-0 flex-1"}>{proposal.text}</span>
        <span className="shrink-0 font-mono text-meta text-muted-foreground tabular-nums">{proposal.id}</span>
      </button>
      {picked && (
        <div className="flex flex-col gap-1.5 px-1.5 pt-0.5 pb-2 pl-5">
          {proposal.why && <p className="text-meta text-muted-foreground">Because {proposal.why}</p>}
          {proposal.section && (
            <button type="button" className="self-start text-meta text-primary hover:underline" onClick={() => onShow(proposal.section ?? "")}>
              About {about ?? proposal.section}
            </button>
          )}
          {why !== null && (
            <Input
              autoFocus
              value={why}
              placeholder="Why it is dropped"
              onChange={(e) => setWhy(e.target.value)}
              onKeyDown={onEnter(() => void send("drop", { why }), () => setWhy(null))}
            />
          )}
          <div className="flex flex-wrap gap-1">
            {open && offered.has("settle") && (
              <Button size="xs" onClick={() => void send("settle")}>
                Settle
              </Button>
            )}
            {open && offered.has("drop") && (
              <Button size="xs" variant="secondary" onClick={() => (why === null ? setWhy("") : void send("drop", { why }))}>
                Drop
              </Button>
            )}
            {!open && offered.has("reopen") && (
              <Button size="xs" variant="secondary" onClick={() => void send("reopen")}>
                Reopen
              </Button>
            )}
            {offered.has("remove") && (
              <Button size="xs" variant="ghost" onClick={() => void send("remove")}>
                Remove
              </Button>
            )}
          </div>
          <Reason text={reason} />
        </div>
      )}
    </div>
  )
}

export function RoundPanel({
  facts,
  offered,
  run,
  picked,
  onPick,
  onShow,
}: {
  facts: PageFacts
  offered: ReadonlySet<string>
  run: Run
  picked: number | null
  onPick: (id: number | null) => void
  onShow: (key: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [reason, setReason] = useState<string | null>(null)
  const add = async () => {
    const refused = await run("propose", { text: draft ?? "" })

    setReason(refused)
    if (!refused) {
      setDraft(null)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <Goal goal={facts.goal} canSet={offered.has("goal")} run={run} />
      <Sidebar.Section
        title="Proposals"
        action={
          offered.has("propose") && draft === null ? (
            <Button variant="ghost" size="icon-xs" tip="Add a proposal" aria-label="Add a proposal" onClick={() => setDraft("")}>
              <PlusIcon />
            </Button>
          ) : undefined
        }
      >
        {draft !== null && (
          <>
            <Textarea
              autoFocus
              value={draft}
              placeholder="One change to the design"
              className="min-h-12 text-body"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onEnter(() => void add(), () => setDraft(null))}
            />
            <Reason text={reason} />
          </>
        )}
        {facts.list.length === 0 && draft === null && <p className="text-body text-muted-foreground">None yet</p>}
        {GROUPS.map(({ status, label }) => {
          const group = facts.list.filter((p) => p.status === status)

          return group.length === 0 ? null : (
            <div key={status} className="flex flex-col gap-0.5">
              <p className="px-1.5 text-meta text-muted-foreground">
                {label} <span className="font-mono tabular-nums">{group.length}</span>
              </p>
              {group.map((p) => (
                <ProposalRow key={p.id} proposal={p} about={facts.sections.find((s) => s.key === p.section)?.heading} picked={picked === p.id} offered={offered} run={run} onPick={onPick} onShow={onShow} />
              ))}
            </div>
          )
        })}
      </Sidebar.Section>
      <ShellSection preview={facts.preview} offered={offered} run={run} />
    </div>
  )
}
