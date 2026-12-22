// sdk/contracts/errors.ts
var ERROR_CODES = {
  E_CAPABILITY_DENIED: "E_CAPABILITY_DENIED",
  E_DECLINED: "E_DECLINED",
  E_OFF: "E_OFF",
  E_WAITING: "E_WAITING",
  E_STALE: "E_STALE",
  E_BROKEN_STATE: "E_BROKEN_STATE",
  E_STALE_GEN: "E_STALE_GEN",
  E_REFUSED: "E_REFUSED",
  E_NOT_FOUND: "E_NOT_FOUND",
  E_INVALID_REQUEST: "E_INVALID_REQUEST",
  E_LEASE_LOST: "E_LEASE_LOST",
  E_UNAUTHORIZED: "E_UNAUTHORIZED",
  E_RUNTIME_FAILED: "E_RUNTIME_FAILED",
  E_MANIFEST_INVALID: "E_MANIFEST_INVALID",
  E_HASH_MISMATCH: "E_HASH_MISMATCH",
  E_INTERNAL: "E_INTERNAL"
};
// sdk/core/calls.ts
var REFUSAL_CODES = [ERROR_CODES.E_DECLINED, ERROR_CODES.E_OFF, ERROR_CODES.E_CAPABILITY_DENIED];
function hostRefusal(err) {
  if (!(err instanceof Error) || !("shape" in err)) {
    return null;
  }
  const shape = err.shape;
  return shape && REFUSAL_CODES.includes(shape.code) ? shape.message : null;
}

// skills/verification/cases.ts
var HEAD = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
var EXPECT = "**Expect:**";
function keyOf(line) {
  return line.slice(0, Math.max(0, line.indexOf(":"))).trim();
}
function headed(text) {
  const head = HEAD.exec(text);
  if (!head) {
    return;
  }
  const fields = Object.fromEntries((head[1] ?? "").split(/\r?\n/).flatMap((line) => keyOf(line) ? [[keyOf(line), line.slice(line.indexOf(":") + 1).trim()]] : []));
  return { fields, body: text.slice(head[0].length).trim() };
}
function markers(item) {
  const bare = item.replace(/(`+)[\s\S]*?\1/g, (span) => " ".repeat(span.length));
  const found = [];
  for (let at = bare.indexOf(EXPECT);at >= 0; at = bare.indexOf(EXPECT, at + EXPECT.length)) {
    found.push(at);
  }
  return found;
}
function items(body) {
  const lines = body.split(/\r?\n/);
  const from = lines.findIndex((line) => /^## Steps\s*$/.test(line));
  const until = lines.findIndex((line, i) => i > from && /^## /.test(line));
  const found = [];
  if (from < 0) {
    return;
  }
  for (const line of lines.slice(from + 1, until < 0 ? undefined : until)) {
    if (/^\d+\.\s/.test(line)) {
      found.push(line.replace(/^\d+\.\s+/, ""));
    } else if (found.length > 0 && line.trim()) {
      found[found.length - 1] += `
${line.trim()}`;
    }
  }
  return found;
}
function parseCase(path, where, text) {
  const head = headed(text);
  const id = head?.fields.id;
  if (!head) {
    return { path, why: "no header: it opens with `---`, `id: …` and `---`" };
  }
  if (!id) {
    return { path, why: "its header has no id" };
  }
  if (!/^[\w.-]+$/.test(id)) {
    return { path, why: `its id ${id} is not one word of letters, digits, dots and dashes` };
  }
  const found = items(head.body);
  if (!found) {
    return { path, why: "no `## Steps` heading" };
  }
  if (found.length === 0) {
    return { path, why: "no numbered step under `## Steps`" };
  }
  const at = found.map(markers);
  const blind = at.findIndex((marks) => marks.length === 0);
  const twice = at.findIndex((marks) => marks.length > 1);
  if (blind >= 0) {
    return { path, why: `step ${blind + 1} has no **Expect:**` };
  }
  if (twice >= 0) {
    return {
      path,
      why: `step ${twice + 1} has **Expect:** ${at[twice].length} times: quote mentions in backticks`
    };
  }
  const steps = found.map((item, i) => ({
    act: item.slice(0, at[i][0]).trim(),
    expect: item.slice(at[i][0] + EXPECT.length).trim()
  }));
  const empty = steps.findIndex((step) => !step.expect);
  if (empty >= 0) {
    return { path, why: `step ${empty + 1} expects nothing after **Expect:**` };
  }
  return {
    id,
    path,
    where,
    title: /^# (.+)$/m.exec(head.body)?.[1]?.trim() ?? id,
    area: head.fields.area ?? "",
    covers: head.fields.covers ?? "",
    steps,
    body: head.body
  };
}
function isCase(it) {
  return "id" in it;
}
function parseSuite(files) {
  const cases = [];
  const broken = [];
  for (const file of files) {
    const it = parseCase(file.path, file.where, file.text);
    const twin = isCase(it) ? cases.find((c) => c.id === it.id) : undefined;
    if (!isCase(it)) {
      broken.push(it);
    } else if (twin) {
      broken.push({ path: it.path, why: `its id ${it.id} is also ${twin.path}'s` });
    } else {
      cases.push(it);
    }
  }
  return { cases, broken };
}

// skills/verification/blueprint.ts
var RUBBER_STAMP_RE = /^(?:ok|okay|pass|passed|done|good|fine|works|worked|worked as expected|lgtm|yes|check|✓)\.?$/i;
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function defaultState() {
  return {
    nextRunId: 1,
    activeRunId: null,
    cases: [],
    broken: [],
    runs: []
  };
}
async function scanMarkdownDir(host, dirPath, where, out) {
  let listing;
  try {
    listing = await host.fs.read({ path: dirPath, listDir: true, label: "List use cases", kind: "read" });
  } catch {
    return;
  }
  for (const name of listing.entries ?? []) {
    const child = `${dirPath}/${name}`;
    if (name.endsWith(".md")) {
      try {
        const file = await host.fs.read({ path: child, label: "Read use case", kind: "read" });
        if (typeof file.content === "string") {
          out.push({ path: child, where, text: file.content });
        }
      } catch {}
    } else if (!name.includes(".")) {
      await scanMarkdownDir(host, child, where, out);
    }
  }
}
function summarizeRun(run, gitHead) {
  let pass = 0;
  let fail = 0;
  let skip = 0;
  let pending = 0;
  for (const c of run.cases) {
    for (const s of c.steps) {
      if (s.result === "pass") {
        pass += 1;
      } else if (s.result === "fail") {
        fail += 1;
      } else if (s.result === "skip") {
        skip += 1;
      } else {
        pending += 1;
      }
    }
  }
  const holds = gitHead === undefined || run.head === gitHead;
  return {
    id: run.id,
    label: run.label,
    head: run.head,
    holds,
    startedAt: run.startedAt,
    account: run.account,
    counts: { pass, fail, skip, pending, total: pass + fail + skip + pending },
    cases: run.cases
  };
}
function createVerificationBlueprint(host) {
  let state = defaultState();
  function getHost() {
    if (host) {
      return host;
    }
    if (typeof window !== "undefined") {
      return window.__babaHost;
    }
    return;
  }
  function buildActions(active) {
    const actions = [
      {
        name: "sync_cases",
        description: "Load verification/**.md and .local/verification/**.md via host.fs.read and current git HEAD"
      },
      {
        name: "add_case",
        description: "Parse and add a verification markdown case directly to the suite",
        params: {
          path: { type: "string", required: false, description: "Logical path (default: .local/verification/<id>.md)" },
          markdown: { type: "string", required: true, description: "Full case markdown with frontmatter and ## Steps" }
        }
      }
    ];
    if (state.cases.length > 0) {
      actions.push({
        name: "run",
        description: "Start a new live verification run over selected case IDs or all",
        params: {
          cases: { type: "string", required: false, description: "Comma-separated case IDs or 'all' (default: all)" },
          label: { type: "string", required: true, description: "Short run label" },
          head: { type: "string", required: false, description: "Tree SHA stamped on the run" }
        }
      });
    }
    if (state.runs.length > 0) {
      actions.push({
        name: "select_run",
        description: "Quietly focus a verification run by id",
        params: { id: { type: "number", required: true } }
      });
    }
    if (active) {
      actions.push({
        name: "step",
        description: "Record a live observed step outcome (pass|fail|skip) with verbatim stdout/status evidence",
        params: {
          runId: { type: "number", required: false },
          caseId: { type: "string", required: true },
          step: { type: "number", required: true, description: "1-based step index" },
          result: { type: "pass|fail|skip", required: true },
          note: { type: "string", required: true, description: "Observed command output, status, or exit code" }
        }
      }, {
        name: "account",
        description: "Write the closing verification account (what was proved, what was not proved, and which tree)",
        params: {
          runId: { type: "number", required: false },
          text: { type: "string", required: true }
        }
      });
    }
    return actions;
  }
  return {
    view(route) {
      const normalized = route.startsWith("/") ? route : `/${route}`;
      const parts = normalized.split("/").filter(Boolean);
      let active = state.runs.find((r) => r.id === state.activeRunId);
      if (parts[0] === "runs" && parts[1] && /^\d+$/.test(parts[1])) {
        const byRoute = state.runs.find((r) => r.id === Number(parts[1]));
        if (byRoute) {
          active = byRoute;
        }
      }
      return {
        route: normalized,
        title: active ? `Run #${active.id}: ${active.label}` : `Verification (${state.cases.length} cases)`,
        facts: {
          gitHead: state.gitHead ?? null,
          cases: state.cases.map((c) => ({
            id: c.id,
            title: c.title,
            area: c.area,
            where: c.where,
            path: c.path,
            covers: c.covers,
            steps: c.steps.length
          })),
          broken: state.broken,
          activeRunId: active?.id ?? null,
          active: active ? summarizeRun(active, state.gitHead) : null,
          runs: state.runs.map((r) => {
            const summary = summarizeRun(r, state.gitHead);
            return {
              id: summary.id,
              label: summary.label,
              head: summary.head,
              holds: summary.holds,
              counts: summary.counts,
              hasAccount: summary.account.length > 0
            };
          })
        },
        actions: buildActions(active),
        links: state.runs.map((r) => `/runs/${r.id}`)
      };
    },
    async act(action, payload) {
      const data = isRecord(payload) ? payload : {};
      if (action === "sync_cases") {
        const bridge = getHost();
        if (!bridge) {
          return { ok: false, status: 422, reason: "host bridge unavailable in this environment" };
        }
        const collected = [];
        let fsError = null;
        try {
          await bridge.fs.read({ path: "verification", listDir: true, label: "List use cases", kind: "read" }).catch((err) => {
            const refusal = hostRefusal(err);
            if (refusal !== null) {
              fsError = refusal;
            }
          });
          if (fsError) {
            return { ok: false, status: 422, reason: fsError };
          }
          await scanMarkdownDir(bridge, "verification", "shared", collected);
          await scanMarkdownDir(bridge, ".local/verification", "local", collected);
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) };
        }
        try {
          const headRes = await bridge.exec({ command: "git", args: ["rev-parse", "--short", "HEAD"], label: "Read git state", kind: "read" });
          const statusRes = await bridge.exec({ command: "git", args: ["status", "--porcelain"], label: "Read git state", kind: "read" });
          const shortHead = headRes.stdout.trim();
          const dirty = statusRes.stdout.trim().length > 0;
          state.gitHead = shortHead ? dirty ? `${shortHead}-dirty` : shortHead : undefined;
        } catch {}
        const parsed = parseSuite(collected);
        state.cases = parsed.cases;
        state.broken = parsed.broken;
        return {
          ok: true,
          route: "/",
          summary: `loaded ${parsed.cases.length} cases (${parsed.broken.length} broken)${state.gitHead ? ` at ${state.gitHead}` : ""}`
        };
      }
      if (action === "add_case") {
        const markdown = typeof data.markdown === "string" ? data.markdown : "";
        if (!markdown.trim()) {
          return { ok: false, status: 422, reason: "markdown is required" };
        }
        const path = typeof data.path === "string" && data.path.trim() ? data.path.trim() : `.local/verification/case-${state.cases.length + 1}.md`;
        const where = path.startsWith("verification/") ? "shared" : "local";
        const parsed = parseCase(path, where, markdown);
        if (!isCase(parsed)) {
          return { ok: false, status: 422, reason: `invalid case: ${parsed.why}` };
        }
        const idx = state.cases.findIndex((c) => c.id === parsed.id);
        if (idx >= 0) {
          state.cases[idx] = parsed;
        } else {
          state.cases.push(parsed);
        }
        return { ok: true, route: "/", summary: `added case ${parsed.id} (${parsed.steps.length} steps)` };
      }
      if (action === "run") {
        if (state.cases.length === 0) {
          return { ok: false, status: 422, reason: "no verification cases loaded — call sync_cases or add_case first" };
        }
        const label = typeof data.label === "string" ? data.label.trim() : "";
        if (!label) {
          return { ok: false, status: 422, reason: "label is required to start a run" };
        }
        const casesArg = typeof data.cases === "string" && data.cases.trim() ? data.cases.trim() : "all";
        const selected = casesArg === "all" ? state.cases : casesArg.split(",").map((s) => s.trim()).filter(Boolean).map((id) => state.cases.find((c) => c.id === id)).filter((c) => Boolean(c));
        if (selected.length === 0) {
          return { ok: false, status: 422, reason: `no matching cases found for "${casesArg}"` };
        }
        const head = typeof data.head === "string" && data.head.trim() ? data.head.trim() : state.gitHead ?? `tree-${state.nextRunId}`;
        const run = {
          id: state.nextRunId,
          label,
          head,
          startedAt: new Date().toISOString(),
          account: "",
          cases: selected.map((c) => ({
            caseId: c.id,
            title: c.title,
            area: c.area,
            path: c.path,
            steps: c.steps.map((s, idx) => ({
              step: idx + 1,
              act: s.act,
              expect: s.expect,
              result: "pending",
              note: ""
            }))
          }))
        };
        state.nextRunId += 1;
        state.runs.unshift(run);
        state.activeRunId = run.id;
        return { ok: true, route: `/runs/${run.id}`, summary: `started run #${run.id} (${run.cases.length} cases)` };
      }
      if (action === "select_run") {
        const id = typeof data.id === "number" ? data.id : Number(data.id);
        const target = state.runs.find((r) => r.id === id);
        if (!target) {
          return { ok: false, status: 422, reason: `run #${String(data.id)} not found` };
        }
        state.activeRunId = target.id;
        return { ok: true, quiet: true, route: `/runs/${target.id}`, summary: `selected run #${target.id}` };
      }
      const runId = data.runId !== undefined ? Number(data.runId) : state.activeRunId;
      const run = state.runs.find((r) => r.id === runId);
      if (!run) {
        return { ok: false, status: 422, reason: "no active run — call run first" };
      }
      if (action === "step") {
        const caseId = typeof data.caseId === "string" ? data.caseId.trim() : "";
        const stepNum = typeof data.step === "number" ? data.step : Number(data.step);
        const result = typeof data.result === "string" ? data.result.trim().toLowerCase() : "";
        const note = typeof data.note === "string" ? data.note.trim() : "";
        if (result !== "pass" && result !== "fail" && result !== "skip") {
          return { ok: false, status: 422, reason: `invalid result "${result}" (expected pass|fail|skip)` };
        }
        if (!note || RUBBER_STAMP_RE.test(note)) {
          return {
            ok: false,
            status: 422,
            reason: "note must record concrete observed output (command, stdout, HTTP status, or exit code) — never 'ok'"
          };
        }
        const caseRec = run.cases.find((c) => c.caseId === caseId);
        if (!caseRec) {
          return { ok: false, status: 422, reason: `case "${caseId}" is not in run #${run.id}` };
        }
        const stepRec = caseRec.steps.find((s) => s.step === stepNum);
        if (!stepRec) {
          return { ok: false, status: 422, reason: `step #${String(data.step)} not found in case "${caseId}"` };
        }
        stepRec.result = result;
        stepRec.note = note;
        stepRec.at = new Date().toISOString();
        return { ok: true, route: `/runs/${run.id}`, summary: `recorded ${result} for ${caseId}#${stepNum}` };
      }
      if (action === "account") {
        const text = typeof data.text === "string" ? data.text.trim() : "";
        if (!text) {
          return { ok: false, status: 422, reason: "account text cannot be empty" };
        }
        run.account = text;
        return { ok: true, route: `/runs/${run.id}`, summary: `recorded closing account for run #${run.id}` };
      }
      return { ok: false, status: 422, reason: `unknown action "${action}"` };
    },
    dump() {
      return JSON.parse(JSON.stringify(state));
    },
    load(snapshot) {
      if (!isRecord(snapshot)) {
        state = defaultState();
        return;
      }
      state = {
        nextRunId: typeof snapshot.nextRunId === "number" ? snapshot.nextRunId : 1,
        activeRunId: typeof snapshot.activeRunId === "number" ? snapshot.activeRunId : null,
        ...typeof snapshot.gitHead === "string" ? { gitHead: snapshot.gitHead } : {},
        cases: Array.isArray(snapshot.cases) ? JSON.parse(JSON.stringify(snapshot.cases)) : [],
        broken: Array.isArray(snapshot.broken) ? JSON.parse(JSON.stringify(snapshot.broken)) : [],
        runs: Array.isArray(snapshot.runs) ? JSON.parse(JSON.stringify(snapshot.runs)) : []
      };
    }
  };
}
if (typeof window !== "undefined") {
  window.__baba = createVerificationBlueprint();
}
export {
  createVerificationBlueprint
};
