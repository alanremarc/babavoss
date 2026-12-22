// The script the host injects into a baba's page: it makes the tab a screen of the baba, which runs in the host.
package daemon

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// BootstrapConfig configures the injected window.__BABA_* values and the page's connection to its baba.
type BootstrapConfig struct {
	View          string                                  `json:"view,omitempty"`
	RPCURL        string                                  `json:"rpcUrl"`
	LaunchToken   string                                  `json:"launchToken"`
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
  g.__BABA_HEADLESS = false;
  g.__BABA_VIEW = cfg.view === "settings" ? "settings" : "ui";
  g.__BABA_RPC_URL = cfg.rpcUrl;
  g.__BABA_LAUNCH_TOKEN = cfg.launchToken;
  g.__BABA_SKILL = cfg.skill;
  g.__BABA_ID = cfg.babaId;

  let currentSettings = cfg.settings || null;
  let currentSkillSettings = cfg.skillSettings || null;
  g.__BABA_SKILL_SETTINGS = currentSkillSettings;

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
    g.__BABA_SETTINGS = s;
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("babastudio:appearance", { detail: s }));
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
  const pendingSyscalls = new Map();
  const pendingPerson = new Map();
  const pendingSkillSettings = new Map();
  const watchHandlers = new Map();
  const viewListeners = new Set();
  const skillSettingsListeners = new Set();

  // Bundles built before babas call the home's layer "project".
  const oldSnapshots = new WeakMap();
  function oldSettings(snap) {
    if (!snap) return snap;
    if (!oldSnapshots.has(snap)) {
      const layer = (all) => ({ ...all, project: all.home });
      const origins = Object.fromEntries(Object.entries(snap.origins || {}).map(([key, from]) => [key, from === "home" ? "project" : from]));
      oldSnapshots.set(snap, { ...snap, layers: layer(snap.layers), files: layer(snap.files), origins });
    }
    return oldSnapshots.get(snap);
  }
  const newLayer = (layer) => layer === "project" ? "home" : layer;

  function notifySkillSettings(snap) {
    if (!snap) return;
    currentSkillSettings = snap;
    g.__BABA_SKILL_SETTINGS = snap;
    g.__SURFACE_SKILL_SETTINGS = oldSettings(snap);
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
    withOldNames(view);
    for (const fn of viewListeners) {
      try { fn({ gen, view }); } catch {}
    }
  }

  function makeHostError(errShape) {
    const err = new Error(errShape && errShape.message ? errShape.message : "host capability error");
    err.shape = errShape || { code: "E_INTERNAL", message: err.message };
    return err;
  }

` + core.CallCauseJS + `
  // ask sends one request and waits for its answer. With no connection there is no answer to wait for.
  async function ask(pending, prefix, frame, extra) {
    await openPromise;
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== 1) {
        reject(makeHostError({ code: "E_RUNTIME_FAILED", message: "The connection to the baba ended" }));
        return;
      }
      const id = nextId(prefix);
      pending.set(id, { resolve, reject, ...extra });
      send({ ...frame, id });
    });
  }

  function syscall(method, params) {
    const cause = callCause || undefined;
    return ask(pendingSyscalls, "sys", { type: "syscall", method, params, cause }, { cause });
  }

  g.__babaHost = {
    fs: {
      read: (params) => syscall("host.fs.read", params),
      write: (params) => syscall("host.fs.write", params),
      watch: async (params, onEvent) => {
        const res = await syscall("host.fs.watch", params);
        const watchId = res && res.watchId ? res.watchId : "";
        if (watchId && onEvent) watchHandlers.set(watchId, onEvent);
        return {
          watchId,
          close: async () => { watchHandlers.delete(watchId); }
        };
      }
    },
    exec: (params) => syscall("host.exec", params),
    net: (params) => syscall("host.net", params),
` + core.BlueprintClientJS + `  };

  g.__babaBridge = {
    get gen() { return currentGen; },
    subscribe(fn) {
      viewListeners.add(fn);
      return () => viewListeners.delete(fn);
    },
    view: (route = "/") => ask(pendingPerson, "pv", { type: "person_view", route }),
    act: (action, payload, route = "/") => ask(pendingPerson, "pa", { type: "person_act", action, payload, route }),
    // Bundles built when a tab could run the program ask who runs it. Now the host always does.
    role: "leader",
    onRoleChange() { return () => {}; },
    stealLease() {}
  };

  g.__babaSkillSettings = {
    getSnapshot() { return currentSkillSettings; },
    subscribe(fn) {
      skillSettingsListeners.add(fn);
      return () => skillSettingsListeners.delete(fn);
    },
    refresh: () => ask(pendingSkillSettings, "ss", { type: "skill_settings_get" }),
    patch: (layer, values) => ask(pendingSkillSettings, "ss", { type: "skill_settings_patch", layer, values }),
    reset: (layer, keys) => ask(pendingSkillSettings, "ss", { type: "skill_settings_patch", layer, reset: true, keys })
  };

  // Bundles built before babas had their own words: the same values and objects under the names they read.
  Object.assign(g, {
    __SURFACE_HEADLESS: g.__BABA_HEADLESS,
    __SURFACE_VIEW: g.__BABA_VIEW,
    __SURFACE_RPC_URL: g.__BABA_RPC_URL,
    __SURFACE_LAUNCH_TOKEN: g.__BABA_LAUNCH_TOKEN,
    __SURFACE_SKILL: g.__BABA_SKILL,
    __SURFACE_TASK_ID: g.__BABA_ID,
    __SURFACE_PAGE_ID: g.__BABA_ID,
    __SURFACE_SKILL_SETTINGS: oldSettings(g.__BABA_SKILL_SETTINGS),
    __surfaceHost: g.__babaHost,
    __surfaceBridge: g.__babaBridge,
    __surfaceSkillSettings: {
      getSnapshot: () => oldSettings(currentSkillSettings),
      subscribe: (fn) => g.__babaSkillSettings.subscribe((snap) => fn(oldSettings(snap))),
      refresh: () => g.__babaSkillSettings.refresh().then(oldSettings),
      patch: (layer, values) => g.__babaSkillSettings.patch(newLayer(layer), values).then(oldSettings),
      reset: (layer, keys) => g.__babaSkillSettings.reset(newLayer(layer), keys).then(oldSettings)
    }
  });
  Object.defineProperty(g, "__surface", {
    configurable: true,
    get() { return g.__baba; },
    set(program) { g.__baba = program; }
  });
  function withOldNames(view) {
    if (view && view.actions && !view.handles) view.handles = view.actions;
    return view;
  }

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
    const err = () => makeHostError({ code: "E_RUNTIME_FAILED", message });
    for (const pending of pendingSyscalls.values()) pending.reject(err());
    for (const pending of pendingPerson.values()) pending.reject(err());
    for (const pending of pendingSkillSettings.values()) pending.reject(err());
    pendingSyscalls.clear();
    pendingPerson.clear();
    pendingSkillSettings.clear();
  }

  // The host went away. The page loads again as soon as a host answers, and wakes its baba by that.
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
    if (cfg.view !== "settings") send({ type: "hello", role: "browser" });
    openPromiseResolve();
  });

  ws.addEventListener("close", (ev) => {
    openPromiseResolve();
    endPending("The connection to the baba ended");
    if (cfg.view === "settings" || failed || typeof document === "undefined") return;
    if (ev.reason === "baba closed") {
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
      const pending = pendingPerson.get(msg.id);
      if (pending) {
        pendingPerson.delete(msg.id);
        pending.reject(makeHostError(msg.error));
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
          pending.reject(makeHostError(msg.error));
        }
      } else if (msg.ok && msg.skillSettings) {
        notifySkillSettings(msg.skillSettings);
      }
      return;
    }

    if (msg.type === "syscall_result") {
      const pending = pendingSyscalls.get(msg.id);
      if (!pending) return;
      pendingSyscalls.delete(msg.id);
      descend(pending.cause, () => {
        if (msg.ok) pending.resolve(msg.result);
        else pending.reject(makeHostError(msg.error));
      });
      return;
    }

    if (msg.type === "person_act_result") {
      const pending = pendingPerson.get(msg.id);
      if (pending) {
        pendingPerson.delete(msg.id);
        pending.resolve(msg);
      }
      if (msg.view) notifyView(msg.gen, msg.view);
      return;
    }

    if (msg.type === "person_view_result") {
      const pending = pendingPerson.get(msg.id);
      if (pending) {
        pendingPerson.delete(msg.id);
        withOldNames(msg.view);
        pending.resolve(msg);
      }
      // Only the asker gets the answer: announced to listeners, a view whose route differs from the asked one makes them ask again, forever.
      if (typeof msg.gen === "number") currentGen = msg.gen;
      return;
    }

    if (msg.type === "view_push") {
      notifyView(msg.gen, msg.view);
      return;
    }

    if (msg.type === "fs_watch_event") {
      const handler = watchHandlers.get(msg.event && msg.event.watchId);
      if (handler) handler(msg.event);
      return;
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

// InjectBootstrapIntoHTML injects pre-paint color-scheme CSS after <head> and the bootstrap <script> before </head>.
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
