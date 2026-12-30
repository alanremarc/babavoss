// A small film for the examples: its shots, its lines, and a drawn picture for each shot.
export interface Shot {
  id: string
  title: string
  hue: number
  sun: number
  missing?: string
}
export const shots: Shot[] = [
  { id: "wide", title: "The harbor, wide", hue: 215, sun: 70 },
  { id: "rope", title: "Hands on the rope", hue: 25, sun: 45 },
  { id: "boat", title: "The boat turns", hue: 195, sun: 30, missing: "Sound is missing" },
  { id: "face", title: "Mira looks up", hue: 340, sun: 60 },
  { id: "gull", title: "A gull", hue: 250, sun: 20 },
  { id: "out", title: "Out to sea", hue: 170, sun: 50 },
]
export const lines = [
  { id: "l1", shot: "wide", at: "0:02", text: "Nobody is up yet." },
  { id: "l2", shot: "rope", at: "0:09", text: "Hold on to the rope." },
  { id: "l3", shot: "boat", at: "0:15", text: "She turns by herself, you only have to wait." },
  { id: "l4", shot: "face", at: "0:24", text: "And if she does not?" },
  { id: "l5", shot: "out", at: "0:36", text: "Then we swim." },
]
export const picture = ({ hue, sun }: Shot) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90" width="1600" height="900"><rect width="160" height="90" fill="hsl(${hue} 55% 70%)"/><circle cx="${sun * 1.6}" cy="38" r="13" fill="hsl(${hue + 30} 80% 88%)"/><path d="M0 60Q40 50 80 60T160 58V90H0Z" fill="hsl(${hue} 45% 45%)"/><path d="M0 72Q50 62 90 74T160 70V90H0Z" fill="hsl(${hue} 50% 30%)"/></svg>`
  )
