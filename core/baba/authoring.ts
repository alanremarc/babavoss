// Authoring vocabulary: objects with identity, actions bound to subjects, a view composed from routes. The result runs through the ordinary loop.
import { route, type Routes } from "./routes.ts"
import type { Call, Update } from "./baba.ts"
import { handle, type Args, type Handle, type Schema, type Type, type View } from "./view.ts"

/** Select public facts and relationships deliberately; references carry only the object's identity. */
export function object<S, Id extends Args>(identity: (subject: S) => Id, project: (subject: S) => View) {
  return { ref: identity, view: (subject: S): View => ({ ...project(subject), ...identity(subject) }) }
}

/** An input as an action declares it, as a handle's `open` has it, its lists read-only so a declaration may be a constant. */
export type Declared =
  | Type
  | { readonly type: Type; readonly kind?: string; readonly choices?: readonly (string | number)[]; readonly range?: readonly [number, number]; readonly optional?: true }

type RequiredKeys<S extends Record<string, Declared>> = { [K in keyof S]: S[K] extends { readonly optional: true } ? never : K }[keyof S]
type OptionalKeys<S extends Record<string, Declared>> = { [K in keyof S]: S[K] extends { readonly optional: true } ? K : never }[keyof S]

/** Caller and subject arguments use the same scalar vocabulary as handles: an input's base type, or its choices where it has them. */
export type Inputs<S extends Record<string, Declared>> = { [K in RequiredKeys<S>]: Value<S[K]> } & { [K in OptionalKeys<S>]?: Value<S[K]> }
type Value<I extends Declared> = I extends { readonly choices: readonly (infer C)[] }
  ? C
  : { string: string; number: number; boolean: boolean }[I extends Type ? I : I extends { readonly type: infer T extends Type } ? T : never]

/** An action as its baba declares it, bound or not: what Edit Mode lists as the baba's handles. */
export type DeclaredAction = { name: string; description?: string; inputs: Schema; agentOnly?: true }
type Action<M, C> = DeclaredAction & { quiet?: boolean; update(model: M, call: Call): Update<M, C> }

/**
 * Define the contract and pure transition once, then bind `subject` wherever the action is offered: the agent and the
 * person are offered it alike, unless it is `agentOnly`. `inputs` accept `"string" | "number" | "boolean"` or `{ type, kind?, choices?, range?, optional?: true }`,
 * all validated before `update` runs (`{ model, notices?, commands? }` or `{ refused }`).
 * A `quiet: true` action is page bookkeeping or browser telemetry: it updates views without bumping `--gen` or emitting agent diffs.
 * An `agentOnly: true` action has no control on the page by intent: the agent is offered it, marked so, and the person is not.
 */
export function action<M, const S extends Schema, const I extends Record<string, Declared>, C = never>(definition: {
  name: string
  description: string | ((subject: Inputs<S>) => string)
  subject: S
  inputs: I
  quiet?: boolean
  agentOnly?: boolean
  update(model: M, args: Inputs<S> & Inputs<I>, call: Call): Update<M, C>
}) {
  for (const key of Object.keys(definition.subject)) {
    if (key in definition.inputs) throw new Error(`${definition.name}: ${key} is both a subject and an input`)
  }
  for (const [key, input] of Object.entries(definition.inputs)) {
    if (typeof input === "string") continue
    if (input.choices?.some((c) => typeof c !== input.type)) throw new Error(`${definition.name}: ${key}'s choices are each a ${input.type}`)
    if (input.range && (input.type !== "number" || !input.range.every(Number.isInteger) || input.range[0] > input.range[1]))
      throw new Error(`${definition.name}: ${key}'s range is two whole numbers, the least first, of a number`)
  }

  return {
    name: definition.name,
    ...(typeof definition.description === "string" && { description: definition.description }),
    inputs: definition.inputs as Schema,
    ...(definition.agentOnly && { agentOnly: true as const }),
    quiet: definition.quiet ?? false,
    bind: (subject: Inputs<S>): Handle => ({
      ...handle(
        definition.name,
        typeof definition.description === "string" ? definition.description : definition.description(subject),
        subject,
        definition.inputs as Schema
      ),
      ...(definition.agentOnly && { agentOnly: true as const }),
    }),
    // The loop has already checked the fixed subject, inputs and current availability.
    update: (model: M, call: Call) => definition.update(model, call.args as Inputs<S> & Inputs<I>, call),
  }
}

/** Compose the view with normal functions and arrays, one projection per route. Dispatch only calls admitted by the loop. */
export function view<M, C>(actions: readonly Action<M, C>[], routes: Routes<M>) {
  const named = new Map(actions.map((a) => [a.name, a]))

  if (named.size !== actions.length) throw new Error("A view's action names must be unique")
  for (const pattern of Object.keys(routes)) {
    if (!pattern.startsWith("/")) throw new Error(`A route is a path: ${pattern}`)
    if (pattern.split("/").some((segment) => segment.startsWith("_"))) throw new Error(`A segment may not start with _, that prefix is the page's: ${pattern}`)
  }

  const viewFn = Object.assign(
    (model: M, path: string): View | undefined => {
      const at = route(routes, path)

      return at && at.project(model, at.params)
    },
    {
      routes: Object.keys(routes),
      actions: actions.map(({ name, description, inputs, agentOnly }): DeclaredAction => ({ name, ...(description && { description }), inputs, ...(agentOnly && { agentOnly }) })),
    }
  )

  return {
    /**
     * The view at a path, the same for every reader. Carries `routes` (the declared route patterns) and `actions` (each
     * declared, with its inputs) for Edit Mode.
     */
    view: viewFn,
    update: (model: M, call: Call): Update<M, C> => {
      const a = named.get(call.handle)

      if (!a) return { refused: `${call.handle} is not a handle of this view` }

      const r = a.update(model, call)

      return a.quiet && !("refused" in r) ? { ...r, quiet: true } : r
    },
  }
}
