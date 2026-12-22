// Self-contained VM bootstrap shim injected into browser HTML and headless Skill VMs (including zero-flash OKLCH theme sync).
package daemon

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// BootstrapConfig configures the injected window.__BABA_* and WebSocket RPC bootstrap script.
type BootstrapConfig struct {
	Headless      bool                                    `json:"headless"`
	View          string                                  `json:"view,omitempty"`
	RPCURL        string                                  `json:"rpcUrl"`
	LaunchToken   string                                  `json:"launchToken"`
	Skill         string                                  `json:"skill"`
	BabaID        string                                  `json:"babaId"`
	Settings      *contracts.StudioSettings               `json:"settings,omitempty"`
	SkillSettings *contracts.LayeredSkillSettingsSnapshot `json:"skillSettings,omitempty"`
}

// RenderBootstrapScript renders the self-contained browser/VM bootstrap IIFE with embedded config.
func RenderBootstrapScript(config BootstrapConfig) string {
	raw, err := json.Marshal(config)
	if err != nil {
		raw = []byte("{}")
	}
	serialized := string(raw)

	return `(() => {
  const cfg = ` + serialized + `;
  const g = typeof window !== "undefined" ? window : globalThis;
  g.__BABA_HEADLESS = Boolean(cfg.headless);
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
  let role = "follower";
  let currentGen = 0;
  let readySent = false;
  let openPromiseResolve = null;
  const openPromise = new Promise((resolve) => { openPromiseResolve = resolve; });
  const pendingSyscalls = new Map();
  const pendingPerson = new Map();
  const pendingSkillSettings = new Map();
  const watchHandlers = new Map();
  const viewListeners = new Set();
  const roleListeners = new Set();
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

  function notifyRole(nextRole, gen) {
    role = nextRole;
    if (typeof gen === "number") currentGen = gen;
    for (const fn of roleListeners) {
      try { fn({ role, gen: currentGen }); } catch {}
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
  async function syscall(method, params) {
    const cause = callCause || undefined;
    await openPromise;
    return new Promise((resolve, reject) => {
      const id = nextId("sys");
      pendingSyscalls.set(id, { resolve, reject, cause });
      send({ type: "syscall", id, method, params, cause });
    });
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
    get role() { return role; },
    get gen() { return currentGen; },
    subscribe(fn) {
      viewListeners.add(fn);
      return () => viewListeners.delete(fn);
    },
    onRoleChange(fn) {
      roleListeners.add(fn);
      return () => roleListeners.delete(fn);
    },
    async view(route = "/") {
      await openPromise;
      return new Promise((resolve, reject) => {
        const id = nextId("pv");
        pendingPerson.set(id, { resolve, reject });
        send({ type: "person_view", id, route });
      });
    },
    async act(action, payload, route = "/") {
      await openPromise;
      return new Promise((resolve, reject) => {
        const id = nextId("pa");
        pendingPerson.set(id, { resolve, reject });
        send({ type: "person_act", id, action, payload, route });
      });
    },
    stealLease() {
      send({ type: "hello", role: "browser", steal: true });
    }
  };

  g.__babaSkillSettings = {
    getSnapshot() { return currentSkillSettings; },
    subscribe(fn) {
      skillSettingsListeners.add(fn);
      return () => skillSettingsListeners.delete(fn);
    },
    async refresh() {
      await openPromise;
      return new Promise((resolve, reject) => {
        const id = nextId("ss");
        pendingSkillSettings.set(id, { resolve, reject });
        send({ type: "skill_settings_get", id });
      });
    },
    async patch(layer, values) {
      await openPromise;
      return new Promise((resolve, reject) => {
        const id = nextId("ss");
        pendingSkillSettings.set(id, { resolve, reject });
        send({ type: "skill_settings_patch", id, layer, values });
      });
    },
    async reset(layer, keys) {
      await openPromise;
      return new Promise((resolve, reject) => {
        const id = nextId("ss");
        pendingSkillSettings.set(id, { resolve, reject });
        send({ type: "skill_settings_patch", id, layer, reset: true, keys });
      });
    }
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

  function maybeSendReady() {
    if (readySent) return;
    if (!g.__baba || !ws || ws.readyState !== 1) return;
    readySent = true;
    send({ type: "ready" });
  }

  // A program that refuses its saved state must not run on: its next change would be saved over that state.
  let refused = null;

  async function takeState(msg) {
    const program = await waitForBaba().catch(() => null);
    if (!program) return;
    try {
      await program.load(msg.snapshot);
      refused = null;
    } catch (err) {
      refused = new Error("This baba cannot read its saved state: " + (err instanceof Error ? err.message : String(err)) + ". The state is kept.");
      showRefused();
      return;
    }
    try {
      notifyView(msg.gen, await program.view("/"));
    } catch {}
  }

  function showRefused() {
    if (typeof document === "undefined" || !document.body) return;
    const note = document.createElement("div");
    note.setAttribute("role", "alert");
    note.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;padding:32px;background:Canvas;color:CanvasText;font:14px/1.6 system-ui,sans-serif;text-align:center";
    const line = document.createElement("p");
    line.style.cssText = "margin:0;max-width:56ch";
    line.textContent = refused.message + " Reload it when its blueprint is fixed, or reset it to start over.";
    note.append(line);
    document.body.append(note);
  }

  async function waitForBaba() {
    for (let i = 0; i < 400; i += 1) {
      if (g.__baba) return g.__baba;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("window.__baba was not registered within timeout");
  }

  ws = new WebSocket(cfg.rpcUrl);
  ws.addEventListener("open", () => {
    if (cfg.view === "settings") {
      openPromiseResolve();
      return;
    }
    send({ type: "hello", role: cfg.headless ? "headless" : "browser" });
    openPromiseResolve();
    maybeSendReady();
    const timer = setInterval(() => {
      if (readySent) {
        clearInterval(timer);
        return;
      }
      maybeSendReady();
    }, 10);
  });

  ws.addEventListener("message", async (ev) => {
    let msg;
    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
    } catch {
      return;
    }

    if (msg.type === "lease_assigned") {
      notifyRole(msg.role, msg.gen);
      if (msg.role === "leader" && msg.hasSnapshot) {
        await takeState(msg);
      }
      return;
    }

    if (msg.type === "reload") {
      if (typeof location !== "undefined" && typeof location.reload === "function") {
        location.reload();
      }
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

    if (msg.type === "lease_demoted") {
      notifyRole("follower", currentGen);
      return;
    }

    if (msg.type === "lease_promoted") {
      notifyRole("leader", msg.gen);
      if (msg.hasSnapshot) {
        await takeState(msg);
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

    if (msg.type === "vm_view" || msg.type === "vm_act" || msg.type === "vm_dump" || msg.type === "vm_load") {
      try {
        const program = await waitForBaba();
        if (refused && msg.type !== "vm_load") throw refused;
        let result;
        if (msg.type === "vm_view") {
          result = await descend(msg.cause, () => program.view(msg.route));
        } else if (msg.type === "vm_act") {
          result = await descend(msg.cause, () => program.act(msg.action, msg.payload, msg.route ? { route: msg.route } : undefined));
        } else if (msg.type === "vm_dump") {
          result = await program.dump();
        } else if (msg.type === "vm_load") {
          await program.load(msg.snapshot);
          refused = null;
          result = { ok: true };
        }
        send({ type: "reply", id: msg.id, ok: true, result });
      } catch (err) {
        const shape = err && err.shape
          ? err.shape
          : { code: "E_RUNTIME_FAILED", message: err instanceof Error ? err.message : String(err) };
        send({ type: "reply", id: msg.id, ok: false, error: shape });
      }
    }
  });

  if (cfg.view !== "settings" && typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("beforeunload", () => {
      if (role === "leader" && !refused && g.__baba && ws && ws.readyState === 1) {
        try {
          const dumped = g.__baba.dump();
          if (dumped && typeof dumped.then !== "function") {
            send({ type: "state_flush", state: dumped });
          }
        } catch {}
      }
    });
  }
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
