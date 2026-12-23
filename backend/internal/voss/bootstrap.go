// The script the voss puts into a baba's page: it makes the tab a screen of the baba, which runs in the voss.
package voss

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// BootstrapConfig is what the page script knows: whose page it is, how to reach the baba, and the settings to start with.
type BootstrapConfig struct {
	// Page is "screen" or "settings".
	Page          string                                  `json:"page"`
	RPCURL        string                                  `json:"rpcUrl"`
	Skill         string                                  `json:"skill"`
	BabaID        string                                  `json:"babaId"`
	Settings      *contracts.StudioSettings               `json:"settings,omitempty"`
	SkillSettings *contracts.LayeredSkillSettingsSnapshot `json:"skillSettings,omitempty"`
}

// RenderBootstrapScript renders the page script with its config. The page asks for views, sends actions, and is told
// when the view changes. It runs none of the program.
func RenderBootstrapScript(config BootstrapConfig) string {
	raw, err := json.Marshal(config)
	if err != nil {
		raw = []byte("{}")
	}
	serialized := string(raw)

	return `(() => {
  const cfg = ` + serialized + `;
  const g = typeof window !== "undefined" ? window : globalThis;
  g.__BABA_PAGE = cfg.page;
  g.__BABA_RPC_URL = cfg.rpcUrl;
  g.__BABA_SKILL = cfg.skill;
  g.__BABA_ID = cfg.babaId;

  let currentSettings = cfg.settings || null;
  let currentSkillSettings = cfg.skillSettings || null;

  function applyAppearance(s) {
    if (!s || typeof document === "undefined" || !document.documentElement) return;
    currentSettings = s;
    const root = document.documentElement;
    const prefersDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
    const mode = s.mode === "dark" || (s.mode !== "light" && prefersDark) ? "dark" : "light";
    root.classList.toggle("dark", mode === "dark");
    root.classList.toggle("light", mode !== "dark");
    root.style.colorScheme = mode;
    if (s.theme === "absolutely") {
      root.dataset.theme = "absolutely";
    } else {
      root.dataset.theme = s.theme || "neutral";
    }
    root.style.setProperty("--theme-hue", String(Number(s.hue) || 0));
    root.style.setProperty("--theme-tint", String(Number(s.tint) || 0));
    root.style.setProperty("--theme-vivid", String(Number(s.vivid) || 0));
    root.dataset.mode = mode;
    root.dataset.side = s.side === "right" ? "right" : "left";
    root.dataset.motion = s.motion === "reduced" ? "reduced" : "full";
    const scale = typeof s.scale === "number" && Number.isFinite(s.scale) ? s.scale : 1;
    root.dataset.scale = String(scale);
    root.style.setProperty("--scale", String(scale));
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("baba:appearance", { detail: s }));
    }
  }

  if (currentSettings) {
    applyAppearance(currentSettings);
    if (typeof matchMedia === "function") {
      try {
        matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
          if (currentSettings && currentSettings.mode === "system") applyAppearance(currentSettings);
        });
      } catch {}
    }
  }

  let ws = null;
  let seq = 0;
  let currentGen = 0;
  let opened = false;
  let failed = false;
  let openPromiseResolve = null;
  const openPromise = new Promise((resolve) => { openPromiseResolve = resolve; });
  const pendingRequests = new Map();
  const pendingSkillSettings = new Map();
  const viewListeners = new Set();
  const skillSettingsListeners = new Set();

  function notifySkillSettings(snap) {
    if (!snap) return;
    currentSkillSettings = snap;
    for (const fn of skillSettingsListeners) {
      try { fn(snap); } catch {}
    }
  }

  function nextId(prefix) {
    seq += 1;
    return prefix + "-" + seq;
  }

  function send(msg) {
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg));
    }
  }

  function notifyView(gen, view) {
    currentGen = gen;
    for (const fn of viewListeners) {
      try { fn({ gen, view }); } catch {}
    }
  }

  function makeError(errShape) {
    const err = new Error(errShape && errShape.message ? errShape.message : "The baba did not answer");
    err.shape = errShape || { code: "E_INTERNAL", message: err.message };
    return err;
  }

  // ask sends one request and waits for its answer. With no connection there is no answer to wait for.
  async function ask(pending, prefix, frame) {
    await openPromise;
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== 1) {
        reject(makeError({ code: "E_PROGRAM_FAILED", message: "The connection to the baba ended" }));
        return;
      }
      const id = nextId(prefix);
      pending.set(id, { resolve, reject });
      send({ ...frame, id });
    });
  }

  g.__babaScreen = {
    get gen() { return currentGen; },
    subscribe(fn) {
      viewListeners.add(fn);
      return () => viewListeners.delete(fn);
    },
    view: (route = "/") => ask(pendingRequests, "view", { type: "view", route }),
    act: (action, payload, route = "/") => ask(pendingRequests, "act", { type: "act", action, payload, route })
  };

  g.__babaSkillSettings = {
    getSnapshot() { return currentSkillSettings; },
    subscribe(fn) {
      skillSettingsListeners.add(fn);
      return () => skillSettingsListeners.delete(fn);
    },
    refresh: () => ask(pendingSkillSettings, "settings", { type: "skill_settings_get" }),
    patch: (layer, values) => ask(pendingSkillSettings, "settings", { type: "skill_settings_patch", layer, values }),
    reset: (layer, keys) => ask(pendingSkillSettings, "settings", { type: "skill_settings_patch", layer, reset: true, keys })
  };

  // note covers the page with one line and one way on.
  function note(text, label, onClick) {
    if (typeof document === "undefined") return;
    const show = () => {
      const old = document.getElementById("__baba-note");
      if (old) old.remove();
      const box = document.createElement("div");
      box.id = "__baba-note";
      box.setAttribute("role", "alert");
      box.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;justify-items:center;gap:16px;padding:32px;background:Canvas;color:CanvasText;font:14px/1.6 system-ui,sans-serif;text-align:center";
      const line = document.createElement("p");
      line.style.cssText = "margin:0;max-width:56ch";
      line.textContent = text;
      box.append(line);
      if (label) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.style.cssText = "font:inherit;padding:6px 14px;border-radius:8px;border:1px solid color-mix(in oklab,CanvasText 25%,transparent);background:transparent;color:inherit;cursor:pointer";
        button.addEventListener("click", onClick);
        box.append(button);
      }
      document.body.append(box);
    };
    if (document.body) show();
    else document.addEventListener("DOMContentLoaded", show, { once: true });
  }

  const reload = () => {
    if (typeof location !== "undefined" && typeof location.reload === "function") location.reload();
  };

  function endPending(message) {
    const err = () => makeError({ code: "E_PROGRAM_FAILED", message });
    for (const pending of pendingRequests.values()) pending.reject(err());
    for (const pending of pendingSkillSettings.values()) pending.reject(err());
    pendingRequests.clear();
    pendingSkillSettings.clear();
  }

  // The voss went away. The page loads again as soon as one answers, and wakes its baba by that.
  async function comeBack() {
    for (;;) {
      await new Promise((r) => setTimeout(r, 400));
      try {
        const res = await fetch("/__baba/ping", { cache: "no-store" });
        if (res.ok) break;
      } catch {}
    }
    reload();
  }

  ws = new WebSocket(cfg.rpcUrl);
  ws.addEventListener("open", () => {
    opened = true;
    openPromiseResolve();
  });

  ws.addEventListener("close", (ev) => {
    openPromiseResolve();
    endPending("The connection to the baba ended");
    if (cfg.page === "settings" || failed || typeof document === "undefined") return;
    if (ev.reason === "baba asleep") {
      note("This baba is asleep.", "Wake", reload);
    } else if (!opened) {
      note("This page cannot reach its baba.", "Try again", reload);
    } else {
      comeBack();
    }
  });

  ws.addEventListener("message", (ev) => {
    let msg;
    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
    } catch {
      return;
    }

    if (msg.type === "screen") {
      if (typeof msg.gen === "number") currentGen = msg.gen;
      return;
    }

    if (msg.type === "error") {
      const pending = pendingRequests.get(msg.id);
      if (pending) {
        pendingRequests.delete(msg.id);
        pending.reject(makeError(msg.error));
      } else if (!msg.id) { // the baba cannot run, so the page has nothing to show
        failed = true;
        note((msg.error && msg.error.message) || "This baba cannot run.", "Try again", reload);
      }
      return;
    }

    if (msg.type === "reload") {
      reload();
      return;
    }

    if (msg.type === "appearance_push") {
      applyAppearance(msg.settings);
      return;
    }

    if (msg.type === "skill_settings_push") {
      notifySkillSettings(msg.skillSettings);
      return;
    }

    if (msg.type === "skill_settings_result") {
      const pending = pendingSkillSettings.get(msg.id);
      if (pending) {
        pendingSkillSettings.delete(msg.id);
        if (msg.ok) {
          if (msg.skillSettings) notifySkillSettings(msg.skillSettings);
          pending.resolve(msg.skillSettings);
        } else {
          pending.reject(makeError(msg.error));
        }
      } else if (msg.ok && msg.skillSettings) {
        notifySkillSettings(msg.skillSettings);
      }
      return;
    }

    if (msg.type === "act_result") {
      const pending = pendingRequests.get(msg.id);
      if (pending) {
        pendingRequests.delete(msg.id);
        pending.resolve(msg);
      }
      if (msg.view) notifyView(msg.gen, msg.view);
      return;
    }

    if (msg.type === "view_result") {
      const pending = pendingRequests.get(msg.id);
      if (pending) {
        pendingRequests.delete(msg.id);
        pending.resolve(msg);
      }
      // Only the asker gets the answer: announced to listeners, a view whose route differs from the asked one makes them ask again, forever.
      if (typeof msg.gen === "number") currentGen = msg.gen;
      return;
    }

    if (msg.type === "view_push") {
      notifyView(msg.gen, msg.view);
    }
  });
})();`
}

func renderBabaPrePaintHead(s *contracts.StudioSettings) string {
	scheme := "dark light"
	var varsCSS string
	modeOverride := ""
	if s != nil {
		switch s.Mode {
		case contracts.AppearanceDark:
			scheme = "dark"
			bg := "oklch(0.158 calc(clamp(0,var(--theme-tint,0),100)/100*0.0204) var(--theme-hue,0))"
			if s.Theme == contracts.ThemeAbsolutely {
				bg = "oklch(0.258 0.0036 106)"
			}
			modeOverride = fmt.Sprintf(`html,body{background:var(--background,%s);color-scheme:dark}`, bg)
		case contracts.AppearanceLight:
			scheme = "light"
			bg := "oklch(0.982 calc(clamp(0,var(--theme-tint,0),100)/100*0.0108) var(--theme-hue,0))"
			if s.Theme == contracts.ThemeAbsolutely {
				bg = "oklch(0.978 0.003 106)"
			}
			modeOverride = fmt.Sprintf(`html,body{background:var(--background,%s);color-scheme:light}`, bg)
		}
		varsCSS = fmt.Sprintf(`:root{--theme-hue:%g;--theme-tint:%g;--theme-vivid:%g}`, s.Hue, s.Tint, s.Vivid)
	}

	baseCSS := `html,body{margin:0;background:var(--background,oklch(0.982 calc(clamp(0,var(--theme-tint,0),100)/100*0.0108) var(--theme-hue,0)));color-scheme:light}` +
		`html[data-theme="absolutely"],html[data-theme="absolutely"] body{background:var(--background,oklch(0.978 0.003 106))}` +
		`html.dark,html.dark body{background:var(--background,oklch(0.158 calc(clamp(0,var(--theme-tint,0),100)/100*0.0204) var(--theme-hue,0)));color-scheme:dark}` +
		`html.dark[data-theme="absolutely"],html.dark[data-theme="absolutely"] body{background:var(--background,oklch(0.258 0.0036 106))}` +
		`@media(prefers-color-scheme:dark){html:not(.light),html:not(.light) body{background:var(--background,oklch(0.158 calc(clamp(0,var(--theme-tint,0),100)/100*0.0204) var(--theme-hue,0)));color-scheme:dark}html:not(.light)[data-theme="absolutely"],html:not(.light)[data-theme="absolutely"] body{background:var(--background,oklch(0.258 0.0036 106))}}`

	return fmt.Sprintf(`  <meta name="color-scheme" content="%s" />
  <style>%s%s%s</style>`, scheme, varsCSS, baseCSS, modeOverride)
}

// InjectBootstrapIntoHTML injects pre-paint color-scheme CSS after <head> and the page script before </head>.
func InjectBootstrapIntoHTML(html string, config BootstrapConfig) string {
	prePaint := renderBabaPrePaintHead(config.Settings)
	scriptTag := "<script>" + RenderBootstrapScript(config) + "</script>"

	out := html
	if strings.Contains(out, "<head>") {
		out = strings.Replace(out, "<head>", "<head>\n"+prePaint, 1)
	}
	if strings.Contains(out, "</head>") {
		return strings.Replace(out, "</head>", "  "+scriptTag+"\n</head>", 1)
	}
	if strings.Contains(out, "<body>") {
		return strings.Replace(out, "<body>", "<body>\n  "+scriptTag, 1)
	}
	return scriptTag + "\n" + out
}
