// Skill authoring contract. Literal declarations infer both handler and client types.
type Scalar = "string" | "boolean" | "number"
type Value<T> = T extends "string" ? string : T extends "boolean" ? boolean : T extends "number" ? number : never
type Shape =
  | Scalar
  | { one: readonly string[] }
  | { nullable: Shape }
  | { record: Shape }
  | { array: Shape }
  | { fields: Record<string, Shape> }
type Result<T> = Shape extends T
  ? unknown
  : T extends { one: readonly (infer W)[] }
    ? W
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

/**
 * What a caller must know first, as one complete sentence for each kind that applies. A command then begins with
 * `voss --costs`, and an action of a baba shows it and asks. It holds for every input, so other work is another tool.
 */
export interface Consequence {
  /** It cannot be undone. */
  destroys?: string
  /** Other people or Production notice it. */
  reaches?: string
  /** Somebody is paid. */
  costs?: string
}
export interface Contract {
  description: string
  consequence?: Consequence
  input: Inputs
  output: Shape
  source: Source
  cli?: boolean
  babas?: string[]
  checkout?: boolean
}

type Declared<I, O, S> = Omit<Contract, "input" | "output" | "source"> & { input: I; output: O; source: S }
/** One operation. The handler turns its source into the result. A command that already prints the result needs none. */
export function tool<
  const I extends Inputs,
  const O extends Shape,
  const S extends Extract<Source, { kind: "command" }>,
>(spec: Declared<I, O, S>): { spec: Declared<I, O, S>; run: (input: Args<I>, printed: Result<O>) => Result<O> }
export function tool<const I extends Inputs, const O extends Shape, const S extends Source>(
  spec: Declared<I, O, S>,
  run: (input: Args<I>, snapshot: Snapshot<S>) => Result<O>
): { spec: Declared<I, O, S>; run: (input: Args<I>, snapshot: Snapshot<S>) => Result<O> }
export function tool(spec: Contract, run: (input: never, snapshot: never) => unknown = (_, printed) => printed) {
  return { spec, run }
}

export interface Package {
  babas?: Record<
    string,
    {
      title: string
      detail?: string
      checkout?: boolean
      /** Files and folders of the project. When one changes, the open baba reads again. */
      watch?: readonly string[]
      /**
       * Where the pages, pictures, sounds and videos come from that the baba may show beside its own, such as
       * `http://127.0.0.1:*` for a preview on this computer. It needs a grant of its own.
       */
      origins?: readonly string[]
      /** Folders of the project with pictures, sounds and videos. The baba shows them at `files/` and their path. */
      files?: readonly string[]
      observe?: string
      observeWhen?: { field: string; equals?: string; tool: string }[]
    }
  >
  tools: Record<string, { spec: Contract; run: (input: never, snapshot: never) => unknown }>
}

type Call<T> = T extends { spec: { input: infer I extends Inputs; output: infer O } }
  ? {} extends Args<I>
    ? (input?: Args<I>) => Promise<Result<O>>
    : (input: Args<I>) => Promise<Result<O>>
  : never
/** What its tool declares, for the `consequence` of an action. */
type Known = { readonly consequence?: Consequence }
type Named<T extends Package> = keyof T["tools"] & string
/** The tools of a package as its babas call them: `tools.films.list()`. */
export type Client<T extends Package> = {
  readonly [G in Named<T> extends infer K ? (K extends `${infer Group}.${string}` ? Group : never) : never]: {
    readonly [K in Named<T> as K extends `${G}.${infer Method}` ? Method : never]: Call<T["tools"][K]> & Known
  }
}
