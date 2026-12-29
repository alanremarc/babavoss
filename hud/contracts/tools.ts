// Skill authoring contract. Literal declarations infer both handler and client types.
type Scalar = "string" | "boolean" | "number"
type Value<T> = T extends "string" ? string : T extends "boolean" ? boolean : T extends "number" ? number : never
type Shape = Scalar | { record: Shape } | { array: Shape } | { fields: Record<string, Shape> }
type Result<T> = Shape extends T
  ? unknown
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

type Source = { kind: "tracked"; roots: string[]; suffix: string } | { kind: "directory" } | { kind: "none" }
export type DirectoryItem = { id: string; path: string; title: string; folder: string }
type Snapshot<S> = S extends { kind: "tracked" }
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
  babas?: Record<string, { title: string; detail?: string; checkout?: boolean; retain?: boolean; observe?: string }>
  tools: Record<string, { spec: Contract; run: (input: never, snapshot: never) => unknown }>
}
