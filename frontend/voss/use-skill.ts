// The promptware of the skill in view, read once per skill and again when asked

import { useEffect, useRef, useState } from "react"
import type { SkillDetailView } from "../../sdk/contracts/index.ts"
import type { VossApi } from "./connection.ts"
import { readSkill } from "./requests.ts"

export function useSkill(api: VossApi, homeSlug: string, name: string | undefined) {
  const [read, setRead] = useState<Readonly<Record<string, SkillDetailView>>>({})
  const readRef = useRef(read)
  readRef.current = read

  const refresh = async (skill: string) => {
    try {
      const detail = await readSkill(api, homeSlug, skill)
      if (detail) {
        setRead((cur) => ({ ...cur, [skill]: detail }))
      }
    } catch {
      // Ignore missing skill
    }
  }

  useEffect(() => {
    if (name && !readRef.current[name]) {
      void refresh(name)
    }
  }, [name, homeSlug])

  return { skill: name ? read[name] : undefined, refresh }
}
