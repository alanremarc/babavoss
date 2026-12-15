// Review: a change judged from a base to the working tree, read through several perspectives, each by its own reviewer,
// each recording its findings straight onto the surface. The score is arithmetic over those findings and signatures
// (score.ts), written by nobody. A signature binds the tree it was given on, and an edit after it turns it stale with no
// call from anyone: the surface looks at the working tree itself. Reviews outlive the session, kept through the port.
// A perspective is written from only by the holder of its seat: a key the reviewer made up, kept here as its SHA-256 alone,
// so neither the builder, nor root, nor another reviewer can find, close or sign as it; a seat freed is freed out loud.
import { createHash, timingSafeEqual } from "node:crypto"
import { action, detail, surface, view, type Update } from "babavoss/core"
import { port, type Port } from "./port.ts"
import { FRAMINGS, SEVERITIES, type Finding, type Perspective, type Quote, type Review, type SeatStep, type Touched } from "./records.ts"
import { RULE, scored, standing, WEIGHTS } from "./score.ts"

export type Model = {
  reviews: Review[]
  /** Reviews started whose first reading has not landed: kept nowhere until it does. */
  starting: Review[]
  /** Reviews being read now. */
  reading: number[]
  /** The working tree now, as last looked at; undefined outside a repository, or before the first look. */
  now: string | undefined
  looked: boolean
}

export type Event =
  | { kind: "loaded"; reviews: Review[] }
  | { kind: "tree"; tree: string | undefined }
  | { kind: "read"; n: number; baseTree: string; said: string; head: string; files: Touched[]; t: number }
  | { kind: "unread"; n: number; why: string }
  | { kind: "quoted"; n: number; k: number; quote: Quote }
  | { kind: "failed"; text: string }

export type Command =
  | { kind: "hear" }
  | { kind: "look" }
  | { kind: "read"; n: number; base: string; based?: { tree: string; said: string } }
  | { kind: "save"; review: Review }
  | { kind: "quote"; n: number; k: number; tree: string; file: string; line: number }

type Result = Update<Model, Command>

const NAME = /^[a-z][a-z0-9-]{0,31}$/
const short = (tree: string) => tree.slice(0, 7)
const by = (actor: string) => (actor === "person" ? "person" : "agent")
const latest = (r: Review) =>
  Math.max(
    r.t,
    r.read,
    r.account?.t ?? 0,
    ...r.findings.flatMap((f) => [f.t, ...f.trail.map((s) => s.t)]),
    ...r.perspectives.flatMap((p) => [p.signature?.t ?? 0, ...(p.seats ?? []).map((s) => s.t)]),
  )

/** A key a reviewer makes up: long enough that nobody guesses it, one word so a shell passes it whole. */
const KEY = /^\S{16,256}$/
const hashOf = (key: string) => createHash("sha256").update(key).digest()
/** Why `key` does not open `p`'s seat, in words that never repeat it; undefined where it does. */
const unseated = (p: Perspective, key: string): string | undefined => {
  if (!p.seat) return `${p.name}'s seat is not claimed: claim it first with a key of your own (claim key=), then pass that key on every call`
  if (!key) return `${p.name}'s seat is claimed: only its holder finds, closes and signs from it, passing its key`
  if (!timingSafeEqual(hashOf(key), Buffer.from(p.seat.hash, "hex"))) return `that is not the key of ${p.name}'s seat: only the reviewer who claimed it writes from it`

  return undefined
}
const reseats = (p: Perspective) => (p.seats ?? []).filter((s) => s.act === "reseated").length

/** The surface over a repository and its records, both reached through `io`, the real port or a spec's stand-in. */
export function createReview(io: Port) {
  const own = (r: Review) => r.dir === io.dir
  /** The working tree now, for a review of this worktree; a review of another is judged by its own record alone. */
  const nowOf = (m: Model, r: Review) => (own(r) ? m.now : undefined)
  const moved = (m: Model, r: Review) => {
    const now = nowOf(m, r)

    return now !== undefined && now !== r.head
  }
  const reviewAt = (m: Model, n: number) => m.reviews.find((r) => r.n === n) ?? m.starting.find((r) => r.n === n)
  const saved = (m: Model, review: Review): Result => {
    const next = { ...review, v: review.v + 1 }

    return { model: { ...m, reviews: [...m.reviews.filter((r) => r.n !== next.n), next].sort((a, b) => a.n - b.n) }, commands: [{ kind: "save", review: next }] }
  }
  /** Why a review cannot be judged now, where it cannot: not yet read, being read, or of another worktree. */
  const unready = (m: Model, r: Review | undefined, n: number): string | undefined => {
    if (!r) return `no review is ${n}`
    if (!own(r)) return `review ${n} reads ${r.dir}: act on it from a session in that worktree`
    if (m.reading.includes(n) || !r.head) return `review ${n} is being read: call again in a moment`

    return undefined
  }
  const reading = (m: Model, r: Review): Result => ({ model: { ...m, reading: [...m.reading, r.n] }, commands: [{ kind: "read", n: r.n, base: r.base, based: { tree: r.baseTree, said: r.said } }] })

  const review = action({
    name: "review",
    description: "start a review of the change from a base (a branch, tag, commit or tree) to the working tree; the same base again reads its review afresh",
    subject: {},
    inputs: { base: { type: "string", kind: "line" } },
    update: (m: Model, { base }, call): Result => {
      const asked = base.trim()

      if (!m.looked) return { refused: "the surface has not looked at the repository yet: call again in a moment" }
      if (m.now === undefined) return { refused: `${io.dir} is not in a git repository: a review reads a change git can see` }
      if (!asked) return { refused: "a review needs a base: a branch, tag, commit or tree" }

      const there = [...m.reviews].reverse().find((r) => r.base === asked && own(r))

      if (there) return m.reading.includes(there.n) ? { refused: `review ${there.n} is being read now` } : reading(m, there)

      const n = Math.max(0, ...m.reviews.map((r) => r.n), ...m.starting.map((r) => r.n)) + 1
      const t = call.t ?? 0
      const it: Review = { n, v: 0, dir: io.dir, base: asked, baseTree: "", said: "", head: "", read: 0, files: [], perspectives: structuredClone(FRAMINGS), findings: [], t }

      return { model: { ...m, starting: [...m.starting, it], reading: [...m.reading, n] }, commands: [{ kind: "read", n, base: asked }] }
    },
  })

  const read = action({
    name: "read",
    description: ({ n }) => `read review ${n}'s change afresh: the working tree as it stands now becomes its head`,
    subject: { n: "number" },
    inputs: {},
    update: (m: Model, { n }): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const why = it && m.reading.includes(n) ? `review ${n} is being read now` : unready(m, it, n)

      return why || !it ? { refused: why ?? `no review is ${n}` } : reading(m, it)
    },
  })

  const account = action({
    name: "account",
    description: ({ n }) => `rewrite review ${n}'s account whole: what changed and where, how it was proved, and what was not`,
    subject: { n: "number" },
    inputs: { text: { type: "string", kind: "markdown" } },
    update: (m: Model, { n, text }, call): Result => {
      const it = m.reviews.find((r) => r.n === n)

      if (!it) return { refused: `no review is ${n}` }
      if (!text.trim()) return { refused: "an account says what changed, how it was proved, and what was not" }

      return saved(m, { ...it, account: { text: text.trim(), by: by(call.actor), t: call.t ?? 0 } })
    },
  })

  const perspective = action({
    name: "perspective",
    description: ({ n }) => `add a perspective to review ${n}, or rewrite one nobody has spoken from yet: its name, and its framing (what it takes the change as, attends, mutes, and what a finding names)`,
    subject: { n: "number" },
    inputs: { name: { type: "string", kind: "id" }, framing: { type: "string", kind: "markdown" } },
    update: (m: Model, { n, name, framing }): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const there = it?.perspectives.find((p) => p.name === name)

      if (!it) return { refused: `no review is ${n}` }
      if (!NAME.test(name)) return { refused: `a perspective's name is lower-case letters, digits and dashes, a letter first: not ${JSON.stringify(name)}` }
      if (!framing.trim()) return { refused: "a framing says what the change is taken as, what is attended and muted, and what a finding names" }
      if (there && (there.signature || it.findings.some((f) => f.perspective === name)))
        return { refused: `${name} has spoken: its framing stands as it was read; add a perspective under another name instead` }
      if (there?.seat) return { refused: `${name}'s seat is claimed: its reviewer reads the framing as it is; add a perspective under another name instead` }

      const next: Perspective = { ...there, name, framing: framing.trim() }

      return saved(m, { ...it, perspectives: there ? it.perspectives.map((p) => (p.name === name ? next : p)) : [...it.perspectives, next] })
    },
  })

  const drop = action({
    name: "drop_perspective",
    description: ({ n }) => `drop a perspective of review ${n} that nobody has spoken from: no finding and no signature`,
    subject: { n: "number" },
    inputs: { name: { type: "string", kind: "id" } },
    update: (m: Model, { n, name }): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const there = it?.perspectives.find((p) => p.name === name)
      const findings = it?.findings.filter((f) => f.perspective === name).length ?? 0

      if (!it) return { refused: `no review is ${n}` }
      if (!there) return { refused: `review ${n} has no perspective ${name}` }
      if (findings || there.signature)
        return { refused: `${name} has spoken (${findings} finding${findings === 1 ? "" : "s"}${there.signature ? ", a signature" : ""}): a perspective that has spoken stays, or its findings would leave the score` }
      if (there.seat) return { refused: `${name}'s seat is claimed: a reviewer is reading through it; reseat it first, saying why, if its reviewer is gone` }

      return saved(m, { ...it, perspectives: it.perspectives.filter((p) => p.name !== name) })
    },
  })

  const claim = action({
    name: "claim",
    description: ({ n, perspective: p }) =>
      `claim ${p}'s seat in review ${n} before anything else, with a key you made up (openssl rand -hex 16) and tell nobody: find, close and sign take it, and refuse anyone without it`,
    subject: { n: "number", perspective: "string" },
    inputs: { key: { type: "string", kind: "secret" } },
    update: (m: Model, { n, perspective: name, key }, call): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const p = it?.perspectives.find((x) => x.name === name)

      if (!it) return { refused: `no review is ${n}` }
      if (!p) return { refused: `review ${n} has no perspective ${name}` }
      if (p.seat) return { refused: `${name}'s seat is claimed already: one reviewer holds it; if that reviewer is gone, whoever convened the review reseats it, saying why` }
      if (!KEY.test(key)) return { refused: "a key is one word of at least 16 characters nobody could guess: make one with openssl rand -hex 16, and keep it to yourself" }

      const t = call.t ?? 0
      const step: SeatStep = { act: "claimed", by: by(call.actor), t }
      const next: Perspective = { ...p, seat: { hash: hashOf(key).toString("hex"), t }, seats: [...(p.seats ?? []), step] }

      return saved(m, { ...it, perspectives: it.perspectives.map((x) => (x.name === name ? next : x)) })
    },
  })

  const reseat = action({
    name: "reseat",
    description: ({ n, perspective: p }) =>
      `free ${p}'s seat in review ${n} for a new reviewer, the first being gone, saying why: its signature is voided and the review reads incomplete until the new holder signs; the reseat stays on the page`,
    subject: { n: "number", perspective: "string" },
    inputs: { why: { type: "string", kind: "markdown" } },
    update: (m: Model, { n, perspective: name, why }, call): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const p = it?.perspectives.find((x) => x.name === name)

      if (!it) return { refused: `no review is ${n}` }
      if (!p) return { refused: `review ${n} has no perspective ${name}` }
      if (!p.seat) return { refused: `${name}'s seat is free already: a reviewer claims it` }
      if (!why.trim()) return { refused: "a reseat says in why what became of the reviewer who held the seat" }

      const step: SeatStep = { act: "reseated", why: why.trim(), ...(p.signature && { voided: p.signature.head }), by: by(call.actor), t: call.t ?? 0 }
      const { seat: _, signature: __, ...rest } = p
      const next: Perspective = { ...rest, seats: [...(p.seats ?? []), step] }

      return saved(m, { ...it, perspectives: it.perspectives.map((x) => (x.name === name ? next : x)) })
    },
  })

  const find = action({
    name: "find",
    description: ({ n, perspective: p }) =>
      `record a finding of ${p} in review ${n}, as it is found: file a path of the change and line its line in the head tree (file empty and line 0 for the change as a whole); a blocker or should names in breaks the input, state or contract that fails`,
    subject: { n: "number", perspective: "string" },
    inputs: {
      key: { type: "string", kind: "secret" },
      file: { type: "string", kind: "path" },
      line: "number",
      severity: { type: "string", choices: SEVERITIES },
      text: { type: "string", kind: "markdown" },
      breaks: { type: "string", kind: "markdown", optional: true },
    },
    update: (m: Model, { n, perspective: p, key, file, line, severity, text, breaks = "" }, call): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const why = unready(m, it, n)
      const seat = it?.perspectives.find((x) => x.name === p)

      if (why || !it) return { refused: why ?? `no review is ${n}` }
      if (!seat) return { refused: `review ${n} has no perspective ${p}: it has ${it.perspectives.map((x) => x.name).join(", ") || "none"}` }

      const locked = unseated(seat, key)

      if (locked) return { refused: locked }
      if (moved(m, it)) return { refused: `the working tree moved since review ${n} was read: read n=${n} again, then pin the finding to a line of the tree as it is` }

      const touched = it.files.find((f) => f.path === file)

      if (file && !touched) return { refused: `${file} is not in this change; its files: ${it.files.map((f) => f.path).join(", ") || "none"}` }
      if (!Number.isInteger(line) || line < 0) return { refused: "line is a whole number: a line of the file in the head tree, or 0" }
      if (!file && line !== 0) return { refused: "a finding on the change as a whole has file empty and line 0" }
      if (touched && line > touched.lines) return { refused: `${file} has ${touched.lines} line${touched.lines === 1 ? "" : "s"} in the head tree${touched.status === "deleted" ? " (it is deleted)" : ""}: line ${line} is past its end` }
      if (!text.trim()) return { refused: "a finding says what is wrong" }
      if (severity !== "note" && !breaks.trim())
        return { refused: `a ${severity} names in breaks the input, state or contract that fails; without one it is a note` }

      const k = Math.max(0, ...it.findings.map((f) => f.k)) + 1
      const finding: Finding = { k, perspective: p, file, line, severity, text: text.trim(), breaks: breaks.trim(), state: "open", trail: [], tree: it.head, by: by(call.actor), t: call.t ?? 0 }
      const r = saved(m, { ...it, findings: [...it.findings, finding] })

      if ("refused" in r || !file || !line || touched?.status === "deleted") return r

      return { ...r, commands: [...(r.commands ?? []), { kind: "quote", n, k, tree: it.head, file, line }] }
    },
  })

  const mark = action({
    name: "mark",
    description: ({ n }) => `answer finding k of review ${n} as whoever made the change: fixed or disputed, with the evidence in note; open takes an answer back. It moves no score: only a reviewer's close does`,
    subject: { n: "number" },
    inputs: { k: "number", state: { type: "string", choices: ["fixed", "disputed", "open"] }, note: { type: "string", kind: "markdown" } },
    update: (m: Model, { n, k, state, note }, call): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const finding = it?.findings.find((f) => f.k === k)

      if (!it || !finding) return { refused: `review ${n} has no finding ${k}` }
      if (finding.state === "closed") return { refused: `finding ${k} is closed, and closing is final: what still breaks is a new finding` }
      if (!note.trim()) return { refused: state === "open" ? "say why it is open again" : `a ${state} answer carries its evidence in note: the commit, the check, the line` }

      const next: Finding = { ...finding, state, trail: [...finding.trail, { state, note: note.trim(), by: by(call.actor), t: call.t ?? 0 }] }

      return saved(m, { ...it, findings: it.findings.map((f) => (f.k === k ? next : f)) })
    },
  })

  const close = action({
    name: "close",
    description: ({ n, perspective: p }) => `close a finding of ${p} in review ${n} once it is verified on the tree as it is now, saying in note what was checked; a finding of another perspective is refused`,
    subject: { n: "number", perspective: "string" },
    inputs: { key: { type: "string", kind: "secret" }, k: "number", note: { type: "string", kind: "markdown" } },
    update: (m: Model, { n, perspective: p, key, k, note }, call): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const seat = it?.perspectives.find((x) => x.name === p)
      const finding = it?.findings.find((f) => f.k === k)

      if (!it || !seat) return { refused: `review ${n} has no perspective ${p}` }

      const locked = unseated(seat, key)

      if (locked) return { refused: locked }
      if (!finding) return { refused: `review ${n} has no finding ${k}` }
      if (finding.perspective !== p) return { refused: `finding ${k} is ${finding.perspective}'s, not ${p}'s: only the holder of ${finding.perspective}'s seat closes it` }
      if (finding.state === "closed") return { refused: `finding ${k} is closed already` }
      if (moved(m, it)) return { refused: `the working tree moved since review ${n} was read: read n=${n} again, check the finding on the tree as it is, then close it` }
      if (!note.trim()) return { refused: "say in note what was checked, on which tree" }

      const next: Finding = { ...finding, state: "closed", trail: [...finding.trail, { state: "closed", note: note.trim(), by: by(call.actor), t: call.t ?? 0 }] }

      return saved(m, { ...it, findings: it.findings.map((f) => (f.k === k ? next : f)) })
    },
  })

  const sign = action({
    name: "sign",
    description: ({ n, perspective: p }) => `sign ${p} for review ${n}: you have read this head tree through its framing; note says what was read and what was not. Sign last: an edit after it makes the signature stale`,
    subject: { n: "number", perspective: "string" },
    inputs: { key: { type: "string", kind: "secret" }, note: { type: "string", kind: "markdown" } },
    update: (m: Model, { n, perspective: p, key, note }, call): Result => {
      const it = m.reviews.find((r) => r.n === n)
      const why = unready(m, it, n)
      const seat = it?.perspectives.find((x) => x.name === p)

      if (why || !it) return { refused: why ?? `no review is ${n}` }
      if (!seat) return { refused: `review ${n} has no perspective ${p}` }

      const locked = unseated(seat, key)

      if (locked) return { refused: locked }
      if (moved(m, it)) return { refused: `the working tree is no longer the head review ${n} last read: read n=${n} again, then sign the tree as it is` }
      if (!note.trim()) return { refused: "a signature says in note what was read, and what was not" }

      const signature = { head: it.head, note: note.trim(), by: by(call.actor), t: call.t ?? 0 }

      return saved(m, { ...it, perspectives: it.perspectives.map((x) => (x.name === p ? { ...x, signature } : x)) })
    },
  })

  const row = (m: Model, r: Review) => {
    const s = standing(r, nowOf(m, r))
    const being = m.reading.includes(r.n) || !r.head
    // A seat freed is never quiet: wherever a score shows, so does how often a perspective under it was reseated.
    const reseated = r.perspectives.reduce((sum, p) => sum + reseats(p), 0)

    return {
      at: `/${r.n}`,
      n: r.n,
      base: r.base,
      head: short(r.head),
      score: being ? null : s.score,
      standing: being ? "reading" : s.complete ? "complete" : "incomplete",
      signed: s.said,
      open: r.findings.filter((f) => f.state !== "closed").length,
      ...(reseated && { reseated }),
      ...(own(r) ? {} : { worktree: r.dir }),
      t: latest(r),
    }
  }

  const findingRow = (n: number, f: Finding) => ({ at: `/${n}/findings/${f.k}`, k: f.k, perspective: f.perspective, severity: f.severity, where: f.file ? `${f.file}:${f.line}` : "(the change)", text: f.text, state: f.state })

  const pages = view<Model, Command>([review, read, account, perspective, drop, claim, find, mark, close, sign, reseat], {
    "/": (m) => ({
      title: "Review",
      how:
        "A review judges the change from a base to the working tree, read through perspectives (security, cleanliness, testing, lean, or others given), each by its own reviewer. " +
        "Hand each reviewer the one path /review/N/perspectives/NAME: that page is its whole brief. Findings and signatures land there; the score is computed from them, and nobody writes it.",
      repository: m.looked ? (m.now === undefined ? `${io.dir}: not a git repository` : io.dir) : "looking",
      kept: io.kept ?? "in this process alone: no project state directory was given, so nothing outlives it",
      reviews: [...m.starting, ...m.reviews].sort((a, b) => b.n - a.n).map((r) => row(m, r)),
      review: review.bind({}),
    }),
    "/:n": (m, { n }) => {
      const it = reviewAt(m, Number(n))

      if (!it) return undefined

      const subject = { n: it.n }
      const now = nowOf(m, it)
      const s = standing(it, now)

      return {
        ...row(m, it),
        said: it.said,
        base_tree: it.baseTree,
        head_tree: it.head,
        moved: moved(m, it),
        score: s.score,
        complete: s.complete,
        ...(s.stale.length && { stale: s.stale }),
        ...(s.unsigned.length && { unsigned: s.unsigned }),
        perspectives: it.perspectives.map((p) => {
          const sc = scored(it, p, now)

          return {
            at: `/${it.n}/perspectives/${p.name}`,
            name: p.name,
            score: sc.score,
            signed: sc.signed,
            stale: sc.stale,
            seat: p.seat ? "claimed" : "free",
            ...(reseats(p) && { reseated: reseats(p) }),
            ...sc.counts,
            sum: sc.sum,
          }
        }),
        arithmetic: { weights: WEIGHTS, rule: RULE },
        findings: detail(it.findings.map((f) => findingRow(it.n, f))),
        files: detail(it.files.map((f) => ({ path: f.path, status: f.status, plus: f.plus, minus: f.minus, lines: f.lines }))),
        account_text: it.account ? detail(it.account.text) : null,
        read: read.bind(subject),
        account: account.bind(subject),
        perspective: perspective.bind(subject),
        drop_perspective: drop.bind(subject),
        mark: mark.bind(subject),
      }
    },
    "/:n/perspectives/:name": (m, { n, name }) => {
      const it = m.reviews.find((r) => r.n === Number(n))
      const p = it?.perspectives.find((x) => x.name === name)

      if (!it || !p) return undefined

      const subject = { n: it.n, perspective: p.name }
      const sc = scored(it, p, nowOf(m, it))
      const diff = it.head ? `git diff ${it.baseTree} ${it.head}` : ""

      return {
        title: `Review ${it.n}: ${p.name}`,
        you:
          `You are review ${it.n}'s ${p.name} reviewer, and this page is your whole brief. ` +
          "First claim the seat: make up a key (`openssl rand -hex 16`), claim with it, keep it to yourself, and pass it as key= on every find, close and sign; without it they are refused, from anyone. " +
          "Read the change through the framing below and nothing of the other perspectives. " +
          `Read it natively: \`${diff || "(being read)"}\`, or \`git diff ${it.baseTree}\` against the working tree while moved is false. ` +
          "Record each finding with find as you find it, not in a batch at the end: file a path from files and line its line in the head tree (file empty and line 0 for the change as a whole). " +
          "A blocker or should names in breaks the input, state or contract that fails. Close only a finding of yours that you verified on the tree as it is now. " +
          "Sign last, once the whole change is read through this framing; an edit after it makes the signature stale, and you read again.",
        framing: p.framing,
        seat: p.seat ? "claimed" : "free: claim it before anything else",
        ...(reseats(p) && { reseated: reseats(p) }),
        ...((p.seats ?? []).length && { seats: p.seats }),
        base: it.base,
        base_tree: it.baseTree,
        said: it.said,
        head_tree: it.head,
        diff,
        moved: moved(m, it),
        account: it.account?.text ?? null,
        files: it.files.map((f) => ({ path: f.path, status: f.status, plus: f.plus, minus: f.minus, lines: f.lines, ...(f.from && { from: f.from }) })),
        findings: it.findings
          .filter((f) => f.perspective === p.name)
          .map((f) => ({ ...findingRow(it.n, f), breaks: f.breaks, ...(f.trail.length && { answered: f.trail.at(-1) }) })),
        signed: p.signature ? { head: short(p.signature.head), note: p.signature.note, stale: sc.stale } : null,
        score: sc.score,
        sum: sc.sum,
        weights: WEIGHTS,
        claim: claim.bind(subject),
        find: find.bind(subject),
        close: close.bind(subject),
        sign: sign.bind(subject),
        reseat: reseat.bind(subject),
      }
    },
    "/:n/findings/:k": (m, { n, k }) => {
      const it = m.reviews.find((r) => r.n === Number(n))
      const f = it?.findings.find((x) => x.k === Number(k))

      if (!it || !f) return undefined

      return {
        ...findingRow(it.n, f),
        n: it.n,
        file: f.file,
        line: f.line,
        breaks: f.breaks,
        tree: short(f.tree),
        current: f.tree === it.head,
        weight: f.state === "closed" ? 0 : WEIGHTS[f.severity],
        quote: f.quote ?? null,
        trail: f.trail,
        // Under `at`, so the address reaches the reader with the surface's own prefix, as every other path it hands out does.
        perspective_page: { at: `/${it.n}/perspectives/${f.perspective}` },
        // Closing is final: a closed finding offers no answer.
        ...(f.state !== "closed" && { mark: mark.bind({ n: it.n }) }),
      }
    },
  })

  /** A review read: its base resolved, the working tree as its head, the files that differ, written for the first time where it is new. */
  const landed = (m: Model, e: Extract<Event, { kind: "read" }>): Result => {
    const started = m.starting.find((r) => r.n === e.n)
    const it = started ?? m.reviews.find((r) => r.n === e.n)
    const rest = { ...m, starting: m.starting.filter((r) => r.n !== e.n), reading: m.reading.filter((x) => x !== e.n) }

    if (!it) return { model: rest }

    return saved(rest, { ...it, baseTree: e.baseTree, said: e.said, head: e.head, files: e.files, read: e.t })
  }

  return surface<Model, Event, Command>({
    description: "A change judged through several perspectives, each recording findings straight onto the surface, scored by fixed arithmetic nobody writes. Use when a change is reviewed.",
    init: () => ({ reviews: [], starting: [], reading: [], now: undefined, looked: false }),
    // What was being read or started when the process stopped is not being read now: the records and the tree are read afresh.
    restore: (saved) => ({ ...(saved as Model), starting: [], reading: [], looked: false, now: undefined }),
    start: () => [{ kind: "hear" }, { kind: "look" }],
    session: (command) => command.kind === "hear" || command.kind === "look",
    update: (m, message): Result => {
      if (message.kind === "call") return pages.update(m, message)
      if (message.kind === "loaded") {
        // Of two copies of a review, the newer stands: one written here and not yet heard back is never undone by an older read.
        const ours = new Map(m.reviews.map((r) => [r.n, r]))
        const merged = new Map(ours)

        for (const r of message.reviews) if ((ours.get(r.n)?.v ?? -1) <= r.v) merged.set(r.n, r)

        const reviews = [...merged.values()].sort((a, b) => a.n - b.n)

        return JSON.stringify(reviews) === JSON.stringify(m.reviews) ? { model: m, quiet: true } : { model: { ...m, reviews } }
      }
      if (message.kind === "tree") {
        const next = { ...m, now: message.tree, looked: true }
        // Only what a reader can see is told: a tree moving under no review, or under one already moved, is bookkeeping.
        const seen = (x: Model) => JSON.stringify([x.looked, x.now === undefined, x.reviews.map((r) => [moved(x, r), r.perspectives.map((p) => scored(r, p, nowOf(x, r)).stale)])])

        return seen(next) === seen(m) ? { model: next, quiet: true } : { model: next }
      }
      if (message.kind === "read") return landed(m, message)
      if (message.kind === "unread") {
        const started = m.starting.some((r) => r.n === message.n)

        return {
          model: { ...m, starting: m.starting.filter((r) => r.n !== message.n), reading: m.reading.filter((x) => x !== message.n) },
          notices: [started ? `review ${message.n} was not started: ${message.why}` : `review ${message.n} was not read again: ${message.why}`],
        }
      }
      if (message.kind === "quoted") {
        const it = m.reviews.find((r) => r.n === message.n)

        if (!it || !it.findings.some((f) => f.k === message.k)) return { model: m, quiet: true }

        return saved(m, { ...it, findings: it.findings.map((f) => (f.k === message.k ? { ...f, quote: message.quote } : f)) })
      }

      return { model: m, notices: [message.text] }
    },
    view: pages.view,
    absent: (m, path) => {
      const [n, kind, key] = path.split("/").filter(Boolean)
      const it = m.reviews.find((r) => String(r.n) === n)

      if (n && !it) return `no review is ${n}: there ${m.reviews.length === 1 ? "is" : "are"} ${m.reviews.map((r) => r.n).join(", ") || "none"}`
      if (it && kind === "perspectives") return `review ${n} has no perspective ${key}: it has ${it.perspectives.map((p) => p.name).join(", ") || "none"}`
      if (it && kind === "findings") return `review ${n} has no finding ${key}`

      return undefined
    },
    run: async (command, send, signal) => {
      if (command.kind === "hear") {
        const load = () => send({ kind: "loaded", reviews: io.load() })

        load()
        await io.hear(load, signal)
      } else if (command.kind === "look") {
        await io.look((tree) => send({ kind: "tree", tree }), signal)
      } else if (command.kind === "read") {
        const based = command.based ?? (await io.based(command.base))

        if (!based) return void send({ kind: "unread", n: command.n, why: `git knows no base ${JSON.stringify(command.base)}: name a branch, tag, commit or tree` })

        const head = await io.tree()

        if (!head) return void send({ kind: "unread", n: command.n, why: "the working tree could not be read as a git tree" })

        const files = await io.touched(based.tree, head)

        send({ kind: "read", n: command.n, baseTree: based.tree, said: based.said, head, files, t: Date.now() })
        // The tree just read is the tree now: whoever looks next sees it at once, not a poll later.
        send({ kind: "tree", tree: head })
      } else if (command.kind === "save") {
        io.save(command.review)
      } else {
        const quote = await io.quote(command.tree, command.file, command.line)

        if (quote) send({ kind: "quoted", n: command.n, k: command.k, quote })
      }
    },
    failed: (command, error) => (command.kind === "read" ? { kind: "unread", n: command.n, why: error } : { kind: "failed", text: `${command.kind} failed: ${error}` }),
  })
}

export default createReview(port(process.env.BABAVOSS_PROJECT_DIR ?? process.cwd(), process.env.BABAVOSS_PROJECT_STATE_DIR))
