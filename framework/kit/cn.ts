// The kit's class-name merger: cn's, told the type scale, so a size such as `text-meta` is a font size and survives a
// colour such as `text-muted-foreground` beside it, which an unconfigured merger takes for the same group and drops. Its
// tables are compiled ahead (cn-tables.ts): a page carries cn's small engine, not its compiler.
import { createCn } from "cn/engine"
import tables from "./cn-tables.ts"

export const cn = createCn(tables)
