// Runs first in every VM: gives the program the globals of a browser and window.__babaHost, takes away everything that
// reaches the machine, and returns the object by which the voss drives window.__baba.
(function() {
  const runStart = JSON.parse(globalThis.__qjsRunStart);
  const notifyReady = globalThis.__qjsNotifyReady;
  const emitCall = globalThis.__qjsEmitCall;
  const sendReply = globalThis.__qjsSendReply;
  const hostSetTimer = globalThis.__qjsSetTimer;
  const hostClearTimer = globalThis.__qjsClearTimer;

  delete globalThis.__qjsRunStart;
  delete globalThis.__qjsNotifyReady;
  delete globalThis.__qjsEmitCall;
  delete globalThis.__qjsSendReply;
  delete globalThis.__qjsSetTimer;
  delete globalThis.__qjsClearTimer;

  // Remove QuickJS-libc modules and non-browser globals so skills have zero ambient authority.
  const scrub = [
    "std", "os", "bjson", "scriptArgs", "print", "loadScript", "loadFile",
    "Bun", "process", "require", "module", "exports", "Buffer", "Deno",
    "fetch", "WebSocket", "Worker", "SharedWorker", "XMLHttpRequest", "EventSource",
    "importScripts", "postMessage", "onmessage", "close"
  ];
  for (const key of scrub) {
    try {
      delete globalThis[key];
    } catch (_) {}
    if (key in globalThis) {
      try {
        Object.defineProperty(globalThis, key, { value: undefined, configurable: true, writable: false });
      } catch (_) {}
    }
  }

  // Browser global aliases.
  globalThis.window = globalThis;
  globalThis.self = globalThis;

  // Time comes from the host: the clock stands at the time of the last message until the next one.
  let now = runStart.now;
  const RealDate = Date;
  const HostDate = function Date(...args) {
    if (!new.target) return new RealDate(now).toString();
    return Reflect.construct(RealDate, args.length > 0 ? args : [now], new.target);
  };
  const hide = (target, key, value) => Object.defineProperty(target, key, { value, writable: true, enumerable: false, configurable: true });
  Object.defineProperty(HostDate, "prototype", { value: RealDate.prototype, writable: false });
  Object.defineProperty(HostDate, "length", { value: RealDate.length, configurable: true });
  hide(HostDate, "now", function() { return now; });
  hide(HostDate, "parse", RealDate.parse);
  hide(HostDate, "UTC", RealDate.UTC);
  hide(RealDate.prototype, "constructor", HostDate);
  hide(globalThis, "Date", HostDate);
  if (globalThis.performance) {
    hide(globalThis, "performance", { timeOrigin: runStart.now, now: () => now - runStart.now });
  }

  // Chance comes from the seed of the run: one stream (sfc32) that every source draws from, in the order it is asked.
  let [a, b, c, d] = runStart.seed;
  function draw() {
    const out = (a + b + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + out) | 0;
    return out >>> 0;
  }
  for (let i = 0; i < 16; i += 1) draw(); // mixes the seed well before its first use
  hide(Math, "random", function() {
    return ((draw() >>> 5) * 0x4000000 + (draw() >>> 6)) / 0x20000000000000;
  });
  globalThis.crypto = {
    randomUUID: function() {
      const words = [draw(), draw(), draw(), draw()];
      words[1] = ((words[1] & 0xffff0fff) | 0x4000) >>> 0; // version 4
      words[2] = ((words[2] & 0x3fffffff) | 0x80000000) >>> 0; // RFC 4122 variant
      const hex = words.map((word) => word.toString(16).padStart(8, "0")).join("");
      return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
    }
  };

  // structuredClone fallback supporting primitives, Date, RegExp, Map, Set, Array, and plain objects.
  if (typeof globalThis.structuredClone !== "function") {
    const deepClone = function(val, seen) {
      if (val === null || typeof val !== "object") return val;
      if (seen.has(val)) return seen.get(val);
      if (val instanceof Date) return new Date(val.getTime());
      if (val instanceof RegExp) return new RegExp(val.source, val.flags);
      if (Array.isArray(val)) {
        const out = [];
        seen.set(val, out);
        for (let i = 0; i < val.length; i += 1) {
          out[i] = deepClone(val[i], seen);
        }
        return out;
      }
      if (val instanceof Map) {
        const out = new Map();
        seen.set(val, out);
        for (const [k, v] of val.entries()) {
          out.set(deepClone(k, seen), deepClone(v, seen));
        }
        return out;
      }
      if (val instanceof Set) {
        const out = new Set();
        seen.set(val, out);
        for (const item of val.values()) {
          out.add(deepClone(item, seen));
        }
        return out;
      }
      const out = {};
      seen.set(val, out);
      for (const k of Object.keys(val)) {
        out[k] = deepClone(val[k], seen);
      }
      return out;
    };
    globalThis.structuredClone = function(value) {
      return deepClone(value, new Map());
    };
  }

  // Capturing noop console so skill logging never leaks to the stdout of the voss/stderr.
  const consoleLogs = [];
  const pushLog = function(level, args) {
    if (consoleLogs.length >= 200) {
      consoleLogs.shift();
    }
    consoleLogs.push({ level, args });
  };
  globalThis.console = {
    log: (...args) => pushLog("log", args),
    info: (...args) => pushLog("info", args),
    warn: (...args) => pushLog("warn", args),
    error: (...args) => pushLog("error", args),
    debug: (...args) => pushLog("debug", args),
    trace: (...args) => pushLog("trace", args),
    dir: (...args) => pushLog("dir", args),
    table: (...args) => pushLog("table", args),
    time: () => {},
    timeEnd: () => {},
    assert: () => {}
  };

  // queueMicrotask + Go-backed timers (avoiding QuickJS-libc os.setTimeout blocking js_std_loop).
  globalThis.queueMicrotask = function(fn) {
    Promise.resolve().then(fn);
  };

  let timerSeq = 0;
  const timers = new Map();
  globalThis.setTimeout = function(fn, delay, ...args) {
    if (typeof fn !== "function") return 0;
    const id = ++timerSeq;
    const ms = Number.isFinite(Number(delay)) ? Math.max(0, Math.floor(Number(delay))) : 0;
    timers.set(id, { fn, args, repeat: false });
    hostSetTimer(id, ms, false);
    return id;
  };
  globalThis.clearTimeout = function(id) {
    const num = Number(id);
    if (timers.delete(num)) {
      hostClearTimer(num);
    }
  };
  globalThis.setInterval = function(fn, delay, ...args) {
    if (typeof fn !== "function") return 0;
    const id = ++timerSeq;
    const ms = Number.isFinite(Number(delay)) ? Math.max(1, Math.floor(Number(delay))) : 1;
    timers.set(id, { fn, args, repeat: true });
    hostSetTimer(id, ms, true);
    return id;
  };
  globalThis.clearInterval = globalThis.clearTimeout;

  // Base64 helpers (atob/btoa) for browser parity.
  const b64Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  if (typeof globalThis.btoa !== "function") {
    globalThis.btoa = function(input) {
      const str = String(input);
      let out = "";
      for (let i = 0; i < str.length; i += 3) {
        const a = str.charCodeAt(i);
        const b = i + 1 < str.length ? str.charCodeAt(i + 1) : NaN;
        const c = i + 2 < str.length ? str.charCodeAt(i + 2) : NaN;
        if (a > 255 || b > 255 || c > 255) {
          throw new Error("btoa: character out of Latin1 range");
        }
        const n = (a << 16) | ((Number.isNaN(b) ? 0 : b) << 8) | (Number.isNaN(c) ? 0 : c);
        out += b64Chars[(n >> 18) & 63];
        out += b64Chars[(n >> 12) & 63];
        out += Number.isNaN(b) ? "=" : b64Chars[(n >> 6) & 63];
        out += Number.isNaN(c) ? "=" : b64Chars[n & 63];
      }
      return out;
    };
  }
  if (typeof globalThis.atob !== "function") {
    globalThis.atob = function(input) {
      const clean = String(input).replace(/[\t\n\f\r ]+/g, "");
      let out = "";
      let buffer = 0;
      let bits = 0;
      for (let i = 0; i < clean.length; i += 1) {
        const ch = clean[i];
        if (ch === "=") break;
        const idx = b64Chars.indexOf(ch);
        if (idx < 0) throw new Error("atob: invalid base64 character");
        buffer = (buffer << 6) | idx;
        bits += 6;
        if (bits >= 8) {
          bits -= 8;
          out += String.fromCharCode((buffer >> bits) & 255);
        }
      }
      return out;
    };
  }

  // Host calls (window.__babaHost).
  let callSeq = 0;
  const pendingCalls = new Map();
  const watchHandlers = new Map();

  function makeHostError(shape) {
    const msg = shape && typeof shape.message === "string" ? shape.message : "host call failed";
    const err = new Error(msg);
    err.shape = shape && typeof shape === "object" ? shape : { code: "E_INTERNAL", message: msg };
    return err;
  }


  // Which view or act the running code descends from.
  //
  // descend(cause, run) marks run and every promise continuation it triggers. forgetCause clears the mark from inside
  // the same microtask drain, so a timer, a file event, or another message can never inherit it. A host call result
  // carries its own cause forward. Work that resumes from anything else (a sleep, a fetch) has no known cause.
  let callCause = null;
  function descend(cause, run) {
    const mine = cause || null;
    callCause = mine;
    try {
      return run();
    } finally {
      void forgetCause(mine);
    }
  }
  async function forgetCause(mine) {
    for (let i = 0; i < 100; i += 1) await null;
    if (callCause === mine) callCause = null;
  }

  function call(method, params) {
    const cause = callCause;
    return new Promise((resolve, reject) => {
      const id = "call-" + (++callSeq);
      pendingCalls.set(id, { resolve, reject, cause });
      let serialized = "null";
      if (params !== undefined) {
        serialized = JSON.stringify(params);
      }
      emitCall(id, method, serialized, cause ? JSON.stringify(cause) : "");
    });
  }

  globalThis.__babaHost = {
    fs: {
      read: (params) => call("host.fs.read", params),
      write: (params) => call("host.fs.write", params),
      watch: async (params, onEvent) => {
        const res = await call("host.fs.watch", params);
        const watchId = res && typeof res.watchId === "string" ? res.watchId : "";
        if (watchId && typeof onEvent === "function") {
          watchHandlers.set(watchId, onEvent);
        }
        return {
          watchId,
          close: async () => {
            watchHandlers.delete(watchId);
          }
        };
      }
    },
    exec: (params) => call("host.exec", params),
    net: (params) => call("host.net", params),
    blueprint: {
      read: () => call("host.blueprint.read", {}),
      write: ({ state, version }) => call("host.blueprint.write", { state, version }),
      watch: async (onChange) => {
        const { watchId } = await call("host.blueprint.watch", {});
        watchHandlers.set(watchId, (event) => onChange({ version: event.version || "" }));
        return { close: async () => { watchHandlers.delete(watchId); } };
      }
    }
  };

  // Track window.__baba registration and say that it is ready at most once.
  let programRef = undefined;
  let readySent = false;
  function maybeSendReady() {
    if (readySent || !programRef) {
      return;
    }
    readySent = true;
    notifyReady();
  }

  Object.defineProperty(globalThis, "__baba", {
    configurable: true,
    enumerable: true,
    get() {
      return programRef;
    },
    set(val) {
      programRef = val;
      if (val) {
        maybeSendReady();
      }
    }
  });

  function extractErrorShape(err) {
    if (err && typeof err === "object" && err.shape && typeof err.shape === "object") {
      return err.shape;
    }
    const message = err instanceof Error ? err.message : String(err);
    return { code: "E_PROGRAM_FAILED", message };
  }

  function handleMessage(at, raw) {
    now = at;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (_) {
      return;
    }
    if (!msg || typeof msg.type !== "string") {
      return;
    }

    if (msg.type === "call_result") {
      const pending = pendingCalls.get(msg.id);
      if (!pending) {
        return;
      }
      pendingCalls.delete(msg.id);
      descend(pending.cause, () => {
        if (msg.ok) pending.resolve(msg.result);
        else pending.reject(makeHostError(msg.error));
      });
      return;
    }

    if (msg.type === "watch_event") {
      if (msg.event && typeof msg.event.watchId === "string") {
        const handler = watchHandlers.get(msg.event.watchId);
        if (handler) {
          try {
            handler(msg.event);
          } catch (_) {}
        }
      }
      return;
    }

    if (["describe", "boot", "view", "act", "dump", "birth"].includes(msg.type)) {
      const reqId = String(msg.id || "");
      (async () => {
        try {
          if (!programRef) {
            throw new Error("window.__baba was not registered by skill bundle");
          }
          let result;
          if (msg.type === "describe") {
            const form = programRef.form;
            if (typeof form !== "string" || !form) {
              throw new Error('the program names no form: give it a form, the name and number of its body\'s shape, such as "canvas/1"');
            }
            result = { form, about: programRef.about };
          } else if (msg.type === "view") {
            result = await descend(msg.cause, async () => {
              const view = await programRef.view(msg.route);
              if (typeof programRef.text !== "function" || !view || typeof view !== "object") {
                return view;
              }
              return { ...view, text: await programRef.text(view) };
            });
          } else if (msg.type === "act") {
            result = await descend(msg.cause, () => programRef.act(msg.action, msg.payload, msg.route ? { route: msg.route } : undefined));
          } else if (msg.type === "dump") {
            result = await programRef.dump();
          } else if (msg.type === "birth") {
            const rule = typeof programRef.birth === "function";
            const born = rule ? await programRef.birth(msg.input) : null;
            result = { rule, name: born && born.name, avatar: born && born.avatar };
          } else {
            await programRef.boot(msg.found);
            result = { ok: true };
          }
          const jsonOut = result === undefined ? "null" : JSON.stringify(result);
          sendReply(reqId, true, jsonOut, at);
        } catch (err) {
          sendReply(reqId, false, JSON.stringify(extractErrorShape(err)), at);
        }
      })();
    }
  }

  function fireTimer(at, id) {
    now = at;
    const entry = timers.get(id);
    if (!entry) {
      return;
    }
    if (!entry.repeat) {
      timers.delete(id);
    }
    try {
      entry.fn(...entry.args);
    } catch (_) {}
  }

  return {
    maybeSendReady,
    handleMessage,
    fireTimer
  };
})()
