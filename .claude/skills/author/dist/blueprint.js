// sdk/contracts/errors.ts
var ERROR_CODES = {
  E_NOT_DECLARED: "E_NOT_DECLARED",
  E_DECLINED: "E_DECLINED",
  E_OFF: "E_OFF",
  E_WAITING: "E_WAITING",
  E_STALE: "E_STALE",
  E_BROKEN_STATE: "E_BROKEN_STATE",
  E_NOT_FOUND: "E_NOT_FOUND",
  E_INVALID_REQUEST: "E_INVALID_REQUEST",
  E_RUNS_ELSEWHERE: "E_RUNS_ELSEWHERE",
  E_UNAUTHORIZED: "E_UNAUTHORIZED",
  E_PROGRAM_FAILED: "E_PROGRAM_FAILED",
  E_INTERNAL: "E_INTERNAL"
};
// sdk/core/json.ts
function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}
function withActions(view) {
  const { actions } = view;
  return actions ? view : { ...view, actions: [] };
}
// sdk/core/calls.ts
var REFUSAL_CODES = [ERROR_CODES.E_DECLINED, ERROR_CODES.E_OFF, ERROR_CODES.E_NOT_DECLARED];
function hostRefusal(err) {
  if (!(err instanceof Error) || !("shape" in err)) {
    return null;
  }
  const shape = err.shape;
  return shape && REFUSAL_CODES.includes(shape.code) ? shape.message : null;
}
// sdk/core/global-scope.ts
function getScope() {
  return typeof window !== "undefined" ? window : globalThis;
}

// sdk/core/program.ts
function registerBaba(program) {
  getScope().__baba = program;
  return program;
}
function getHost() {
  const host = getScope().__babaHost;
  if (!host) {
    throw new Error("window.__babaHost is not there: this code is not the program of a baba");
  }
  return host;
}
function defineBlueprint(spec) {
  let state = spec.initial();
  return {
    async view(route) {
      const normalizedRoute = route.startsWith("/") ? route : `/${route}`;
      return spec.view(state, normalizedRoute);
    },
    async act(action, payload, context) {
      if (spec.enforceOfferedActions) {
        const { actions } = withActions(await spec.view(state, context?.route ?? "/"));
        if (!actions.some((offered) => offered.name === action)) {
          return { ok: false, status: 422, reason: `action "${action}" is not offered in current state` };
        }
      }
      const before = cloneJson(state);
      const result = await spec.act(state, action, payload, context);
      if (!result.ok) {
        state = before;
      }
      return result;
    },
    dump() {
      return cloneJson(state);
    },
    load(saved) {
      state = spec.load ? spec.load(cloneJson(saved)) : cloneJson(saved);
    },
    ...spec.birth ? { birth: spec.birth } : {}
  };
}
// .claude/skills/author/design.ts
var TOP = "top";
function slug(heading) {
  return heading.replace(/^\d+(\.\d+)*\.?\s+/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function revOf(text) {
  let hash = 2166136261;
  for (let i = 0;i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
function headingLine(raw) {
  const end = raw.indexOf(`
`);
  const first = end === -1 ? raw : raw.slice(0, end + 1);
  return first.startsWith("#") ? first : "";
}
function section(raw, taken) {
  const head = headingLine(raw);
  const heading = head.replace(/^#+\s*/, "").trim();
  const wanted = head.startsWith("## ") ? slug(heading) || "section" : TOP;
  let key = wanted;
  for (let n = 2;taken.has(key); n += 1) {
    key = `${wanted}-${n}`;
  }
  taken.add(key);
  return { key, heading: heading || "Top", raw, body: raw.slice(head.length).trim(), rev: revOf(raw) };
}
function parseSections(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const raws = [];
  let current = "";
  let fenced = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
    }
    if (!fenced && line.startsWith("## ") && current !== "") {
      raws.push(current);
      current = "";
    }
    current += line;
  }
  if (current !== "") {
    raws.push(current);
  }
  const taken = new Set;
  return raws.map((raw) => section(raw, taken));
}
function replaceBody(text, key, body) {
  const sections = parseSections(text);
  const at = sections.findIndex((s) => s.key === key);
  const found = sections[at];
  if (!found) {
    return null;
  }
  const head = headingLine(found.raw);
  const last = at === sections.length - 1;
  const next = `${head}${head ? `
` : ""}${body.trim()}
${last ? "" : `
`}`;
  return sections.map((s, i) => i === at ? next : s.raw).join("");
}
function compare(now, base) {
  const standing = new Map;
  const was = new Map;
  if (base === null) {
    for (const s of now) {
      standing.set(s.key, "unknown");
    }
    return { standing, was, removed: [] };
  }
  const before = new Map(base.map((s) => [s.key, s]));
  for (const s of now) {
    const old = before.get(s.key);
    if (!old) {
      standing.set(s.key, "new");
    } else if (old.body === s.body) {
      standing.set(s.key, "same");
    } else {
      standing.set(s.key, "changed");
      was.set(s.key, old.body);
    }
  }
  const kept = new Set(now.map((s) => s.key));
  return { standing, was, removed: base.filter((s) => !kept.has(s.key)) };
}

// .claude/skills/author/shell.ts
var SCRIPT = "scripts/preview.ts";
var FRESH_MS = 1e4;
var BUILD_TIMEOUT_MS = 300000;
function statusOf(stdout, stderr) {
  const line = stdout.trim().split(`
`).pop() ?? "";
  try {
    const said = JSON.parse(line);
    return {
      running: said.running === true,
      ...typeof said.url === "string" ? { url: said.url } : {},
      ...typeof said.builtAt === "string" ? { builtAt: said.builtAt } : {},
      ...typeof said.failed === "string" ? { failed: said.failed } : {}
    };
  } catch {
    return { running: false, failed: stderr.trim().split(`
`).pop() || `${SCRIPT} gave no answer` };
  }
}
function createShell(host) {
  let last = null;
  async function ask(verb) {
    let status;
    try {
      const result = await host().exec({
        command: "bun",
        args: [SCRIPT, verb],
        ...verb === "status" ? { label: "Look at the shell", kind: "read" } : {},
        ...verb === "start" ? { label: "Build and run the shell", kind: "run", timeoutMs: BUILD_TIMEOUT_MS } : {},
        ...verb === "stop" ? { label: "Stop the shell", kind: "run" } : {}
      });
      status = statusOf(result.stdout, result.stderr);
    } catch (err) {
      status = { running: false, failed: hostRefusal(err) ?? (err instanceof Error ? err.message : String(err)) };
    }
    last = { at: Date.now(), status };
    return status;
  }
  return {
    look: async () => last && Date.now() - last.at < FRESH_MS ? last.status : ask("status"),
    start: () => ask("start"),
    stop: () => ask("stop")
  };
}

// .claude/skills/author/worktree.ts
var DESIGN_PATH = "docs/DESIGN.md";
var GIT_FRESH_MS = 1e4;
function reasonOf(err) {
  return hostRefusal(err) ?? (err instanceof Error ? err.message : String(err));
}
function createWorktree(host) {
  let file = null;
  let watching = false;
  let git = null;
  async function run(label, args) {
    const result = await host().exec({ command: "git", args, label, kind: "read" });
    return { ok: result.exitCode === 0, out: result.stdout, err: result.stderr.trim() };
  }
  async function design() {
    if (!watching) {
      try {
        await host().fs.watch({ path: "docs", label: "Watch the design", kind: "read" }, () => {
          file = null;
        });
        watching = true;
      } catch {}
    }
    if (file && watching) {
      return file.text;
    }
    let text;
    try {
      text = (await host().fs.read({ path: DESIGN_PATH, label: "Read the design", kind: "read" })).content ?? null;
    } catch (err) {
      if (hostRefusal(err)) {
        throw err;
      }
      text = null;
    }
    file = { text };
    return text;
  }
  async function against(base) {
    if (git && git.base === base && Date.now() - git.at < GIT_FRESH_MS) {
      return git;
    }
    const head = await run("Read the branch", ["rev-parse", "--abbrev-ref", "HEAD"]);
    const branch = head.ok ? head.out.trim() : "";
    const fork = head.ok ? await run("Read the base", ["merge-base", "HEAD", base]) : head;
    let baseAt = null;
    let baseText = null;
    let problem = null;
    if (!head.ok) {
      problem = head.err || "this home is not a git checkout";
    } else if (!fork.ok) {
      problem = `${base} is no branch, tag or commit here`;
    } else {
      baseAt = fork.out.trim();
      if (git && git.baseAt === baseAt) {
        baseText = git.baseText;
      } else {
        const shown = await run("Read the design's base", ["show", `${baseAt}:${DESIGN_PATH}`]);
        baseText = shown.ok ? shown.out : null;
      }
    }
    git = { base, at: Date.now(), branch, baseAt, baseText, problem };
    return git;
  }
  return {
    async look(base) {
      try {
        const text = await design();
        const stand = await against(base);
        return { text, branch: stand.branch, baseAt: stand.baseAt, baseText: stand.baseText, problem: stand.problem };
      } catch (err) {
        return { text: null, branch: "", baseAt: null, baseText: null, problem: reasonOf(err) };
      }
    },
    read: design,
    async knows(ref) {
      try {
        return (await run("Check a ref", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).ok;
      } catch (err) {
        return reasonOf(err);
      }
    },
    async write(text) {
      await host().fs.write({ path: DESIGN_PATH, content: text, label: "Write the design", kind: "change" });
      file = { text };
    }
  };
}

// .claude/skills/author/blueprint.ts
var GOAL_MAX = 200;
function refuse(reason) {
  return { ok: false, status: 422, reason };
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}
function idOf(value) {
  const id = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isInteger(id) ? id : null;
}
function loadRound(saved) {
  if (!isRecord(saved)) {
    throw new Error("the saved state of an author baba must be an object");
  }
  const proposals = (Array.isArray(saved.proposals) ? saved.proposals : []).filter(isRecord).flatMap((p) => {
    const id = idOf(p.id);
    const status = p.status === "settled" || p.status === "dropped" ? p.status : "open";
    return id === null ? [] : [{ id, text: textOf(p.text), status, why: textOf(p.why), section: textOf(p.section) }];
  });
  return {
    goal: textOf(saved.goal),
    base: textOf(saved.base) || "main",
    proposals,
    nextId: Math.max(idOf(saved.nextId) ?? 1, ...proposals.map((p) => p.id + 1))
  };
}
function counts(proposals) {
  const of = (status) => proposals.filter((p) => p.status === status).length;
  return proposals.length === 0 ? "none" : `${of("open")} open, ${of("settled")} settled, ${of("dropped")} dropped`;
}
function proposalFact(p) {
  return { status: p.status, text: p.text, ...p.why ? { why: p.why } : {}, ...p.section ? { section: p.section } : {} };
}
function actionsFor(state, hasDesign, shell) {
  const some = (...statuses) => state.proposals.some((p) => statuses.includes(p.status));
  const id = { type: "number", required: true };
  const actions = [
    { name: "goal", description: "Say what this round is after, in one line", params: { text: { type: "string", required: true } } },
    { name: "base", description: "Compare the round with another branch, tag, or commit", params: { ref: { type: "string", required: true } } },
    {
      name: "propose",
      description: "Add a proposal: one change to the design, stated so it can be settled or dropped",
      params: { text: { type: "string", required: true }, section: { type: "string", description: "key of the design section it is about" } }
    }
  ];
  if (some("open")) {
    actions.push({ name: "settle", description: "Take an open proposal into the design", params: { id, why: { type: "string" } } }, { name: "drop", description: "Turn an open proposal down, and say why", params: { id, why: { type: "string", required: true } } });
  }
  if (some("settled", "dropped")) {
    actions.push({ name: "reopen", description: "Open a settled or dropped proposal again", params: { id } });
  }
  if (state.proposals.length > 0) {
    actions.push({ name: "reword", description: "Change the text of a proposal", params: { id, text: { type: "string", required: true } } }, { name: "remove", description: "Take a proposal out of the round, as if it was never made", params: { id } });
  }
  if (hasDesign) {
    actions.push({
      name: "edit",
      description: `Replace the text under one heading of ${DESIGN_PATH}`,
      params: {
        section: { type: "string", required: true, description: "its key" },
        text: { type: "string", required: true, description: "Markdown, without the heading" },
        rev: { type: "string", required: true, description: "the rev you read" }
      }
    });
  }
  actions.push({
    name: "build",
    description: shell.running ? "Build this home's shell again and run that one" : "Build this home's shell and run it on a spare port, beside the live one"
  });
  if (shell.running) {
    actions.push({ name: "stop", description: "Stop the shell of this home" });
  }
  return actions;
}
function shellFact(shell) {
  if (shell.running) {
    return `runs at ${shell.url ?? "an unknown address"}${shell.builtAt ? `, built ${shell.builtAt}` : ""}`;
  }
  return shell.failed ? `does not run: ${shell.failed}` : "does not run";
}
function baseFact(state, stand) {
  return stand.baseAt ? `${state.base} at ${stand.baseAt.slice(0, 7)}` : state.base;
}
function designFact(drawn) {
  if (drawn.stand.text === null) {
    return `${DESIGN_PATH} is missing`;
  }
  const of = (standing) => drawn.sections.filter((s) => drawn.diff.standing.get(s.key) === standing).length;
  if (drawn.stand.baseAt === null) {
    return `${drawn.sections.length} sections`;
  }
  return `${drawn.sections.length} sections: ${of("changed")} changed, ${of("new")} new, ${drawn.diff.removed.length} removed`;
}
function sectionFact(section, diff) {
  const was = diff.was.get(section.key);
  return {
    key: section.key,
    heading: section.heading,
    standing: diff.standing.get(section.key) ?? "unknown",
    rev: section.rev,
    text: section.body,
    ...was !== undefined ? { was } : {}
  };
}
function createAuthor(injected) {
  const home = createWorktree(() => injected ?? getHost());
  const shell = createShell(() => injected ?? getHost());
  async function draw(state) {
    const stand = await home.look(state.base);
    const sections = stand.text === null ? [] : parseSections(stand.text);
    const base = stand.baseAt === null ? null : parseSections(stand.baseText ?? "");
    return { shell: await shell.look(), stand, sections, diff: compare(sections, base) };
  }
  function roundFacts(state, drawn) {
    return {
      goal: state.goal || "none yet",
      branch: drawn.stand.branch || "unknown",
      base: baseFact(state, drawn.stand),
      ...drawn.stand.problem ? { problem: drawn.stand.problem } : {},
      design: designFact(drawn),
      shell: shellFact(drawn.shell),
      proposals: counts(state.proposals)
    };
  }
  async function view(state, route) {
    const drawn = await draw(state);
    const { sections, diff } = drawn;
    const title = state.goal || "A round without a goal";
    const actions = actionsFor(state, drawn.stand.text !== null, drawn.shell);
    const keysOf = (standing) => sections.filter((s) => diff.standing.get(s.key) === standing).map((s) => s.key);
    if (route === "/page") {
      return {
        route,
        title,
        facts: {
          ...roundFacts(state, drawn),
          preview: drawn.shell,
          sections: sections.map((s) => sectionFact(s, diff)),
          removed: diff.removed.map((s) => ({ key: s.key, heading: s.heading, was: s.body })),
          list: state.proposals.map((p) => ({ id: p.id, ...proposalFact(p) }))
        },
        actions
      };
    }
    if (route === "/design") {
      return {
        route,
        title,
        facts: {
          design: designFact(drawn),
          base: baseFact(state, drawn.stand),
          ...drawn.stand.problem ? { problem: drawn.stand.problem } : {},
          sections: sections.map((s) => `${s.key} · ${diff.standing.get(s.key)} · ${s.heading}`),
          ...diff.removed.length > 0 ? { removed: diff.removed.map((s) => `${s.key} · ${s.heading}`) } : {}
        },
        actions,
        links: sections.map((s) => `/design/${s.key}`)
      };
    }
    const key = /^\/design\/([a-z0-9-]+)$/.exec(route)?.[1];
    if (key) {
      const found = sections.find((s) => s.key === key);
      const gone = diff.removed.find((s) => s.key === key);
      if (!found) {
        return {
          route,
          title,
          facts: gone ? { heading: gone.heading, standing: "removed", was: gone.body } : { problem: `the design has no section "${key}"`, sections: sections.map((s) => s.key) },
          actions,
          links: ["/design"]
        };
      }
      const about = state.proposals.filter((p) => p.section === key).map((p) => p.id);
      return {
        route,
        title,
        facts: { ...sectionFact(found, diff), ...about.length > 0 ? { proposals: about } : {} },
        actions,
        links: ["/design"]
      };
    }
    const facts = roundFacts(state, drawn);
    for (const standing of ["changed", "new"]) {
      if (keysOf(standing).length > 0) {
        facts[standing] = keysOf(standing);
      }
    }
    if (diff.removed.length > 0) {
      facts.removed = diff.removed.map((s) => s.key);
    }
    for (const p of state.proposals) {
      facts[`proposal ${p.id}`] = proposalFact(p);
    }
    return { route: "/", title, facts, actions, links: ["/design"] };
  }
  async function edit(payload, route) {
    const key = textOf(payload.section) || /^\/design\/([a-z0-9-]+)$/.exec(route ?? "")?.[1] || "";
    const text = typeof payload.text === "string" ? payload.text : "";
    const rev = textOf(payload.rev);
    let now;
    try {
      now = await home.read();
    } catch (err) {
      return refuse(hostRefusal(err) ?? String(err));
    }
    if (now === null) {
      return refuse(`${DESIGN_PATH} is missing`);
    }
    const sections = parseSections(now);
    const found = sections.find((s) => s.key === key);
    if (!found || text.trim() === "" || rev === "") {
      const gaps = [
        ...found ? [] : [`section= (one of: ${sections.map((s) => s.key).join(", ")})`],
        ...text.trim() === "" ? ["text= (the new Markdown under the heading)"] : [],
        ...rev === "" ? ["rev= (the rev you read at /design/<section>)"] : []
      ];
      return refuse(`edit needs ${gaps.join(" and ")}`);
    }
    if (found.rev !== rev) {
      return refuse(`section "${key}" changed since you read it: its rev is ${found.rev} now. Read /design/${key} again`);
    }
    if (found.body === text.trim()) {
      return refuse(`section "${key}" already has this text`);
    }
    const next = replaceBody(now, key, text);
    if (next === null) {
      return refuse(`the design has no section "${key}"`);
    }
    try {
      await home.write(next);
    } catch (err) {
      return refuse(hostRefusal(err) ?? `could not write ${DESIGN_PATH}: ${err instanceof Error ? err.message : String(err)}`);
    }
    return { ok: true, summary: `wrote section "${key}" to ${DESIGN_PATH}` };
  }
  async function act(state, action, payload, route) {
    const given = isRecord(payload) ? payload : {};
    const text = textOf(given.text);
    if (action === "goal") {
      if (text === "" || text.length > GOAL_MAX || text.includes(`
`)) {
        return refuse(`goal needs text= (one line of up to ${GOAL_MAX} characters)`);
      }
      state.goal = text;
      return { ok: true, summary: "goal set" };
    }
    if (action === "base") {
      const ref = textOf(given.ref);
      if (ref === "") {
        return refuse("base needs ref= (a branch, tag, or commit)");
      }
      const known = await home.knows(ref);
      if (known !== true) {
        return refuse(typeof known === "string" ? known : `${ref} is no branch, tag or commit here`);
      }
      state.base = ref;
      return { ok: true, summary: `the round is compared with ${ref}` };
    }
    if (action === "propose") {
      const section = textOf(given.section);
      if (text === "") {
        return refuse("propose needs text= (the change, in a sentence)");
      }
      if (section !== "") {
        const now = await home.read().catch(() => null);
        const keys = now === null ? [] : parseSections(now).map((s) => s.key);
        if (!keys.includes(section)) {
          return refuse(`section= must be one of: ${keys.join(", ")}`);
        }
      }
      const id = state.nextId;
      state.nextId += 1;
      state.proposals.push({ id, text, status: "open", why: "", section });
      return { ok: true, summary: `proposal ${id} added` };
    }
    if (action === "edit") {
      return edit(given, route);
    }
    if (action === "build" || action === "stop") {
      const now = action === "build" ? await shell.start() : await shell.stop();
      if (now.failed || now.running !== (action === "build")) {
        return refuse(now.failed ?? `the shell ${action === "build" ? "did not start" : "still runs"}`);
      }
      return { ok: true, quiet: true, summary: action === "build" ? `the shell runs at ${now.url}` : "the shell is stopped" };
    }
    const from = {
      settle: ["open"],
      drop: ["open"],
      reopen: ["settled", "dropped"],
      reword: ["open", "settled", "dropped"],
      remove: ["open", "settled", "dropped"]
    };
    const allowed = from[action];
    if (!allowed) {
      return refuse(`"${action}" is not an action of a round`);
    }
    const fitting = state.proposals.filter((p) => allowed.includes(p.status));
    const found = fitting.find((p) => p.id === idOf(given.id));
    const why = textOf(given.why);
    const gaps = [
      ...found ? [] : [`id= (one of: ${fitting.map((p) => p.id).join(", ") || "none"})`],
      ...action === "drop" && why === "" ? ["why= (the reason, so the round keeps it)"] : [],
      ...action === "reword" && text === "" ? ["text= (the new wording)"] : []
    ];
    if (!found || gaps.length > 0) {
      return refuse(`${action} needs ${gaps.join(" and ")}`);
    }
    if (action === "settle" || action === "drop") {
      found.status = action === "settle" ? "settled" : "dropped";
      found.why = why;
    } else if (action === "reopen") {
      found.status = "open";
      found.why = "";
    } else if (action === "reword") {
      found.text = text;
    } else {
      state.proposals = state.proposals.filter((p) => p !== found);
    }
    return { ok: true, summary: `proposal ${found.id} ${action === "remove" ? "removed" : action === "reword" ? "reworded" : `is ${found.status}`}` };
  }
  return defineBlueprint({
    initial: () => ({ goal: "", base: "main", proposals: [], nextId: 1 }),
    load: loadRound,
    view,
    act: (state, action, payload, context) => act(state, action, payload, context?.route)
  });
}
if (typeof window !== "undefined") {
  registerBaba(createAuthor());
}
export {
  createAuthor
};
