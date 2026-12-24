// The promptware of the tool in view, read once per tool of a folder and again when asked

import { useEffect, useRef, useState } from "react"
import type { SkillDetailView } from "../../sdk/contracts/index.ts"
import type { VossApi } from "./connection.ts"
import { readTool } from "./requests.ts"

export function useTool(api: VossApi, folder: string | null, name: string | undefined) {
  const [read, setRead] = useState<Readonly<Record<string, SkillDetailView>>>({})
  const readRef = useRef(read)
  readRef.current = read
  const keyOf = (tool: string): string => `${folder ?? ""}\n${tool}`

  const refresh = async (tool: string) => {
    try {
      const detail = await readTool(api, folder, tool)
      if (detail) {
        setRead((cur) => ({ ...cur, [keyOf(tool)]: detail }))
      }
    } catch {
      // Ignore missing tool
    }
  }

  useEffect(() => {
    if (name && !readRef.current[keyOf(name)]) {
      void refresh(name)
    }
  }, [name, folder])

  return { tool: name ? read[keyOf(name)] : undefined, refresh }
}
