// The promptware of the skill in view, read once per skill of a folder and again when asked

import { useEffect, useRef, useState } from "react"
import type { SkillDetailView } from "../../sdk/contracts/index.ts"
import type { VossApi } from "./connection.ts"
import { readSkill } from "./requests.ts"

export function useSkill(api: VossApi, folder: string | null, name: string | undefined) {
  const [read, setRead] = useState<Readonly<Record<string, SkillDetailView>>>({})
  const readRef = useRef(read)
  readRef.current = read
  const keyOf = (skill: string): string => `${folder ?? ""}\n${skill}`

  const refresh = async (skill: string) => {
    try {
      const detail = await readSkill(api, folder, skill)
      if (detail) {
        setRead((cur) => ({ ...cur, [keyOf(skill)]: detail }))
      }
    } catch {
      // Ignore missing skill
    }
  }

  useEffect(() => {
    if (name && !readRef.current[keyOf(name)]) {
      void refresh(name)
    }
  }, [name, folder])

  return { skill: name ? read[keyOf(name)] : undefined, refresh }
}
