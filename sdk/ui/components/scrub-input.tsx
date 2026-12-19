// Pro-tool ScrubInput with Mixed state, drag-to-scrub (preview -> single commit, Esc cancel), keyboard stepping, and math expressions

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { cn } from "../cn.ts"

export interface ScrubInputProps {
  readonly label: string
  readonly value: number | "mixed"
  readonly prefix?: string
  readonly unit?: string
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly fineStep?: number
  readonly coarseStep?: number
  readonly precision?: number
  readonly scrubPxPerStep?: number
  readonly disabled?: boolean
  readonly className?: string
  readonly onPreview?: (value: number) => void
  readonly onCommit: (value: number) => void
  readonly onCancel?: () => void
}

export function clampScrubValue(value: number, min?: number, max?: number, precision?: number): number {
  let next = value
  if (min !== undefined && next < min) {
    next = min
  }
  if (max !== undefined && next > max) {
    next = max
  }
  if (precision !== undefined) {
    const factor = Math.pow(10, precision)
    next = Math.round(next * factor) / factor
  }
  if (Object.is(next, -0)) {
    return 0
  }

  return next
}

/**
 * Evaluates a typed numeric entry or relative expression against `base`:
 * - Direct number: `"120"`, `"-4.5"`
 * - Relative operator: `"+10"`, `"-5"`, `"*2"`, `"/2"`
 * - Simple binary expression: `"100 + 24"`, `"360 / 3"`
 */
export function evaluateNumericExpression(raw: string, base: number): number | null {
  const text = raw.trim()
  if (!text) {
    return null
  }

  // Relative prefix operators (+10, -5, *2, /2) — distinguish negative literal "-5" vs relative only for * and /, or explicit "+10"
  const relMulDiv = /^([*/])\s*([-+]?\d*\.?\d+)$/.exec(text)
  if (relMulDiv) {
    const op = relMulDiv[1]!
    const rhs = Number(relMulDiv[2]!)
    if (!Number.isFinite(rhs)) {
      return null
    }
    if (op === "/") {
      return rhs === 0 ? null : base / rhs
    }

    return base * rhs
  }

  const relAdd = /^\+\s*(\d*\.?\d+)$/.exec(text)
  if (relAdd) {
    const rhs = Number(relAdd[1]!)

    return Number.isFinite(rhs) ? base + rhs : null
  }

  // Plain numeric literal (including negative numbers like "-12.5")
  if (/^[-+]?\d*\.?\d+$/.test(text)) {
    const n = Number(text)

    return Number.isFinite(n) ? n : null
  }

  // Simple two-operand arithmetic: "120 + 16", "100*1.5", "640 / 2"
  const bin = /^([-+]?\d*\.?\d+)\s*([+\-*/])\s*([-+]?\d*\.?\d+)$/.exec(text)
  if (bin) {
    const a = Number(bin[1]!)
    const op = bin[2]!
    const b = Number(bin[3]!)
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      return null
    }
    switch (op) {
      case "+":
        return a + b
      case "-":
        return a - b
      case "*":
        return a * b
      case "/":
        return b === 0 ? null : a / b
    }
  }

  return null
}

function formatNumber(value: number, precision?: number): string {
  if (precision === undefined) {
    return String(Number(value.toFixed(4)))
  }

  return String(Number(value.toFixed(precision)))
}

export function ScrubInput({
  label,
  value,
  prefix,
  unit,
  min,
  max,
  step = 1,
  fineStep,
  coarseStep,
  precision = 2,
  scrubPxPerStep = 2,
  disabled = false,
  className,
  onPreview,
  onCommit,
  onCancel,
}: ScrubInputProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState("")
  const [scrubbing, setScrubbing] = useState(false)
  const dragRef = useRef<{
    startX: number
    startVal: number
    currentVal: number
    moved: boolean
    cancelled: boolean
  } | null>(null)

  const effectiveFine = fineStep ?? Math.max(0.01, step * 0.1)
  const effectiveCoarse = coarseStep ?? step * 10
  const numericValue = value === "mixed" ? 0 : value
  const displayValue = editing ? text : value === "mixed" ? "" : formatNumber(value, precision)

  // Cancel active scrub on Escape anywhere in the window
  useEffect(() => {
    if (!scrubbing) {
      return
    }
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape" || !dragRef.current) {
        return
      }
      ev.preventDefault()
      dragRef.current.cancelled = true
      const original = dragRef.current.startVal
      dragRef.current = null
      setScrubbing(false)
      onPreview?.(original)
      onCancel?.()
    }
    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [scrubbing, onPreview, onCancel])

  const commitText = (raw: string) => {
    const parsed = evaluateNumericExpression(raw, numericValue)
    setEditing(false)
    if (parsed === null) {
      return
    }
    const clamped = clampScrubValue(parsed, min, max, precision)
    if (value === "mixed" || clamped !== value) {
      onCommit(clamped)
    }
  }

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault()
      commitText(editing ? text : displayValue)
      inputRef.current?.blur()
      return
    }
    if (event.key === "Escape") {
      event.preventDefault()
      setEditing(false)
      onCancel?.()
      inputRef.current?.blur()
      return
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault()
      const delta = event.shiftKey ? effectiveCoarse : event.altKey ? effectiveFine : step
      const dir = event.key === "ArrowUp" ? 1 : -1
      const base = editing ? (evaluateNumericExpression(text, numericValue) ?? numericValue) : numericValue
      const next = clampScrubValue(base + dir * delta, min, max, precision)
      if (editing) {
        setText(formatNumber(next, precision))
      }
      onCommit(next)
    }
  }

  const onHandlePointerDown = (event: PointerEvent<HTMLSpanElement>) => {
    if (disabled || event.button !== 0) {
      return
    }
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      startX: event.clientX,
      startVal: numericValue,
      currentVal: numericValue,
      moved: false,
      cancelled: false,
    }
  }

  const onHandlePointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current
    if (!drag || drag.cancelled) {
      return
    }
    const dx = event.clientX - drag.startX
    if (!drag.moved && Math.abs(dx) < 3) {
      return
    }
    if (!drag.moved) {
      drag.moved = true
      setScrubbing(true)
    }
    const activeStep = event.shiftKey ? effectiveCoarse : event.altKey ? effectiveFine : step
    const steps = Math.trunc(dx / Math.max(1, scrubPxPerStep))
    const next = clampScrubValue(drag.startVal + steps * activeStep, min, max, precision)
    if (next !== drag.currentVal) {
      drag.currentVal = next
      onPreview?.(next)
    }
  }

  const finishHandleDrag = (event: PointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current
    if (!drag) {
      return
    }
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setScrubbing(false)
    if (drag.cancelled) {
      return
    }
    if (!drag.moved) {
      // Short click focuses and selects the numeric text instead of stranding focus
      inputRef.current?.focus()
      inputRef.current?.select()
      return
    }
    if (value === "mixed" || drag.currentVal !== drag.startVal) {
      onCommit(drag.currentVal)
    }
  }

  return (
    <div
      data-slot="scrub-input"
      data-scrubbing={scrubbing ? "true" : undefined}
      data-mixed={value === "mixed" ? "true" : undefined}
      className={cn(
        "flex h-6.5 w-full min-w-0 items-center overflow-hidden rounded-md border border-input bg-card transition-colors hover:border-foreground/35 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30",
        scrubbing && "border-ring ring-2 ring-ring/30",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
    >
      {prefix && (
        <span
          aria-hidden
          title={`Drag to scrub ${label} (Shift = 10×, Alt = 0.1×, Esc = cancel)`}
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={finishHandleDrag}
          onPointerCancel={finishHandleDrag}
          className="inline-flex h-full min-w-5.5 shrink-0 cursor-ew-resize touch-none items-center justify-center px-1 text-badge font-medium text-subtle-foreground transition-colors select-none hover:bg-accent hover:text-foreground"
        >
          {prefix}
        </span>
      )}
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-label={label}
        aria-valuenow={value === "mixed" ? undefined : value}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={value === "mixed" ? "Mixed" : `${formatNumber(value, precision)}${unit ? ` ${unit}` : ""}`}
        disabled={disabled}
        placeholder={value === "mixed" ? "—" : undefined}
        value={displayValue}
        onFocus={(e) => {
          setEditing(true)
          setText(value === "mixed" ? "" : formatNumber(value, precision))
          e.currentTarget.select()
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (editing) {
            commitText(text)
          }
        }}
        onKeyDown={onInputKeyDown}
        className={cn(
          "h-full w-full min-w-0 bg-transparent pr-1.5 text-meta tabular-nums text-foreground outline-none placeholder:text-muted-foreground",
          !prefix && "pl-2",
        )}
      />
      {unit && (
        <span aria-hidden className="shrink-0 pr-1.5 text-badge text-subtle-foreground select-none">
          {unit}
        </span>
      )}
    </div>
  )
}
