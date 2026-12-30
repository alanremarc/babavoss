// Changes of the address that are not on the screen yet, so that what counts from the open object can wait for them.
let last: Promise<unknown> | undefined

/** Remembers a change until `drawn` says that it is on the screen. */
export function move(change: Promise<unknown>, drawn: () => Promise<void>) {
  const own: Promise<unknown> = change.finally(drawn).finally(() => {
    if (last === own) last = undefined
  })
  last = own
}
export const moving = () => last
/** Waits for the changes of now, and for those that come meanwhile. */
export async function still() {
  while (last) await last.catch(() => {})
}
