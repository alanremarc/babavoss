// The harness layer: the interface every adapter has, the adapters (Claude Code, Codex, Antigravity), and a fake for stories.
import { antigravity } from "./antigravity.ts"
import { claude } from "./claude.ts"
import { codex } from "./codex.ts"
import type { Adapter } from "./harness.ts"

export { NONE, type Adapter, type Harness, type HarnessEvent, type Loaded, type Request, type Session, type Start, type Tokens } from "./harness.ts"
export { antigravity, antigravityArgs, antigravityCli, antigravityEvents, streamState, type StreamState } from "./antigravity.ts"
export { claude, claudeArgs, claudeCode, claudeEvents, cleanEnv, redact, sessionEnv, trust, WORD } from "./claude.ts"
export { codex, codexArgs, codexCli, codexEvents, codexInjected, codexTurn } from "./codex.ts"
export { fakeHarness, type FakeHarness } from "./fake.ts"

/** Every headless harness adapter the framework knows. */
export const ADAPTERS: readonly Adapter[] = [claude, codex, antigravity]
