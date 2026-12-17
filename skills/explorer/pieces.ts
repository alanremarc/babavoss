// Pure range stamping and self-verifying piece freshness checks (hold | moved | changed | gone)

export type PieceStatus = "hold" | "moved" | "changed" | "gone"

export interface KeptPiece {
  readonly id: number
  readonly path: string
  start: number
  end: number
  readonly why: string
  readonly excerpt: string
  status: PieceStatus
  movedTo?: { readonly start: number; readonly end: number }
}

export function extractLines(text: string, start: number, end: number): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  const s = Math.max(1, start)
  const e = Math.min(lines.length, Math.max(s, end))

  return lines.slice(s - 1, e).join("\n")
}

export function verifyPieceAgainstText(
  piece: Pick<KeptPiece, "start" | "end" | "excerpt">,
  fileText: string | null,
): { readonly status: PieceStatus; readonly movedTo?: { readonly start: number; readonly end: number } } {
  if (fileText === null) {
    return { status: "gone" }
  }
  const normalized = fileText.replace(/\r\n/g, "\n")
  const atRange = extractLines(normalized, piece.start, piece.end)

  if (atRange === piece.excerpt) {
    return { status: "hold" }
  }

  if (piece.excerpt.length > 0) {
    const idx = normalized.indexOf(piece.excerpt)

    if (idx >= 0) {
      const startLine = normalized.slice(0, idx).split("\n").length
      const span = piece.excerpt.split("\n").length
      const endLine = startLine + span - 1

      return { status: "moved", movedTo: { start: startLine, end: endLine } }
    }
  }

  return { status: "changed" }
}
