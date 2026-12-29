// Skill authoring contract. Literal declarations infer both handler and client types.
type Scalar = "string" | "boolean" | "number"
type Value<T> = T extends "string" ? string : T extends "boolean" ? boolean : T extends "number" ? number : never
type Shape = { nullable: Shape } | Scalar | { record: Shape } | { array: Shape } | { fields: Record<string, Shape> }
type Result<T> = Shape extends T
  ? unknown
  : T extends { nullable: infer U }
    ? Result<U> | null
    : T extends { record: infer R }
      ? Record<string, Result<R>>
      : T extends { array: infer E }
        ? Result<E>[]
        : T extends { fields: infer F }
          ? { [K in keyof F]: Result<F[K]> }
          : Value<T>
type Inputs = Record<string, Scalar | `${Scalar}?`>
type Args<T extends Inputs> = {
  [K in keyof T as T[K] extends Scalar ? K : never]: Value<T[K]>
} & {
  [K in keyof T as T[K] extends Scalar ? never : K]?: T[K] extends `${infer S}?` ? Value<S> : never
}

export type Invocation = {
  ID: string
  Interface: string
  Caller: string
  Scope: string
  Operation: string
  Version: string
  Outcome: string
  Started: string
  DurationMS: number
}
/** One failed call or stop. Signs name the declared patterns that its output or its command matched. */
export type ThreadEvent = {
  thread: string
  harness: string
  day: string
  at: string
  tool: string
  code: number
  signs: string[]
}
export type ThreadHistory = {
  days: { day: string; calls: number; seconds: number; compactions: number }[]
  threads: Record<string, string>
  failures: ThreadEvent[]
  stops: ThreadEvent[]
  changes: { hash: string; day: string; title: string }[]
}
export type Note = {
  id: string
  scope: string
  thread: string
  title: string
  text: string
  at: string
  closed: boolean
}
type Source =
  | { kind: "github"; repo: string; endpoint: string }
  | { kind: "audit" | "retention" | "sealed" | "append" | "revision" }
  | { kind: "notes" | "note" | "close" }
  | { kind: "threads"; output: Record<string, string>; command: Record<string, string> }
  | { kind: "tracked"; roots: string[]; suffix: string }
  | { kind: "command"; run: string[]; write?: boolean }
  | { kind: "directory" }
  | { kind: "none" }
export type DirectoryItem = { id: string; path: string; title: string; folder: string }
type Snapshot<S> = S extends { kind: "github" | "command" }
  ? unknown
  : S extends { kind: "audit" }
    ? { limit: number; items: Invocation[] }
    : S extends { kind: "threads" }
      ? ThreadHistory
      : S extends { kind: "notes" }
        ? Note[]
        : S extends { kind: "sealed" }
          ? { revision: number; data: { version: number; salt: string; nonce: string; body: string } | null }
          : S extends { kind: "revision" }
            ? number
            : S extends { kind: "tracked" }
              ? Record<string, string>
              : S extends { kind: "directory" }
                ? DirectoryItem[]
                : null

export interface Contract {
  description: string
  input: Inputs
  output: Shape
  source: Source
  cli?: boolean
  babas?: string[]
  checkout?: boolean
}

export function tool<const I extends Inputs, const O extends Shape, const S extends Source>(
  spec: Omit<Contract, "input" | "output" | "source"> & { input: I; output: O; source: S },
  run: (input: Args<I>, snapshot: Snapshot<S>) => Result<O>
) {
  return { spec, run }
}

export interface Package {
  babas?: Record<
    string,
    {
      title: string
      detail?: string
      checkout?: boolean
      observe?: string
      observeWhen?: { field: string; equals?: string; tool: string }[]
    }
  >
  tools: Record<string, { spec: Contract; run: (input: never, snapshot: never) => unknown }>
}
