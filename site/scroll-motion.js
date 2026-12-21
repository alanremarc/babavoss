// Motion v12 5-slide scroll-linked story choreography (expanded Studio OS from frame 0, animation-driven chat feed) for babavoss.org.
import { animate, inView, scroll } from "https://cdn.jsdelivr.net/npm/motion@12.43.0/+esm"

const EASE_OUT = [0.22, 1, 0.36, 1]
const SPRING_FEED = { type: "spring", stiffness: 210, damping: 28, mass: 0.95 }
const SPRING_SNAPPY = { type: "spring", stiffness: 280, damping: 28, mass: 0.9 }

const SLIDES = [
  { id: 0, targetP: 0.0, caption: "Scroll for live demo ↓", nextLabel: "Demo ↓" },
  { id: 1, targetP: 0.25, caption: "Live Review task", nextLabel: "Next ↓" },
  { id: 2, targetP: 0.48, caption: "Shared state & handles", nextLabel: "Next ↓" },
  { id: 3, targetP: 0.72, caption: "Multi-skill taskbar", nextLabel: "Next ↓" },
  { id: 4, targetP: 0.96, caption: "Audit & Skill OS", nextLabel: "How it works ↓" },
]

function clamp(v, min = 0, max = 1) {
  return Math.min(max, Math.max(min, v))
}

function slideForProgress(p) {
  if (p < 0.12) return 0
  if (p < 0.36) return 1
  if (p < 0.6) return 2
  if (p < 0.84) return 3

  return 4
}

export function initLandingMotion({ player } = {}) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const narrowMq = window.matchMedia("(max-width: 840px)")

  const heroTrackEl = document.getElementById("hero-track")
  const heroWinEl = document.getElementById("hero-window")
  const chatStreamEl = document.getElementById("chat-stream")
  const chatFeedEl = document.getElementById("chat-feed")
  const showcaseEl = document.getElementById("studio-showcase")
  const progressBarEl = document.getElementById("hero-progress")
  const statusEl = document.getElementById("harness-status")
  const jumpBtn = document.getElementById("harness-jump")

  const slideDots = Array.from(document.querySelectorAll("[data-goto-slide]"))
  const blocks = new Map()
  document.querySelectorAll("[data-slide-block]").forEach((el) => {
    blocks.set(Number(el.dataset.slideBlock), el)
  })

  let currentSlide = reduceMotion ? 4 : -1
  let lastProgress = reduceMotion ? 1 : 0
  let cancelHeroScroll = null
  let feedAnim = null

  // 1. Initial Hero entrance choreography (Slide 0 intro messages)
  const introMessages = Array.from(document.querySelectorAll("[data-hero-intro]"))
  if (!reduceMotion && introMessages.length) {
    introMessages.forEach((el, i) => {
      el.style.opacity = "0"
      el.style.transform = "translateY(14px)"
      const anim = animate(el, { opacity: 1, y: 0 }, { duration: 0.55, delay: i * 0.09, ease: EASE_OUT })
      anim.then?.(() => {
        el.style.transform = ""
      })
    })
  }

  // Subtle pulse on the Studio task/modal layer whenever a scroll slide updates the right-hand scene
  function pulseStudioStage() {
    if (reduceMotion || !showcaseEl) return
    const layer = showcaseEl.querySelector("[data-sc-task]:not([hidden]), [data-sc-modal]:not([hidden])")
    if (layer) {
      const anim = animate(layer, { opacity: [0.68, 1], y: [6, 0] }, { duration: 0.28, ease: EASE_OUT })
      anim.then?.(() => {
        layer.style.transform = ""
        layer.style.opacity = ""
      })
    }
  }

  // Compute exact translateY on .chat-feed so the active slide sits framed with zero inner scrollbars
  function computeFeedY(slide) {
    if (!chatStreamEl || !chatFeedEl) return 0
    const viewH = chatStreamEl.clientHeight
    const activeBlock = blocks.get(slide)
    if (!activeBlock || viewH <= 0) return 0

    if (slide === 0) {
      return Math.max(0, Math.round((viewH - activeBlock.offsetHeight) / 2 - activeBlock.offsetTop))
    }
    const activeBottom = activeBlock.offsetTop + activeBlock.offsetHeight
    const bottomPad = Math.max(28, Math.round((viewH - activeBlock.offsetHeight) * 0.34))
    return Math.min(0, Math.round(viewH - bottomPad - activeBottom))
  }

  function positionFeed(slide, instant = false) {
    if (!chatFeedEl || !chatStreamEl) return
    if (narrowMq.matches || reduceMotion) {
      chatStreamEl.classList.remove("has-history")
      chatFeedEl.style.transform = ""
      return
    }
    chatStreamEl.classList.toggle("has-history", slide > 0)
    const targetY = computeFeedY(slide)
    if (feedAnim) {
      feedAnim.stop?.()
      feedAnim = null
    }
    if (instant) {
      chatFeedEl.style.transform = `translate3d(0, ${targetY}px, 0)`
      return
    }
    feedAnim = animate(chatFeedEl, { y: targetY }, SPRING_FEED)
    feedAnim.then?.(() => {
      feedAnim = null
    })
  }

  // Animate each slide block's opacity/scale/offset (past = dimmed above, active = crisp, future = hidden below)
  function syncBlocks(slide, instant = false) {
    blocks.forEach((el, idx) => {
      const isActive = idx === slide
      const isPast = idx < slide
      const isFuture = idx > slide

      el.classList.toggle("is-active", !narrowMq.matches && isActive)
      el.classList.toggle("is-past", !narrowMq.matches && isPast)
      el.classList.toggle("is-future", !narrowMq.matches && !reduceMotion && isFuture)

      if (narrowMq.matches || reduceMotion) {
        el.style.opacity = "1"
        el.style.transform = ""
        return
      }

      const targetOpacity = isActive ? 1 : isPast ? 0.34 : 0
      const targetY = isFuture ? 22 : 0
      const targetScale = isPast ? 0.985 : 1

      if (instant) {
        el.style.opacity = String(targetOpacity)
        el.style.transform = isActive ? "" : `translate3d(0, ${targetY}px, 0) scale(${targetScale})`
        return
      }

      const anim = animate(
        el,
        { opacity: targetOpacity, y: targetY, scale: targetScale },
        isActive ? { ...SPRING_SNAPPY, delay: 0.04 } : { duration: 0.3, ease: EASE_OUT },
      )
      if (isActive) {
        anim.then?.(() => {
          el.style.transform = ""
        })
      }

      if (isActive && idx > 0) {
        const calls = Array.from(el.querySelectorAll(".chat-call, .chat-tool-chip"))
        calls.forEach((chip, i) => {
          const cAnim = animate(chip, { opacity: [0, 1], y: [6, 0] }, { duration: 0.26, delay: 0.1 + i * 0.04, ease: EASE_OUT })
          cAnim.then?.(() => {
            chip.style.transform = ""
          })
        })
      }
    })
  }

  // Drive the live Baba Studio OS on the right when crossing a slide boundary
  function applySlideScene(slide, prevSlide) {
    if (!player || narrowMq.matches) return
    if (slide === 0) {
      player.showDesktop()
    } else if (slide === 1) {
      player.openReview({ resolved: false })
      if (prevSlide >= 0) pulseStudioStage()
    } else if (slide === 2) {
      player.openReview({ resolved: true })
      pulseStudioStage()
    } else if (slide === 3) {
      player.openBudget()
      pulseStudioStage()
    } else if (slide === 4) {
      player.openAudit("acme-api")
      pulseStudioStage()
    }
  }

  function applySlide(slide, instant = false) {
    const prevSlide = currentSlide
    if (slide === prevSlide && !instant) return
    currentSlide = slide
    if (heroWinEl) heroWinEl.dataset.slide = String(slide)

    syncBlocks(slide, instant)
    positionFeed(slide, instant)
    if (!instant) {
      applySlideScene(slide, prevSlide)
    }

    const meta = SLIDES[slide] || SLIDES[0]
    if (statusEl) {
      statusEl.textContent = narrowMq.matches ? "Live preview inside chat" : meta.caption
    }
    if (jumpBtn) {
      jumpBtn.textContent = narrowMq.matches ? "How it works ↓" : meta.nextLabel
    }
    slideDots.forEach((dot) => {
      const idx = Number(dot.dataset.gotoSlide)
      dot.classList.toggle("is-active", idx === slide)
      dot.classList.toggle("is-done", idx < slide)
      dot.setAttribute("aria-selected", idx === slide ? "true" : "false")
    })
  }

  // 2. Scroll progress bar + 5-slide story progression via Motion scroll() (zero width reflow!)
  function renderHeroFrame(progress) {
    lastProgress = progress

    if (narrowMq.matches || reduceMotion) {
      if (progressBarEl) progressBarEl.style.transform = "scaleX(0)"
      applySlide(4, true)
      if (narrowMq.matches) player?.openReview({ resolved: false })
      return
    }

    if (progressBarEl) {
      progressBarEl.style.transform = `scaleX(${clamp(progress)})`
    }

    const nextSlide = slideForProgress(progress)
    if (nextSlide !== currentSlide) {
      applySlide(nextSlide, false)
    }
  }

  function bindHeroScroll() {
    if (cancelHeroScroll) {
      cancelHeroScroll()
      cancelHeroScroll = null
    }
    if (!heroTrackEl || reduceMotion || narrowMq.matches) {
      renderHeroFrame(1)
      return
    }
    cancelHeroScroll = scroll(
      (progress) => {
        renderHeroFrame(progress)
      },
      {
        target: heroTrackEl,
        offset: ["start start", "end end"],
      },
    )
    renderHeroFrame(lastProgress)
    requestAnimationFrame(() => positionFeed(Math.max(0, currentSlide), true))
  }

  bindHeroScroll()
  narrowMq.addEventListener("change", bindHeroScroll)
  window.addEventListener(
    "resize",
    () => {
      positionFeed(Math.max(0, currentSlide), true)
    },
    { passive: true },
  )

  // Smooth Motion-eased scroll helper
  function smoothScrollTo(targetY, duration = 0.72) {
    if (reduceMotion) {
      window.scrollTo(0, targetY)
      return
    }
    animate(window.scrollY, targetY, {
      duration,
      ease: EASE_OUT,
      onUpdate: (latest) => window.scrollTo(0, latest),
    })
  }

  function scrollToSlide(slideIdx) {
    if (!heroTrackEl || narrowMq.matches) return
    const meta = SLIDES[slideIdx] || SLIDES[0]
    const travel = Math.max(0, heroTrackEl.offsetHeight - window.innerHeight)
    smoothScrollTo(heroTrackEl.offsetTop + Math.round(travel * meta.targetP), 0.72)
  }

  slideDots.forEach((dot) => {
    dot.addEventListener("click", () => {
      scrollToSlide(Number(dot.dataset.gotoSlide))
    })
  })

  jumpBtn?.addEventListener("click", () => {
    if (!narrowMq.matches && currentSlide < SLIDES.length - 1) {
      scrollToSlide(currentSlide + 1)
    } else {
      const target = document.getElementById("how-it-works")
      if (target) smoothScrollTo(target.getBoundingClientRect().top + window.scrollY, 0.75)
    }
  })

  // Direct scene chips & tool-call rows inside chat turns
  document.querySelectorAll("[data-scene-review-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      player?.openReview({ resolved: false })
      pulseStudioStage()
    })
  })
  document.querySelectorAll("[data-scene-review-resolved]").forEach((btn) => {
    btn.addEventListener("click", () => {
      player?.openReview({ resolved: true })
      pulseStudioStage()
    })
  })
  document.querySelectorAll("[data-scene-budget]").forEach((btn) => {
    btn.addEventListener("click", () => {
      player?.openBudget()
      pulseStudioStage()
    })
  })
  document.querySelectorAll("[data-scene-audit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      player?.openAudit("acme-api")
      pulseStudioStage()
    })
  })
  document.querySelectorAll("[data-toggle-menu]").forEach((btn) => {
    btn.addEventListener("click", () => {
      player?.toggleStartMenu()
    })
  })

  if (reduceMotion) return

  // 3. Below-the-fold section reveals via Motion inView()
  document.querySelectorAll("[data-reveal-section]").forEach((section) => {
    const copy = section.querySelector("[data-reveal-copy]")
    const stage = section.querySelector("[data-reveal-stage]")
    const targets = [copy, stage].filter(Boolean)
    targets.forEach((el) => {
      el.style.opacity = "0"
      el.style.transform = "translateY(22px)"
    })

    inView(
      section,
      () => {
        if (copy) {
          const a = animate(copy, { opacity: 1, y: 0 }, { duration: 0.62, ease: EASE_OUT })
          a.then?.(() => {
            copy.style.transform = ""
          })
        }
        if (stage) {
          const a = animate(
            stage,
            { opacity: 1, y: 0, scale: [0.985, 1] },
            { duration: 0.68, delay: 0.1, ease: EASE_OUT },
          )
          a.then?.(() => {
            stage.style.transform = ""
          })
        }
      },
      { amount: 0.16 },
    )
  })

  // 4. Audit Pulse curve draw + status cell ripple on viewport enter
  const auditSection = document.querySelector("[data-audit-pulse]")
  if (auditSection) {
    const strokePath = auditSection.querySelector(".pulse-stroke-path")
    const areaPath = auditSection.querySelector(".pulse-area-path")
    const dotEl = auditSection.querySelector(".pulse-dot")
    const cells = Array.from(auditSection.querySelectorAll(".pulse-cell"))

    if (strokePath) {
      const len = strokePath.getTotalLength()
      strokePath.style.strokeDasharray = `${len}`
      strokePath.style.strokeDashoffset = `${len}`
    }
    if (areaPath) areaPath.style.opacity = "0"
    if (dotEl) {
      dotEl.style.opacity = "0"
      dotEl.style.transform = "scale(0)"
    }
    cells.forEach((cell) => {
      cell.style.opacity = "0"
      cell.style.transform = "scaleY(0.2)"
    })

    inView(
      auditSection,
      () => {
        if (strokePath) {
          animate(strokePath, { strokeDashoffset: 0 }, { duration: 1.05, delay: 0.18, ease: EASE_OUT })
        }
        if (areaPath) {
          animate(areaPath, { opacity: 1 }, { duration: 0.7, delay: 0.45, ease: EASE_OUT })
        }
        if (dotEl) {
          animate(dotEl, { opacity: 1, scale: 1 }, { ...SPRING_SNAPPY, delay: 0.92 })
        }
        cells.forEach((cell, idx) => {
          animate(
            cell,
            { opacity: 1, scaleY: 1 },
            { duration: 0.28, delay: 0.24 + idx * 0.032, ease: EASE_OUT },
          )
        })
      },
      { amount: 0.25 },
    )
  }

  // 5. Subtle hardware-accelerated scroll parallax on the pixel horizon footer
  const footerEl = document.querySelector(".pixel-footer")
  const footerImg = document.querySelector(".footer-art img")
  if (footerEl && footerImg) {
    scroll(
      animate(footerImg, { y: [-22, 18], scale: [1.07, 1.01] }, { ease: "linear" }),
      {
        target: footerEl,
        offset: ["start end", "end end"],
      },
    )
  }
}
