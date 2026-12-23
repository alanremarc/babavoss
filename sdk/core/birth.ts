// Helpers for a blueprint's birth rule: numbers that follow from the seed, and the frame of an avatar

/** Numbers in [0, 1) that follow from the seed alone, so the same baba is always born the same. The voss's own rule draws them the same way. */
export function drawsFrom(seed: string): () => number {
  let state = 2166136261
  for (const byte of new TextEncoder().encode(seed)) {
    state = Math.imul(state ^ byte, 16777619)
  }

  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** An avatar of 100 by 100 units around SVG elements. Studio rounds its outer side, so the ground should fill the square. */
export function squareSvg(content: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${content}</svg>`
}
