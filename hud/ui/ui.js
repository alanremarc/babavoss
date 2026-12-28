// Optional DOM controls for object lists inside isolated babas.
import {
  Archive,
  ArrowUpRight,
  ArrowLeft,
  BookOpen,
  Braces,
  Check,
  ChevronRight,
  CircleCheck,
  CircleDot,
  CircleHelp,
  CircleX,
  Clock3,
  CodeXml,
  ExternalLink,
  FileText,
  Files,
  FlaskConical,
  GitBranch,
  GitCommitHorizontal,
  Hash,
  History,
  Layers,
  Lightbulb,
  ListFilter,
  LockKeyhole,
  MessageSquare,
  Notebook,
  Pin,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Sprout,
  Tag,
  Users,
  Workflow,
  X,
} from "lucide"
import { icon, mark } from "./player-marks.js"

const shapes = {
  Archive,
  ArrowUpRight,
  ArrowLeft,
  BookOpen,
  Braces,
  Check,
  ChevronRight,
  CircleCheck,
  CircleDot,
  CircleHelp,
  CircleX,
  Clock3,
  CodeXml,
  ExternalLink,
  FileText,
  Files,
  FlaskConical,
  GitBranch,
  GitCommitHorizontal,
  Hash,
  History,
  Layers,
  Lightbulb,
  ListFilter,
  LockKeyhole,
  MessageSquare,
  Notebook,
  Pin,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Sprout,
  Tag,
  Users,
  Workflow,
  X,
}
const $ = (id) => document.getElementById(id)
function glyph(name) {
  return icon(shapes[name] || shapes.FileText)
}
function el(tag, cls = "", value = "") {
  const part = document.createElement(tag)
  part.className = cls
  part.textContent = value
  return part
}
function action(label, fn, shape, cls = "ghost") {
  const b = el("button", cls, label)
  b.type = "button"
  if (shape) b.prepend(glyph(shape))
  b.onclick = fn
  return b
}
function state(value) {
  const s = el("span", "state", String(value || "unknown").replaceAll("_", " "))
  s.dataset.state = value
  return s
}
function setup() {
  for (const item of document.querySelectorAll("[data-icon]")) item.prepend(glyph(item.dataset.icon))
  for (const input of document.querySelectorAll(".find input")) {
    input.onkeydown = (e) => {
      if (e.isComposing) return
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const rows = document.querySelectorAll(".objects .object")
        const dest = e.key === "ArrowDown" ? rows[0] : rows[rows.length - 1]
        if (dest) {
          e.preventDefault()
          dest.focus()
        }
      }
    }
  }
}
function remember(root) {
  const active = root.contains(document.activeElement) ? document.activeElement.dataset.key : null
  const scroll = root.scrollTop
  root.replaceChildren()
  return () => {
    root.scrollTop = scroll
    const buttons = [...root.querySelectorAll("button[data-key]")]
    const focused = buttons.find((b) => b.dataset.key === active)
    if (focused) focused.focus({ preventScroll: true })
    const selected = focused || buttons.find((b) => b.getAttribute("aria-pressed") === "true")
    if (!selected) return
    const delta = selected.getBoundingClientRect().top - root.getBoundingClientRect().top
    if (delta < 0) root.scrollTop += delta
    else if (delta + selected.offsetHeight > root.clientHeight)
      root.scrollTop += delta + selected.offsetHeight - root.clientHeight
  }
}
function navigation(rail, select, groups, active, choose) {
  const finish = remember(rail)
  select.replaceChildren()
  for (const [heading, options] of groups) {
    if (!options.length) continue
    rail.append(el("h2", "caption", heading))
    const group = el("optgroup")
    group.label = heading
    for (const [key, name, shape, count, latest] of options) {
      const b = action("", () => choose(key), shape, "row category")
      b.dataset.key = key
      b.title = name
      b.setAttribute("aria-pressed", String(key === active))
      b.append(el("span", "truncate", name))
      if (latest) {
        const indicator = state(latest)
        indicator.title = "Latest · " + latest
        indicator.setAttribute("aria-label", indicator.title)
        b.append(indicator)
      }
      if (count !== undefined) b.append(el("small", "count", String(count)))
      rail.append(b)
      group.append(new Option(count === undefined ? name : name + " (" + count + ")", key))
    }
    select.append(group)
  }
  select.value = active
  select.onchange = () => choose(select.value)
  finish()
}

function list(root, items, active, choose, empty = "No matches") {
  const finish = remember(root)
  for (const { id, title, meta, icon: shape, badge, label } of items) {
    const b = action("", () => choose(id), "", "row object")
    b.dataset.key = String(id)
    b.title = label || [title, meta].filter(Boolean).join(" · ")
    if (label) b.setAttribute("aria-label", label)
    b.setAttribute("aria-pressed", String(active === id))
    const copy = el("span", "object-copy")
    copy.append(el("strong", "truncate", title), el("small", "truncate", meta))
    if (shape) b.append(typeof shape === "string" ? glyph(shape) : shape)
    b.append(copy)
    if (badge) b.append(badge)
    root.append(b)
  }
  if (!items.length) root.append(el("p", "empty", empty))
  root.onkeydown = (e) => {
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key))
      return
    const target = e.target
    const next =
      e.key === "Home"
        ? root.firstElementChild
        : e.key === "End"
          ? root.lastElementChild
          : e.key === "ArrowUp"
            ? target.previousElementSibling
            : target.nextElementSibling
    e.preventDefault()
    next?.focus()
  }
  finish()
}
const shortDate = (value) => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" })
window.vossUI = Object.freeze({ $, el, action, glyph, mark, state, setup, list, navigation, shortDate })
