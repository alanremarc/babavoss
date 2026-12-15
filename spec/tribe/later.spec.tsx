// A part of the page loaded apart: once fetched ahead it draws in the same render, and before that it waits, never blank.
import { expect, it } from "bun:test"
import { Suspense } from "react"
import { renderToString } from "react-dom/server"
import { later } from "../../framework/tribe/ui/shell/later.ts"

const part = (text: string) => later(async () => ({ default: () => <p>{text}</p> }))

const page = (it: ReturnType<typeof part>) => {
  const Part = () => {
    const { default: Drawn } = it.use()

    return <Drawn />
  }

  return renderToString(
    <Suspense fallback={<i>waiting</i>}>
      <Part />
    </Suspense>
  )
}

it("draws a part fetched ahead in the same render, with no wait", async () => {
  const settings = part("settings")

  settings.load()
  await Promise.resolve()
  await Promise.resolve()

  expect(page(settings)).toContain("<p>settings</p>")
})

it("waits for a part not fetched ahead, and fetches it once", async () => {
  let fetched = 0
  const members = later(async () => {
    fetched++

    return { default: () => <p>members</p> }
  })

  expect(page(members)).toContain("<i>waiting</i>")
  await Promise.resolve()
  await Promise.resolve()
  expect(page(members)).toContain("<p>members</p>")
  members.load()
  expect(fetched).toBe(1)
})
