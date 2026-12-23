// Level 3 · Rethink: Salience GFM diagnostics with clickable grounded source anchors

import { Content } from "babavoss/ui"
import type { SkillDetailView } from "../../../sdk/contracts/index.ts"
import { paths } from "../../core/zoom.ts"
import { Column, Head, Label, Rows, ZoomRow } from "./parts.tsx"

export function RethinkLevel({ skill }: { readonly skill: SkillDetailView }) {
  const warnings = skill.diagnostics.filter((d) => d.severity === "warn")
  const notes = skill.diagnostics.filter((d) => d.severity === "note")

  return (
    <Content.Prose>
      <Column>
        {warnings.length > 0 && (
          <section className="flex flex-col">
            <Head title="Warnings" count={warnings.length} tone="text-warning" />
            <Rows>
              {warnings.map((d, idx) =>
                d.file ? (
                  <ZoomRow
                    key={`${d.code}-${idx}`}
                    to={paths.source(skill.slug, d.file, d.line)}
                    leading={<Label tone="text-warning">{d.code}</Label>}
                    title={d.summary}
                    subtitle={d.detail}
                    meta={d.line ? `${d.file}:${d.line}` : d.file}
                  />
                ) : (
                  <div key={`${d.code}-${idx}`} className="flex items-baseline gap-2.5 px-2 py-1.5">
                    <Label tone="text-warning">{d.code}</Label>
                    <div className="min-w-0 flex-1">
                      <div className="text-body text-foreground">{d.summary}</div>
                      <div className="text-meta text-muted-foreground">{d.detail}</div>
                    </div>
                  </div>
                ),
              )}
            </Rows>
          </section>
        )}

        {notes.length > 0 && (
          <section className="flex flex-col">
            <Head title="Notes" count={notes.length} />
            <Rows>
              {notes.map((d, idx) =>
                d.file ? (
                  <ZoomRow
                    key={`${d.code}-${idx}`}
                    to={paths.source(skill.slug, d.file, d.line)}
                    leading={<Label>{d.code}</Label>}
                    title={d.summary}
                    subtitle={d.detail}
                    meta={d.line ? `${d.file}:${d.line}` : d.file}
                  />
                ) : (
                  <div key={`${d.code}-${idx}`} className="flex items-baseline gap-2.5 px-2 py-1.5">
                    <Label>{d.code}</Label>
                    <div className="min-w-0 flex-1">
                      <div className="text-body text-foreground">{d.summary}</div>
                      <div className="text-meta text-muted-foreground">{d.detail}</div>
                    </div>
                  </div>
                ),
              )}
            </Rows>
          </section>
        )}

        {skill.diagnostics.length === 0 && (
          <p className="text-body text-muted-foreground">No Salience GFM diagnostics flagged for this skill.</p>
        )}
      </Column>
    </Content.Prose>
  )
}
