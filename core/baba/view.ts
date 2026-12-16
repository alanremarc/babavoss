// A view is structured facts with offered handles embedded where they belong. Presentation belongs to clients.
import { isPerson } from "../session.ts"

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json | undefined }
export type Args = Record<string, Json>
/** An input's base type, as a call's JSON carries it. */
export type Type = "string" | "number" | "boolean"
/**
 * An input as a handle declares it: its base type, alone or with what it means, which is said in place of the type. `kind`
 * is a word for what it is: `line`, `markdown` and `path` are text of one line, of several and a place, which a form knows,
 * and any other is the baba's own, as `id`; `choices` are the values it may take; `range`, the whole numbers from the first to the last;
 * `optional: true` allows the caller to omit the argument (when given, it is still validated).
 */
export type Input = Type | { type: Type; kind?: string; choices?: (string | number)[]; range?: [number, number]; optional?: true }
export type Schema = Record<string, Input>
export type View = { [key: string]: Json | undefined }

/**
 * `kind: "handle"` is reserved in views. Fixed args and open inputs are data, never more offered handles. A handle is offered
 * to whoever reads the view: the agent and the person are offered the same, but for one marked `agentOnly`, which the page
 * has no control for by intent and the person is not offered. That is a courtesy between two faces of one state, not a fence.
 */
export type Handle = { kind: "handle"; name: string; args: Args; open: Schema; description: string; agentOnly?: true }

export const handle = (name: string, description: string, args: Args = {}, open: Schema = {}): Handle => ({ kind: "handle", name, args, open, description })

/**
 * `kind: "detail"` is reserved in views too: a fact or a row that is detail. It is told where it stands, at its own path
 * and to the person as an ordinary value, but kept out of the present at / and its changes there, which count it instead.
 */
export type Detail<V extends Json = Json> = { kind: "detail"; value: V }

/** A fact or a row marked as detail: the agent reads it at its tab's path, and the present at / says only how much there is. */
export const detail = <V extends Json>(value: V): Detail<V> => ({ kind: "detail", value })

/**
 * A view's facts as its page reads them, typed from the view itself: detail as its value, handles left out, as a page reaches
 * a handle by its name through `useHandle`. A page never declares a view's shape again.
 */
export type Facts<V> =
  V extends Detail<infer D>
    ? Facts<D>
    : V extends readonly (infer I)[]
      ? Facts<I>[]
      : V extends object
        ? { [K in keyof V as NonNullable<V[K]> extends Handle ? never : K]: Facts<V[K]> }
        : V
/** The view at each route pattern as its page reads it: `Pages<typeof routes>["/runs/:n"]`. */
export type Pages<R> = { [P in keyof R]: R[P] extends (...args: never[]) => infer V ? Facts<NonNullable<V>> : never }
export const isDetail = (value: Json | undefined): value is Detail =>
  !!value && typeof value === "object" && !Array.isArray(value) && value.kind === "detail" && Object.hasOwn(value, "value")

/** A view with its detail as ordinary values, as every reader but the present at / sees it. */
export function revealed<V extends Json | undefined>(value: V): V {
  if (isDetail(value)) return revealed(value.value) as V
  if (Array.isArray(value)) return value.map((v) => revealed(v)) as V
  if (!value || typeof value !== "object" || value.kind === "handle") return value

  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revealed(v)])) as V
}

/**
 * The view as `actor` is offered it: the agent reads it whole; the person, as the page, without the handles marked
 * `agentOnly`, so neither the page nor a call as the person finds them.
 */
export function offeredTo<V extends Json | undefined>(value: V, actor: string): V {
  if (!isPerson(actor) || !value || typeof value !== "object") return value

  const unmarked = (v: Json | undefined): Json | undefined => {
    if (!v || typeof v !== "object") return v
    if (Array.isArray(v)) return v.filter((x) => !isAgentOnly(x)).map(unmarked) as Json
    if (v.kind === "handle") return v

    return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (isAgentOnly(x) ? [] : [[k, unmarked(x)]])))
  }

  return unmarked(value) as V
}

const isAgentOnly = (v: Json | undefined) => !!v && typeof v === "object" && !Array.isArray(v) && v.kind === "handle" && v.agentOnly === true

/** Every offered handle, in traversal order; a handle is a terminal value. */
export function handles(value: Json | undefined): Handle[] {
  if (!value || typeof value !== "object") return []
  if (Array.isArray(value)) return value.flatMap(handles)
  if (value.kind === "handle") return [value as Handle]

  return Object.values(value).flatMap(handles)
}

/** An input's base type. */
export const typeOf = (input: Input): Type => (typeof input === "string" ? input : input.type)

/** Whether an input may be omitted by the caller. */
export const isOptional = (input: Input): boolean => typeof input !== "string" && input.optional === true

/** The kinds of text the framework knows, said alone: their base type goes without saying. */
const TEXT = ["line", "markdown", "path"]

/**
 * An input as the agent reads it after `name=`: its choices, a|b; its range, 1..5; a kind of text the framework knows, alone;
 * any other kind with its base type, as id(string), so a word that could be a list or a number is never taken for one; else
 * its base type. An optional input carries a trailing `?`.
 */
export function meant(input: Input): string {
  if (typeof input === "string") return input

  const suffix = input.optional ? "?" : ""

  if (input.choices?.length) return `${input.choices.join("|")}${suffix}`
  if (input.range) return `${input.range[0]}..${input.range[1]}${suffix}`
  if (input.kind === undefined) return `${input.type}${suffix}`

  return `${input.type === "string" && TEXT.includes(input.kind) ? input.kind : `${input.kind}(${input.type})`}${suffix}`
}

/** Why a value of the input's base type is not one it may take, in words that say what it may; undefined where it may. */
export function outside(input: Input, value: Json | undefined): string | undefined {
  if (typeof input === "string") return undefined
  if (input.choices?.length && !input.choices.some((c) => c === value)) return `one of ${input.choices.join(", ")}`
  if (input.range && !(typeof value === "number" && Number.isInteger(value) && value >= input.range[0] && value <= input.range[1]))
    return `a whole number from ${input.range[0]} to ${input.range[1]}`

  return undefined
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Admission of a call against the view at its path: the offered handle, or why the call is refused. A view that says
 * `broken`, why it offers what it would not otherwise, has it said in the refusal. */
export function admit(view: View, path: string, name: string, args: Args): Handle | string {
  if (!args || typeof args !== "object" || Array.isArray(args)) return "args must be a JSON object"

  const offered = handles(view)
  const h = offered.find((x) => x.name === name && Object.entries(x.args).every(([k, v]) => same(args[k], v)))

  if (!h) {
    const list = offered.map((x) => x.name + (Object.keys(x.args).length ? " " + JSON.stringify(x.args) : "")).join(", ") || "nothing"

    return `${name} ${JSON.stringify(args)} is not offered at ${path}; offered: ${list}${typeof view.broken === "string" ? `; ${view.broken}` : ""}`
  }
  // The base type, then the values it may take where they are declared; a refusal says what is allowed.
  for (const [k, input] of Object.entries(h.open)) {
    if (isOptional(input) && (!(k in args) || args[k] === undefined)) continue

    const typed = typeof args[k] === typeOf(input)
    const allowed = outside(input, typed ? args[k] : undefined)

    if (allowed !== undefined) return `${name}: ${k} must be ${allowed}${k in args ? `, not ${JSON.stringify(args[k])}` : ""}`
    if (!typed) return `${name}: ${k} must be a ${typeOf(input)}`
  }
  for (const k of Object.keys(args)) if (!Object.hasOwn(h.args, k) && !Object.hasOwn(h.open, k)) return `${name} takes no ${k}`

  return h
}

/** A JSON value as text: a string as is, anything else serialized. */
export const text = (value: Json | undefined): string => (typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value))
