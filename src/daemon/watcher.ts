// Debounced skill source watcher that triggers host-owned live reload on code edits

import { watch as fsWatch } from "node:fs"
import type { FSWatcher } from "node:fs"
import { dirname } from "node:path"
import type { DiscoveredSkill } from "../contracts/index.ts"

function shouldIgnoreChange(filename: string | null): boolean {
  if (!filename) {
    return false
  }
  const normalized = filename.replace(/\\/g, "/")

  if (
    normalized === "dist" ||
    normalized.startsWith("dist/") ||
    normalized.includes("/dist/") ||
    normalized.startsWith("node_modules/") ||
    normalized.includes("/node_modules/") ||
    normalized.startsWith(".git/") ||
    normalized.endsWith("~") ||
    normalized.includes(".tmp.")
  ) {
    return true
  }

  return false
}

export class SkillWatcher {
  private readonly watchers = new Map<string, FSWatcher[]>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly onChange: (skillName: string) => void
  private readonly debounceMs: number
  private closed = false

  constructor(onChange: (skillName: string) => void, debounceMs = 120) {
    this.onChange = onChange
    this.debounceMs = debounceMs
  }

  watchSkill(skill: DiscoveredSkill): void {
    if (this.closed || this.watchers.has(skill.name)) {
      return
    }

    const dirs = new Set<string>([skill.dir])

    if (skill.uiPath) {
      dirs.add(dirname(skill.uiPath))
    }

    const handles: FSWatcher[] = []
    const schedule = (filename: string | Buffer | null) => {
      if (this.closed) {
        return
      }
      const name = typeof filename === "string" ? filename : filename?.toString("utf8") ?? null

      if (shouldIgnoreChange(name)) {
        return
      }
      const existing = this.timers.get(skill.name)

      if (existing) {
        clearTimeout(existing)
      }
      const timer = setTimeout(() => {
        this.timers.delete(skill.name)
        if (!this.closed) {
          this.onChange(skill.name)
        }
      }, this.debounceMs)
      this.timers.set(skill.name, timer)
    }

    try {
      const rootWatcher = fsWatch(skill.dir, { recursive: true }, (_event, filename) => {
        schedule(filename)
      })
      rootWatcher.on("error", () => {})
      handles.push(rootWatcher)
    } catch {
      for (const dir of dirs) {
        try {
          const w = fsWatch(dir, (_event, filename) => {
            schedule(filename)
          })
          w.on("error", () => {})
          handles.push(w)
        } catch {
          // Ignore unwatcheable directories
        }
      }
    }

    this.watchers.set(skill.name, handles)
  }

  unwatchSkill(skillName: string): void {
    const timer = this.timers.get(skillName)

    if (timer) {
      clearTimeout(timer)
      this.timers.delete(skillName)
    }

    const list = this.watchers.get(skillName)

    if (list) {
      for (const w of list) {
        try {
          w.close()
        } catch {
          // Ignore
        }
      }
      this.watchers.delete(skillName)
    }
  }

  close(): void {
    this.closed = true
    for (const timer of this.timers.values()) {
      clearTimeout(timer)
    }
    this.timers.clear()

    for (const list of this.watchers.values()) {
      for (const w of list) {
        try {
          w.close()
        } catch {
          // Ignore
        }
      }
    }
    this.watchers.clear()
  }
}
