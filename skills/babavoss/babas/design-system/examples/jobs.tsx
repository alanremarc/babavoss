// Jobs in use
import { useState } from "react"
import { Jobs } from "voss"
import type { JobItem } from "voss"

const start: JobItem[] = [
  { id: "1", title: "Render Harbor", state: "running", step: "Scene 12 of 30", share: 0.4 },
  { id: "2", title: "Transcribe Night drive", state: "failed", result: "The sound has no speech" },
]

export default function Work() {
  const [jobs, setJobs] = useState(start)
  const set = (id: string, more: Partial<JobItem>) =>
    setJobs((all) => all.map((job) => (job.id === id ? { ...job, ...more } : job)))
  return (
    <Jobs
      items={jobs}
      onStop={async (id) => set(id, { state: "cancelled" })}
      onAgain={async (id) => set(id, { state: "running", step: undefined, share: undefined })}
      confirm={(id) => (id === "2" ? { title: "Transcribe it again?", detail: "It costs $0.40." } : undefined)}
      onForget={async (id) => setJobs((all) => all.filter((job) => job.id !== id))}
    />
  )
}
