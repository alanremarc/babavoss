// Runs first in every VM: gives the program the globals of a browser and window.__babavossHost, takes away everything that
// reaches the machine, and returns the function by which Go hands messages to window.__babavossProgram.
(function() {
  const start = JSON.parse(globalThis.__qjsStart);
  const emitCall = globalThis.__qjsCall;
  const sendReply = globalThis.__qjsReply;
  const hostSetTimer = globalThis.__qjsSetTimer;
  const hostClearTimer = globalThis.__qjsClearTimer;

  // Without the modules of QuickJS and the globals of servers, a program has no way to the machine but its host.
  const scrub = [
    "__qjsStart", "__qjsCall", "__qjsReply", "__qjsSetTimer", "__qjsClearTimer",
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

  globalThis.window = globalThis;
  globalThis.self = globalThis;

  // Time comes with a turn: the clock stands at the time of the last turn until the next one.
  let now = start.now;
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
  hide(globalThis, "performance", { timeOrigin: start.now, now: () => now - start.now });

  // Chance comes from the seed: one stream (sfc32) that every source draws from, in the order it is asked.
  let [a, b, c, d] = start.seed;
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

  // Copies primitives, Date, RegExp, Map, Set, arrays, and plain objects.
  if (typeof globalThis.structuredClone !== "function") {
    const deepClone = function(val, seen) {
      if (val === null || typeof val !== "object") return val;
      if (seen.has(val)) return seen.get(val);
      if (val instanceof RealDate) return new RealDate(val.getTime());
      if (val instanceof RegExp) return new RegExp(val.source, val.flags);
      const out = Array.isArray(val) ? [] : val instanceof Map ? new Map() : val instanceof Set ? new Set() : {};
      seen.set(val, out);
      if (val instanceof Map) {
        for (const [k, v] of val) out.set(deepClone(k, seen), deepClone(v, seen));
      } else if (val instanceof Set) {
        for (const item of val) out.add(deepClone(item, seen));
      } else {
        for (const k of Object.keys(val)) out[k] = deepClone(val[k], seen);
        if (Array.isArray(val)) out.length = val.length;
      }
      return out;
    };
    globalThis.structuredClone = function(value) {
      return deepClone(value, new Map());
    };
  }

  // What a program logs goes nowhere.
  globalThis.console = Object.fromEntries(
    ["log", "info", "warn", "error", "debug", "trace", "dir", "table", "time", "timeEnd", "assert", "group", "groupEnd"]
      .map((name) => [name, () => {}])
  );

  globalThis.queueMicrotask = function(fn) {
    Promise.resolve().then(fn);
  };

  // The view or act that the running code descends from. Go hands over one message at a time and runs all that follows from
  // it before the next, so the cause set for a message holds for exactly that.
  let callCause = null;

  // Timers run in Go. An interval is set again after each run, so a slow callback never piles up.
  let timerSeq = 0;
  const timers = new Map();
  function setTimer(fn, delay, least, repeat, args) {
    if (typeof fn !== "function") return 0;
    const id = ++timerSeq;
    const ms = Number.isFinite(Number(delay)) ? Math.max(least, Math.floor(Number(delay))) : least;
    timers.set(id, { fn, args, ms, repeat, cause: callCause });
    hostSetTimer(id, ms);
    return id;
  }
  globalThis.setTimeout = (fn, delay, ...args) => setTimer(fn, delay, 0, false, args);
  globalThis.setInterval = (fn, delay, ...args) => setTimer(fn, delay, 1, true, args);
  globalThis.clearTimeout = function(id) {
    if (timers.delete(Number(id))) hostClearTimer(Number(id));
  };
  globalThis.clearInterval = globalThis.clearTimeout;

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
      for (const ch of clean) {
        if (ch === "=") break;
        const idx = b64Chars.indexOf(ch);
        if (idx < 0) throw new Error("atob: invalid base64 character");
        buffer = ((buffer << 6) | idx) & 0xffffff;
        bits += 6;
        if (bits >= 8) {
          bits -= 8;
          out += String.fromCharCode((buffer >> bits) & 255);
        }
      }
      return out;
    };
  }

  // Host calls.
  let loading = true; // until the program is asked for something
  let callSeq = 0;
  const pendingCalls = new Map();
  const hostErrors = new WeakSet();
  const watchHandlers = new Map();
  let watchesStarting = 0;
  let earlyEvents = []; // of watches whose id the program does not know yet
  const handling = new Set(); // watch handlers that have not finished

  function call(name, params) {
    if (loading) throw new Error("program.js calls " + name + " while it loads: wait for boot()");
    const cause = callCause;
    return new Promise((resolve, reject) => {
      const raw = JSON.stringify(params);
      const id = String(++callSeq);
      pendingCalls.set(id, { resolve, reject, cause });
      emitCall(id, name, raw === undefined ? "null" : raw, cause ? JSON.stringify(cause) : "");
    });
  }

  function tellWatch(event) {
    let done;
    try {
      done = Promise.resolve(watchHandlers.get(event.watchId)(event));
    } catch (_) {
      return;
    }
    const settled = done.then(() => {}, () => {}).then(() => { handling.delete(settled); });
    handling.add(settled);
  }

  async function watch(started, onEvent) {
    watchesStarting += 1;
    try {
      const { watchId } = await started;
      if (typeof onEvent === "function") {
        watchHandlers.set(watchId, onEvent);
        earlyEvents.filter((event) => event.watchId === watchId).forEach(tellWatch);
      }
      return { watchId };
    } finally {
      watchesStarting -= 1;
      if (watchesStarting === 0) earlyEvents = [];
    }
  }

  if (!start.sealed) {
    globalThis.__babavossHost = Object.freeze({
      fs: Object.freeze({
        read: (params) => call("host.fs.read", params),
        write: (params) => call("host.fs.write", params),
        watch: (params, onEvent) => watch(call("host.fs.watch", params), onEvent)
      }),
      exec: (params) => call("host.exec", params),
      net: (params) => call("host.net", params)
    });
  }

  function explain(err) {
    try {
      if (!(err instanceof Error)) return typeof err === "string" ? err : JSON.stringify(err) || String(err);
      const prefix = hostErrors.has(err) && err.code ? err.code : err.name === "Error" ? "" : err.name;
      return [prefix, err.message].filter(Boolean).join(": ") || "an error without a message";
    } catch (_) {
      return "an error that cannot be read";
    }
  }

  let program = null;
  const requests = {
    describe() {
      program = globalThis.__babavossProgram;
      if (!program || typeof program !== "object") {
        throw new Error("program.js must set window.__babavossProgram when it loads");
      }
      const missing = ["boot", "view", "act", "dump"].filter((name) => typeof program[name] !== "function");
      if (program.text !== undefined && typeof program.text !== "function") missing.push("text");
      return { missing, schemas: program.schemas, about: program.about };
    },
    async boot(msg) {
      await program.boot(msg.found);
      return null;
    },
    view: (msg) => program.view(msg.route),
    async text(msg) {
      return typeof program.text === "function" ? { parts: await program.text(msg.view) } : null;
    },
    act: (msg) => program.act(msg.action, msg.payload, msg.route ? { route: msg.route } : undefined),
    dump: () => program.dump()
  };

  async function answer(msg) {
    let ok = true;
    let out;
    try {
      // A request that comes after a file event is asked once the program has dealt with the event.
      while (handling.size > 0) await Promise.all([...handling]);
      if (msg.at !== undefined) now = msg.at;
      loading = msg.type === "describe";
      callCause = msg.cause || null;
      out = JSON.stringify(await requests[msg.type](msg));
    } catch (err) {
      ok = false;
      out = explain(err);
    }
    sendReply(msg.id, ok, out === undefined ? "" : out);
  }

  return {
    handle(raw) {
      const msg = JSON.parse(raw);
      callCause = null;
      switch (msg.type) {
        case "call_result": {
          const pending = pendingCalls.get(msg.id);
          pendingCalls.delete(msg.id);
          callCause = pending.cause;
          if (!msg.error) {
            pending.resolve(msg.result);
            return;
          }
          const err = new Error(msg.error.message);
          if (msg.error.code) err.code = msg.error.code;
          hostErrors.add(err);
          pending.reject(err);
          return;
        }
        case "watch":
          if (watchHandlers.has(msg.event.watchId)) tellWatch(msg.event);
          else if (watchesStarting > 0) earlyEvents.push(msg.event);
          return;
        case "timer": {
          const id = msg.timer;
          const timer = timers.get(id);
          if (!timer) return;
          if (!timer.repeat) timers.delete(id);
          callCause = timer.cause;
          try {
            timer.fn(...timer.args);
          } catch (_) {}
          if (timer.repeat && timers.has(id)) hostSetTimer(id, timer.ms);
          return;
        }
        default:
          void answer(msg);
      }
    }
  };
})()
