// Multi-route BabaShell viewer SPA served on http://localhost:<port>/ with rail, cross-origin page stage, permissions gate, and live audit

export interface ShellRenderOptions {
  readonly port: number
  readonly token: string
  readonly projectDir: string
}

export function renderShellHtml(options: ShellRenderOptions): string {
  const bootstrapJson = JSON.stringify({
    port: options.port,
    token: options.token,
    projectDir: options.projectDir,
  })

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>BabaShell</title>
  <style>
    :root {
      color-scheme: dark light;
      --bg: #0c0e13;
      --panel: #131720;
      --panel-2: #191f2b;
      --border: #252d3d;
      --text: #e6ebf5;
      --muted: #8a95ad;
      --accent: #6da8ff;
      --accent-bg: rgba(109, 168, 255, 0.14);
      --green: #3dd68c;
      --green-bg: rgba(61, 214, 140, 0.14);
      --amber: #f5b942;
      --amber-bg: rgba(245, 185, 66, 0.14);
      --red: #f46c6c;
      --red-bg: rgba(244, 108, 108, 0.15);
      --radius: 8px;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg: #f5f7fb;
        --panel: #ffffff;
        --panel-2: #eef2f8;
        --border: #d9e0ec;
        --text: #151b26;
        --muted: #5a667d;
        --accent: #1d64d8;
        --accent-bg: rgba(29, 100, 216, 0.1);
        --green: #15803d;
        --green-bg: rgba(21, 128, 61, 0.1);
        --amber: #b45309;
        --amber-bg: rgba(180, 83, 9, 0.1);
        --red: #c81e1e;
        --red-bg: rgba(200, 30, 30, 0.1);
      }
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; background: var(--bg); color: var(--text); font-family: var(--sans); font-size: 13px; }
    button, input { font: inherit; color: inherit; }
    .app { display: grid; grid-template-columns: 256px minmax(0, 1fr); height: 100vh; overflow: hidden; }
    .rail {
      background: var(--panel);
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      overflow-y: auto;
      padding: 12px 10px;
      gap: 14px;
    }
    .brand { display: flex; align-items: center; justify-content: space-between; padding: 2px 6px; }
    .brand-name { font-weight: 700; font-size: 14px; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); display: inline-block; }
    .dot.offline { background: var(--red); }
    .section-label {
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      padding: 0 8px 4px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .nav-list { display: flex; flex-direction: column; gap: 2px; }
    .nav-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 8px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      cursor: pointer;
      text-align: left;
      width: 100%;
    }
    .nav-item:hover { background: var(--panel-2); }
    .nav-item.active { background: var(--accent-bg); border-color: rgba(109, 168, 255, 0.3); color: var(--accent); }
    .nav-meta { display: flex; align-items: center; gap: 5px; font-family: var(--mono); font-size: 11px; color: var(--muted); }
    .nav-label { display: flex; flex-direction: column; min-width: 0; }
    .nav-title { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nav-sub { font-family: var(--mono); font-size: 10.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .badge {
      font-family: var(--mono);
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--panel-2);
      color: var(--muted);
      white-space: nowrap;
    }
    .badge.browser { background: var(--green-bg); color: var(--green); }
    .badge.headless { background: var(--accent-bg); color: var(--accent); }
    .badge.warn { background: var(--amber-bg); color: var(--amber); }
    .badge.danger { background: var(--red-bg); color: var(--red); }
    .icon-btn {
      border: 1px solid var(--border);
      background: var(--panel-2);
      border-radius: 5px;
      padding: 3px 7px;
      font-size: 11px;
      cursor: pointer;
      white-space: nowrap;
    }
    .icon-btn:hover { border-color: var(--accent); color: var(--accent); }
    .icon-btn.primary { background: var(--accent); border-color: var(--accent); color: #09111f; font-weight: 600; }
    .icon-btn.danger { color: var(--red); }
    .icon-btn.danger:hover { border-color: var(--red); }
    .main { display: flex; flex-direction: column; min-width: 0; height: 100vh; overflow: hidden; }
    .stage-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 14px;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      min-height: 44px;
    }
    .stage-left, .stage-right { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .mono { font-family: var(--mono); }
    .stage-frame { flex: 1; width: 100%; border: 0; background: var(--bg); display: block; }
    .view-scroll { flex: 1; overflow-y: auto; padding: 20px 24px; display: flex; flex-direction: column; gap: 16px; }
    .view-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .view-head h1 { font-size: 18px; font-weight: 650; }
    .view-head p { color: var(--muted); font-size: 12.5px; margin-top: 2px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 12px; }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .card-title { font-weight: 650; font-size: 14px; }
    .card-desc { color: var(--muted); font-size: 12.5px; line-height: 1.45; }
    .card-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: auto; }
    .table-wrap { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-weight: 600; }
    tr:last-child td { border-bottom: 0; }
    .alert-box {
      background: var(--amber-bg);
      border: 1px solid var(--amber);
      border-radius: var(--radius);
      padding: 12px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .empty { color: var(--muted); font-size: 12px; padding: 6px 8px; }
    .toast {
      position: fixed;
      right: 16px;
      bottom: 16px;
      background: var(--panel-2);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 9px 13px;
      font-size: 12px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.35);
      z-index: 50;
    }
    .filter-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .input {
      background: var(--panel-2);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 5px 9px;
      font-size: 12px;
    }
  </style>
</head>
<body>
  <div id="root" class="app"></div>
  <script>
    window.__BABASHELL__ = ${bootstrapJson};
    (() => {
      const cfg = window.__BABASHELL__;
      const state = {
        skills: [],
        pages: [],
        pendingPermissions: [],
        audit: { events: [], report: null },
        auditFilter: "",
        connected: false,
        toast: null,
        route: parseRoute(location.pathname),
      };
      let toastTimer = null;

      function parseRoute(pathname) {
        if (pathname.startsWith("/pages/")) {
          const pageId = decodeURIComponent(pathname.slice("/pages/".length).split("/")[0] || "");
          if (pageId) return { kind: "page", pageId };
        }
        if (pathname === "/permissions") return { kind: "permissions" };
        if (pathname === "/audit") return { kind: "audit" };
        return { kind: "skills" };
      }

      function navigate(path) {
        if (location.pathname !== path) {
          history.pushState(null, "", path);
        }
        state.route = parseRoute(path);
        render();
        if (state.route.kind === "audit") void refreshAudit();
        if (state.route.kind === "permissions") void refreshPermissions();
      }

      window.addEventListener("popstate", () => {
        state.route = parseRoute(location.pathname);
        render();
      });

      function showToast(msg) {
        state.toast = msg;
        render();
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          state.toast = null;
          render();
        }, 2600);
      }

      async function api(path, init = {}) {
        const headers = new Headers(init.headers || {});
        headers.set("authorization", "Bearer " + cfg.token);
        if (init.body && !headers.has("content-type")) {
          headers.set("content-type", "application/json");
        }
        const res = await fetch(path, { ...init, headers });
        return res.json();
      }

      async function refreshCore() {
        const [skillsRes, pagesRes, permsRes] = await Promise.all([
          api("/__api/skills"),
          api("/__api/pages?all=1&peek=1"),
          api("/__api/permissions"),
        ]);
        state.skills = skillsRes.skills || [];
        state.pages = pagesRes.pages || [];
        state.pendingPermissions = permsRes.pending || [];
        render();
      }

      async function refreshPermissions() {
        const permsRes = await api("/__api/permissions");
        state.skills = permsRes.skills || state.skills;
        state.pendingPermissions = permsRes.pending || [];
        render();
      }

      async function refreshAudit() {
        const q = state.auditFilter ? "?pageId=" + encodeURIComponent(state.auditFilter) : "";
        const res = await api("/__api/audit" + q);
        state.audit = { events: res.events || [], report: res.report || null };
        render();
      }

      async function openSkillPage(skill, opts = {}) {
        const res = await api("/__api/open", {
          method: "POST",
          body: JSON.stringify({
            skill,
            ...(opts.pageId ? { pageId: opts.pageId } : {}),
            ...(opts.headless ? { headless: true } : {}),
          }),
        });
        if (res.error) {
          showToast(res.error.message || "Failed to open page");
          return;
        }
        await refreshCore();
        if (opts.headless) {
          showToast("Opened headless " + res.pageId + " (" + res.skill + ")");
        } else {
          navigate("/pages/" + encodeURIComponent(res.pageId));
        }
      }

      async function closePage(pageId) {
        await api("/__api/close", {
          method: "POST",
          body: JSON.stringify({ pageId }),
        });
        await refreshCore();
        if (state.route.kind === "page" && state.route.pageId === pageId) {
          navigate("/skills");
        }
      }

      async function reloadPage(pageId) {
        const res = await api("/__api/reload", {
          method: "POST",
          body: JSON.stringify({ pageId }),
        });
        if (res.error) showToast(res.error.message);
        else showToast("Reloaded " + pageId + " (gen " + res.gen + ")");
      }

      async function permitSkill(skill) {
        const res = await api("/__api/permit", {
          method: "POST",
          body: JSON.stringify({ skill }),
        });
        if (res.error) showToast(res.error.message);
        else showToast("Approved capabilities for " + skill);
        await refreshPermissions();
      }

      async function revokeSkill(skill) {
        await api("/__api/revoke", {
          method: "POST",
          body: JSON.stringify({ skill }),
        });
        showToast("Revoked grants for " + skill);
        await refreshPermissions();
      }

      function esc(str) {
        return String(str ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
      }

      function shortSha(sha) {
        if (!sha) return "";
        return sha.length > 14 ? sha.slice(0, 14) : sha;
      }

      function renderRail() {
        const activePages = state.pages.filter((p) => p.runtime !== "closed");
        const closedPages = state.pages.filter((p) => p.runtime === "closed" && p.hasSave);
        const pendingCount = state.pendingPermissions.length;

        const openHtml = activePages.length === 0
          ? '<div class="empty">No active pages</div>'
          : activePages.map((p) => {
              const active = state.route.kind === "page" && state.route.pageId === p.pageId;
              return '<div class="nav-item ' + (active ? "active" : "") + '" data-nav="/pages/' + esc(p.pageId) + '">'
                + '<div class="nav-label">'
                + '<span class="nav-title">' + esc(p.skill) + '</span>'
                + '<span class="nav-sub">' + esc(p.pageId) + ' · g' + p.gen + '</span>'
                + '</div>'
                + '<div class="nav-meta">'
                + '<span class="badge ' + esc(p.runtime) + '">' + esc(p.runtime) + '</span>'
                + '<button class="icon-btn" title="Close page" data-close="' + esc(p.pageId) + '">×</button>'
                + '</div></div>';
            }).join("");

        const skillsHtml = state.skills.length === 0
          ? '<div class="empty">No skills found</div>'
          : state.skills.map((s) => (
              '<button class="nav-item" data-launch="' + esc(s.name) + '">'
              + '<div class="nav-label">'
              + '<span class="nav-title">' + esc(s.name) + '</span>'
              + '<span class="nav-sub">' + (s.hasUi ? "visual" : "script") + ' · ' + esc(s.mode) + '</span>'
              + '</div>'
              + '<span class="badge">+ open</span>'
              + '</button>'
            )).join("");

        const recentHtml = closedPages.length === 0
          ? ""
          : '<div><div class="section-label"><span>Recent (Saved)</span><span>' + closedPages.length + '</span></div>'
            + '<div class="nav-list">'
            + closedPages.slice(0, 8).map((p) => (
                '<button class="nav-item" data-resume-skill="' + esc(p.skill) + '" data-resume-id="' + esc(p.pageId) + '">'
                + '<div class="nav-label">'
                + '<span class="nav-title">' + esc(p.skill) + '</span>'
                + '<span class="nav-sub">' + esc(p.pageId) + ' · g' + p.gen + '</span>'
                + '</div>'
                + '<span class="badge">resume</span>'
                + '</button>'
              )).join("")
            + '</div></div>';

        return '<aside class="rail">'
          + '<div class="brand">'
          + '<span class="brand-name"><span class="dot ' + (state.connected ? "" : "offline") + '"></span>BabaShell</span>'
          + '<span class="badge mono">:' + cfg.port + '</span>'
          + '</div>'
          + '<div class="nav-list">'
          + '<button class="nav-item ' + (state.route.kind === "skills" ? "active" : "") + '" data-nav="/skills"><span>Skills</span><span class="badge">' + state.skills.length + '</span></button>'
          + '<button class="nav-item ' + (state.route.kind === "permissions" ? "active" : "") + '" data-nav="/permissions"><span>Permissions</span>'
          + (pendingCount > 0 ? '<span class="badge danger">' + pendingCount + '</span>' : '<span class="badge">gate</span>')
          + '</button>'
          + '<button class="nav-item ' + (state.route.kind === "audit" ? "active" : "") + '" data-nav="/audit"><span>Audit &amp; Diagnostics</span><span class="badge">log</span></button>'
          + '</div>'
          + '<div><div class="section-label"><span>Open Pages</span><span>' + activePages.length + '</span></div><div class="nav-list">' + openHtml + '</div></div>'
          + '<div><div class="section-label"><span>Launch Skill</span><span>' + state.skills.length + '</span></div><div class="nav-list">' + skillsHtml + '</div></div>'
          + recentHtml
          + '</aside>';
      }

      function renderMain() {
        if (state.route.kind === "page") {
          const page = state.pages.find((p) => p.pageId === state.route.pageId);
          if (!page) {
            return '<main class="main"><div class="view-scroll"><div class="view-head"><div><h1>Page not found</h1><p class="mono">' + esc(state.route.pageId) + '</p></div><button class="icon-btn" data-nav="/skills">Back to Skills</button></div></div></main>';
          }
          return '<main class="main">'
            + '<div class="stage-bar">'
            + '<div class="stage-left">'
            + '<strong>' + esc(page.skill) + '</strong>'
            + '<button class="icon-btn mono" data-copy="' + esc(page.pageId) + '" title="Copy pageId for agent">' + esc(page.pageId) + '</button>'
            + '<span class="badge ' + esc(page.runtime) + '">' + esc(page.runtime) + '</span>'
            + '<span class="badge mono">gen ' + page.gen + '</span>'
            + '</div>'
            + '<div class="stage-right">'
            + '<button class="icon-btn" data-reload="' + esc(page.pageId) + '">Reload</button>'
            + '<a class="icon-btn" href="' + esc(page.url) + '" target="_blank" rel="noopener">Pop out ↗</a>'
            + '<button class="icon-btn danger" data-close="' + esc(page.pageId) + '">Close</button>'
            + '</div>'
            + '</div>'
            + '<iframe class="stage-frame" data-page-frame="' + esc(page.pageId) + '" src="' + esc(page.url) + '"></iframe>'
            + '</main>';
        }

        if (state.route.kind === "permissions") {
          const pendingHtml = state.pendingPermissions.map((a) => (
            '<div class="alert-box">'
            + '<div><strong>Denied: ' + esc(a.skill) + '</strong> requested <code class="mono">' + esc(a.capability) + '</code> on <code class="mono">' + esc(a.target) + '</code> (' + esc(a.reason) + ')</div>'
            + '<button class="icon-btn primary" data-permit="' + esc(a.skill) + '">Approve ' + esc(a.skill) + '</button>'
            + '</div>'
          )).join("");

          const rows = state.skills.map((s) => {
            const caps = Object.keys(s.capabilities || {});
            const statusClass = s.grantStatus === "granted" ? "browser" : s.grantStatus === "stale" ? "warn" : "";
            return '<tr>'
              + '<td><strong>' + esc(s.name) + '</strong><div class="nav-sub">' + esc(s.mode) + ' · ' + esc(shortSha(s.bundleSha256)) + '</div></td>'
              + '<td class="mono">' + (caps.length ? esc(caps.join(", ")) : '<span class="empty">(none)</span>') + '</td>'
              + '<td><span class="badge ' + statusClass + '">' + esc(s.grantStatus) + '</span></td>'
              + '<td style="white-space:nowrap">'
              + (caps.length ? '<button class="icon-btn primary" data-permit="' + esc(s.name) + '">Approve</button> ' : "")
              + (s.grantStatus !== "none" ? '<button class="icon-btn danger" data-revoke="' + esc(s.name) + '">Revoke</button>' : "")
              + '</td></tr>';
          }).join("");

          return '<main class="main"><div class="view-scroll">'
            + '<div class="view-head"><div><h1>Permissions Gate</h1><p>Human-only capability approvals pinned to bundle SHA-256. Agents cannot approve grants.</p></div></div>'
            + pendingHtml
            + '<div class="table-wrap"><table><thead><tr><th>Skill &amp; Bundle Hash</th><th>Declared Capabilities</th><th>Grant Status</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
            + '</div></main>';
        }

        if (state.route.kind === "audit") {
          const report = state.audit.report;
          const findings = report && report.findings ? report.findings : [];
          const findingsHtml = findings.length === 0
            ? '<div class="card"><span class="badge browser">clean</span> <span class="card-desc">No diagnostic anomalies detected.</span></div>'
            : findings.map((f) => (
                '<div class="alert-box"><div><span class="badge ' + (f.severity === "error" ? "danger" : "warn") + '">' + esc(f.severity) + '</span> <strong>' + esc(f.skill) + '</strong> (' + esc(f.kind) + '): ' + esc(f.message) + '</div></div>'
              )).join("");

          const rows = state.audit.events.slice(-80).reverse().map((ev) => {
            let detail = "";
            if (ev.kind === "view") detail = ev.route + " gen=" + ev.gen + " (" + ev.viewBytes + "B, " + ev.latencyMs + "ms)";
            else if (ev.kind === "act") detail = ev.handle + " -> " + ev.status + " (g" + ev.genBefore + "->g" + ev.genAfter + ")";
            else if (ev.kind === "syscall") detail = ev.capability + " [" + ev.decision + "] " + ev.target + (ev.reason ? " (" + ev.reason + ")" : "");
            else if (ev.kind === "page") detail = ev.from + " -> " + ev.to + " (" + ev.reason + ")";
            return '<tr><td class="mono">' + esc(ev.ts.slice(11, 19)) + '</td><td class="mono">' + esc(ev.pageId) + '</td><td>' + esc(ev.skill) + '</td><td><span class="badge">' + esc(ev.kind) + '</span></td><td class="mono">' + esc(detail) + '</td></tr>';
          }).join("");

          return '<main class="main"><div class="view-scroll">'
            + '<div class="view-head">'
            + '<div><h1>Audit &amp; Self-Diagnostics</h1><p>Every view, act, reload, and host syscall recorded across all pages.</p></div>'
            + '<div class="filter-row">'
            + '<input class="input mono" id="audit-filter" placeholder="Filter by pageId..." value="' + esc(state.auditFilter) + '" />'
            + '<button class="icon-btn" id="audit-refresh">Refresh</button>'
            + '</div></div>'
            + findingsHtml
            + '<div class="table-wrap"><table><thead><tr><th>Time</th><th>Page</th><th>Skill</th><th>Kind</th><th>Detail</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="empty">No audit events recorded yet.</td></tr>') + '</tbody></table></div>'
            + '</div></main>';
        }

        // Default: /skills
        const cards = state.skills.map((s) => {
          const caps = Object.keys(s.capabilities || {});
          const openForSkill = state.pages.filter((p) => p.skill === s.name && p.runtime !== "closed");
          return '<div class="card">'
            + '<div class="card-row"><span class="card-title">' + esc(s.name) + '</span><span class="badge">' + (s.hasUi ? "visual" : "script") + ' · ' + esc(s.mode) + '</span></div>'
            + '<div class="card-desc">' + esc(s.description) + '</div>'
            + '<div class="nav-sub">sha256: ' + esc(shortSha(s.bundleSha256)) + ' · caps: ' + (caps.length ? esc(caps.join(", ")) : "none") + ' · open: ' + openForSkill.length + '</div>'
            + '<div class="card-actions">'
            + '<button class="icon-btn primary" data-launch="' + esc(s.name) + '">Open New Page</button>'
            + '<button class="icon-btn" data-launch-headless="' + esc(s.name) + '">Open Headless</button>'
            + '</div></div>';
        }).join("");

        return '<main class="main"><div class="view-scroll">'
          + '<div class="view-head"><div><h1>Skills</h1><p>Open any skill as a live browser page before an agent touches it, or attach an agent to any open <code class="mono">pageId</code>.</p></div></div>'
          + '<div class="cards">' + (cards || '<div class="empty">No skills discovered in workspace.</div>') + '</div>'
          + '</div></main>';
      }

      function render() {
        const root = document.getElementById("root");
        const existingIframe = state.route.kind === "page"
          ? root.querySelector('iframe[data-page-frame="' + CSS.escape(state.route.pageId) + '"]')
          : null;

        if (existingIframe) {
          // Preserve live iframe DOM when rail or header badge refreshes
          const rail = root.querySelector(".rail");
          if (rail) {
            const tmp = document.createElement("div");
            tmp.innerHTML = renderRail();
            rail.replaceWith(tmp.firstElementChild);
          }
          const page = state.pages.find((p) => p.pageId === state.route.pageId);
          const bar = root.querySelector(".stage-bar");
          if (page && bar) {
            const tmp = document.createElement("div");
            tmp.innerHTML = renderMain();
            const nextBar = tmp.querySelector(".stage-bar");
            if (nextBar) bar.replaceWith(nextBar);
          }
          renderToast();
          bindEvents();
          return;
        }

        root.innerHTML = renderRail() + renderMain();
        renderToast();
        bindEvents();
      }

      function renderToast() {
        const prior = document.querySelector(".toast");
        if (prior) prior.remove();
        if (state.toast) {
          const el = document.createElement("div");
          el.className = "toast";
          el.textContent = state.toast;
          document.body.appendChild(el);
        }
      }

      function bindEvents() {
        document.querySelectorAll("[data-nav]").forEach((el) => {
          el.onclick = (e) => {
            if (e.target && e.target.closest("[data-close]")) return;
            navigate(el.getAttribute("data-nav"));
          };
        });
        document.querySelectorAll("[data-launch]").forEach((el) => {
          el.onclick = () => void openSkillPage(el.getAttribute("data-launch"));
        });
        document.querySelectorAll("[data-launch-headless]").forEach((el) => {
          el.onclick = () => void openSkillPage(el.getAttribute("data-launch-headless"), { headless: true });
        });
        document.querySelectorAll("[data-resume-id]").forEach((el) => {
          el.onclick = () => void openSkillPage(el.getAttribute("data-resume-skill"), { pageId: el.getAttribute("data-resume-id") });
        });
        document.querySelectorAll("[data-close]").forEach((el) => {
          el.onclick = (e) => {
            e.stopPropagation();
            void closePage(el.getAttribute("data-close"));
          };
        });
        document.querySelectorAll("[data-reload]").forEach((el) => {
          el.onclick = () => void reloadPage(el.getAttribute("data-reload"));
        });
        document.querySelectorAll("[data-copy]").forEach((el) => {
          el.onclick = async () => {
            const val = el.getAttribute("data-copy");
            try { await navigator.clipboard.writeText(val); } catch {}
            showToast("Copied pageId: " + val);
          };
        });
        document.querySelectorAll("[data-permit]").forEach((el) => {
          el.onclick = () => void permitSkill(el.getAttribute("data-permit"));
        });
        document.querySelectorAll("[data-revoke]").forEach((el) => {
          el.onclick = () => void revokeSkill(el.getAttribute("data-revoke"));
        });
        const auditFilter = document.getElementById("audit-filter");
        if (auditFilter) {
          auditFilter.onchange = () => {
            state.auditFilter = auditFilter.value.trim();
            void refreshAudit();
          };
        }
        const auditRefresh = document.getElementById("audit-refresh");
        if (auditRefresh) {
          auditRefresh.onclick = () => void refreshAudit();
        }
      }

      const es = new EventSource("/__api/events?token=" + encodeURIComponent(cfg.token));
      es.onopen = () => {
        state.connected = true;
        render();
      };
      es.onerror = () => {
        state.connected = false;
        render();
      };
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "permission_denied" && msg.payload) {
            showToast("Permission denied: " + msg.payload.skill + " (" + msg.payload.capability + ")");
            void refreshPermissions();
          } else if (msg.type === "page_reloaded" && msg.payload) {
            showToast("Live reloaded " + msg.payload.skill + " (" + msg.payload.pageId + ")");
            void refreshCore();
          } else if (msg.type === "audit_event") {
            if (state.route.kind === "audit") void refreshAudit();
          } else {
            void refreshCore();
          }
        } catch {}
      };

      void refreshCore().then(() => {
        if (state.route.kind === "audit") void refreshAudit();
      });
    })();
  </script>
</body>
</html>
`
}
