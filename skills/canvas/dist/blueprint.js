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
// sdk/core/global-scope.ts
function getScope() {
  return typeof window !== "undefined" ? window : globalThis;
}

// sdk/core/program.ts
function registerBaba(program) {
  getScope().__baba = program;
  return program;
}
function defineBlueprint(spec) {
  let current = null;
  const booted = () => {
    if (!current) {
      throw new Error("this program has no state yet: the host must boot it first");
    }
    return current;
  };
  return {
    form: spec.form,
    about: spec.about,
    boot(found) {
      current = { state: spec.boot(cloneJson(found)) };
    },
    async view(route) {
      const normalizedRoute = route.startsWith("/") ? route : `/${route}`;
      return spec.view(booted().state, normalizedRoute);
    },
    async act(action, payload, context) {
      const run = booted();
      if (spec.enforceOfferedActions) {
        const { actions } = withActions(await spec.view(run.state, context?.route ?? "/"));
        if (!actions.some((offered) => offered.name === action)) {
          return { ok: false, status: 422, reason: `action "${action}" is not offered in current state` };
        }
      }
      const before = cloneJson(run.state);
      const result = await spec.act(run.state, action, payload, context);
      if (!result.ok) {
        run.state = before;
      }
      return result;
    },
    dump() {
      return cloneJson(booted().state);
    },
    ...spec.text ? { text: spec.text } : {},
    ...spec.birth ? { birth: spec.birth } : {}
  };
}
// skills/canvas/facts.ts
var CARD_WIDTH = 240;
var SIDES = ["right", "below", "left", "above"];
var ROW_SLACK = 40;
function canvasFacts(facts) {
  return facts;
}
function rowsOf(cards) {
  const rows = [];
  for (const card of [...cards].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows[rows.length - 1];
    if (row && card.y - row[0].y < ROW_SLACK) {
      row.push(card);
    } else {
      rows.push([card]);
    }
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x));
}

// skills/canvas/text.ts
var EXCERPT = 140;
var HOW = [
  "You and the person think here in space, on one canvas.",
  "- A card holds one idea. Give it a title that can stand alone.",
  "- Cards that stand close form a group. Put a card near the one it belongs with, and start a new group for a new line of thought.",
  "- A link says how one card bears on another: so, because, but, example of.",
  "- Where the person put a card is part of what they mean. Move or rewrite their cards only when they ask."
].join(`
`);
function tellCanvas(view) {
  const facts = canvasFacts(view.facts);
  if (facts.missing) {
    return [{ key: "missing", text: `There is no card at ${facts.missing}. The map of the cards is at /` }];
  }
  const card = facts.cards.find((one) => one.id === facts.card);
  return card ? tellCard(facts, card) : tellMap(facts);
}
function tellMap(facts) {
  const parts = [
    {
      key: "about",
      text: facts.about ? `This canvas explores: ${facts.about}` : "This canvas has no question yet. Ask the person what it should explore, then say it.",
      actions: ["about"]
    },
    { key: "how", text: HOW, actions: ["add"] }
  ];
  if (facts.cards.length === 0) {
    return [...parts, { key: "empty", text: "There is no card yet." }];
  }
  const byId = new Map(facts.cards.map((card) => [card.id, card]));
  const groups = facts.groups.map((ids) => ids.map((id) => byId.get(id)));
  const alone = groups.filter((group) => group.length === 1).map((group) => group[0]);
  for (const group of groups.filter((one) => one.length > 1)) {
    parts.push({ key: `group ${firstOf(group)}`, text: `A group of ${group.length}, row by row: ${rowsIn(group)}` });
    parts.push(...group.map((card) => cardOnMap(facts, card)));
  }
  if (alone.length > 0) {
    parts.push({ key: "alone", text: `On ${alone.length === 1 ? "its" : "their"} own: ${alone.map((card) => card.id).join(", ")}` });
    parts.push(...alone.map((card) => cardOnMap(facts, card)));
  }
  return [...parts, { key: "change", text: "To change what is there:", actions: ["write", "move", "remove", "link", "unlink"] }];
}
function tellCard(facts, card) {
  const byId = new Map(facts.cards.map((one) => [one.id, one]));
  const group = (facts.groups.find((ids) => ids.includes(card.id)) ?? []).map((id) => byId.get(id));
  const links = [
    ...facts.links.filter((link) => link.from === card.id).map((link) => `→ ${link.to} ${byId.get(link.to)?.title ?? ""}${said(link.label)}`),
    ...facts.links.filter((link) => link.to === card.id).map((link) => `← ${link.from} ${byId.get(link.from)?.title ?? ""}${said(link.label)}`)
  ];
  return [
    { key: `card ${card.id}`, text: `${card.id} ${card.title}
${card.text || "It has no text."}` },
    {
      key: "where",
      text: `${group.length > 1 ? `It stands in a group of ${group.length}, row by row: ${rowsIn(group)}` : "It stands on its own."}
Its place: x ${card.x}, y ${card.y}.`
    },
    { key: "links", text: links.length > 0 ? links.join(`
`) : "No link touches it." },
    { key: "change", text: `To change it, use id=${card.id}:`, actions: ["write", "move", "remove", "link", "unlink"] }
  ];
}
function cardOnMap(facts, card) {
  const lines = [`${card.id} ${card.title}`];
  const text = card.text.replace(/\s+/g, " ");
  const links = [
    ...facts.links.filter((link) => link.from === card.id).map((link) => `→ ${link.to}${said(link.label)}`),
    ...facts.links.filter((link) => link.to === card.id).map((link) => `← ${link.from}${said(link.label)}`)
  ];
  if (text.length > EXCERPT) {
    lines.push(`   ${text.slice(0, EXCERPT).trimEnd()}… (all of it: /card/${card.id})`);
  } else if (text) {
    lines.push(`   ${text}`);
  }
  if (links.length > 0) {
    lines.push(`   ${links.join(" · ")}`);
  }
  return { key: `card ${card.id}`, text: lines.join(`
`) };
}
var said = (label) => label ? ` (${label})` : "";
var rowsIn = (group) => rowsOf(group).map((row) => row.map((card) => card.id).join(" ")).join(" / ");
var firstOf = (group) => [...group].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))[0].id;

// skills/canvas/blueprint.ts
var MAX_ABOUT = 200;
var MAX_TITLE = 80;
var MAX_TEXT = 2000;
var MAX_LABEL = 40;
var MAX_CARDS = 200;
var GRID = 20;
var GAP = 60;
var CLOSE = 80;
var APART = 200;
var WIDER = 1.6;
var HEAD = 44;
var LINE = 18;
var FOOT = 12;
var CHARS_PER_LINE = 34;
var MAX_LINES = 6;
function heightOf(text) {
  if (text === "") {
    return HEAD;
  }
  const lines = text.split(`
`).reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0);
  return HEAD + Math.min(lines, MAX_LINES) * LINE + FOOT;
}
function factOf(card) {
  return { ...card, h: heightOf(card.text) };
}
function spaceBetween(a, b) {
  const across = Math.max(a.x, b.x) - Math.min(a.x, b.x) - CARD_WIDTH;
  const down = a.y < b.y ? b.y - (a.y + a.h) : a.y - (b.y + b.h);
  return Math.max(across, down);
}
function groupsOf(cards) {
  const group = new Map(cards.map((card) => [card.id, card.id]));
  const find = (id) => {
    let root = id;
    while (group.get(root) !== root) {
      root = group.get(root);
    }
    return root;
  };
  for (let i = 0;i < cards.length; i += 1) {
    for (let j = i + 1;j < cards.length; j += 1) {
      if (spaceBetween(cards[i], cards[j]) <= CLOSE) {
        group.set(find(cards[i].id), find(cards[j].id));
      }
    }
  }
  const members = new Map;
  for (const card of cards) {
    const root = find(card.id);
    members.set(root, [...members.get(root) ?? [], card]);
  }
  return [...members.values()].map((cardsOfGroup) => rowsOf(cardsOfGroup).flat()).sort((a, b) => topOf(a) - topOf(b) || leftOf(a) - leftOf(b));
}
var topOf = (cards) => Math.min(...cards.map((card) => card.y));
var leftOf = (cards) => Math.min(...cards.map((card) => card.x));
var snap = (n) => Math.round(n / GRID) * GRID + 0;
var beside = (side, id) => side === "right" || side === "left" ? `${side} of ${id}` : `${side} ${id}`;
function isFree(spot, others) {
  return others.every((other) => spaceBetween(spot, other) >= GRID);
}
function placeBeside(anchor, side, h, others) {
  const spot = {
    x: side === "right" ? anchor.x + CARD_WIDTH + GAP : side === "left" ? anchor.x - CARD_WIDTH - GAP : anchor.x,
    y: side === "below" ? Math.ceil((anchor.y + anchor.h + GAP) / GRID) * GRID : side === "above" ? Math.floor((anchor.y - h - GAP) / GRID) * GRID : anchor.y,
    h
  };
  const sideways = side === "below" || side === "above";
  while (!isFree(spot, others)) {
    if (sideways) {
      spot.x += GRID;
    } else {
      spot.y += GRID;
    }
  }
  return { x: spot.x, y: spot.y };
}
function placeApart(h, others) {
  if (others.length === 0) {
    return { x: 0, y: 0 };
  }
  const upTo = (n) => Math.ceil(n / GRID) * GRID;
  const left = leftOf(others);
  const top = topOf(others);
  const under = upTo(Math.max(...others.map((card) => card.y + card.h)) + APART);
  let best = { x: left, y: under, far: under - top };
  for (const y of new Set(groupsOf(others).map(topOf))) {
    const inRow = others.filter((card) => card.y < y + h + APART && card.y + card.h > y - APART);
    const x = upTo(Math.max(...inRow.map((card) => card.x + CARD_WIDTH)) + APART);
    const far = Math.max((x - left) / WIDER, y - top);
    if (far < best.far) {
      best = { x, y, far };
    }
  }
  return { x: best.x, y: best.y };
}
var where = "near= puts it beside that card and into its group (side= right, below, left or above; right if left out)";
var ABOUT = {
  name: "about",
  description: "Say which question this canvas explores",
  params: { text: { type: "string", required: true } }
};
var ADD = {
  name: "add",
  description: `Add a card. ${where}. Without near= it starts a new group`,
  params: {
    title: { type: "string", required: true },
    text: { type: "string" },
    near: { type: "string", description: "a card's id" },
    side: { type: "string" },
    x: { type: "number" },
    y: { type: "number" }
  }
};
var WRITE = {
  name: "write",
  description: "Change a card's title, its text, or both",
  params: { id: { type: "string", required: true }, title: { type: "string" }, text: { type: "string" } }
};
var MOVE = {
  name: "move",
  description: `Move a card. ${where}`,
  params: {
    id: { type: "string", required: true },
    near: { type: "string", description: "a card's id" },
    side: { type: "string" },
    x: { type: "number" },
    y: { type: "number" }
  }
};
var REMOVE = {
  name: "remove",
  description: "Remove a card and its links",
  params: { id: { type: "string", required: true } }
};
var LINK = {
  name: "link",
  description: "Say how one card bears on another, or change what an existing link says",
  params: {
    from: { type: "string", required: true },
    to: { type: "string", required: true },
    label: { type: "string", description: "a few words, such as: so, because, but, example of" }
  }
};
var UNLINK = {
  name: "unlink",
  description: "Remove the link from one card to another",
  params: { from: { type: "string", required: true }, to: { type: "string", required: true } }
};
function onCards(state) {
  return [
    ...state.cards.length > 0 ? [WRITE, MOVE, REMOVE] : [],
    ...state.cards.length > 1 ? [LINK] : [],
    ...state.links.length > 0 ? [UNLINK] : []
  ];
}
function offered(state) {
  return [ABOUT, ...state.cards.length < MAX_CARDS ? [ADD] : [], ...onCards(state)];
}
function view(state, route) {
  const cards = state.cards.map(factOf);
  const groups = groupsOf(cards);
  const facts = {
    about: state.about,
    cards: groups.flat(),
    links: state.links,
    groups: groups.map((group) => group.map((card) => card.id))
  };
  const canvasTitle = state.about || "A canvas without a question";
  if (route === "/") {
    return { route, title: canvasTitle, facts: { ...facts }, actions: offered(state) };
  }
  const id = route.startsWith("/card/") ? route.slice("/card/".length) : "";
  const card = cards.find((one) => one.id === id);
  if (!card) {
    return { route, title: canvasTitle, facts: { ...facts, missing: route }, actions: [], links: ["/"] };
  }
  return { route, title: card.title, facts: { ...facts, card: card.id }, actions: onCards(state), links: ["/"] };
}
var refuse = (reason) => ({ ok: false, status: 422, reason });
function reader(payload, state) {
  const given = typeof payload === "object" && payload !== null ? payload : {};
  const gaps = [];
  const ids = () => state.cards.length > 0 ? state.cards.map((card) => card.id).join(", ") : "there is no card";
  const text = (key, max, need) => {
    const value = given[key];
    if (value === undefined || value === null) {
      if (need === "required") {
        gaps.push(`${key}= is missing`);
      }
      return;
    }
    const said = String(value).trim();
    if (said === "" && need !== "may be empty") {
      gaps.push(`${key}= is empty`);
    } else if (said.length > max) {
      gaps.push(`${key}= has ${said.length} characters, and at most ${max} fit`);
    }
    return said;
  };
  const card = (key, need) => {
    const value = given[key];
    if (value === undefined || value === null) {
      if (need === "required") {
        gaps.push(`${key}= is missing (a card's id: ${ids()})`);
      }
      return;
    }
    const found = state.cards.find((one) => one.id === String(value));
    if (!found) {
      gaps.push(`${key}=${String(value)} is no card (${ids()})`);
    }
    return found;
  };
  const number = (key) => {
    const value = given[key];
    if (value === undefined || value === null) {
      return;
    }
    const n = typeof value === "number" ? value : Number(String(value).trim() || "x");
    if (!Number.isFinite(n)) {
      gaps.push(`${key}=${String(value)} is not a number`);
      return;
    }
    return snap(n);
  };
  const place = () => {
    const x = number("x");
    const y = number("y");
    const near = card("near", "optional");
    const side = given.side === undefined || given.side === null ? "right" : String(given.side);
    if (given.x === undefined !== (given.y === undefined)) {
      gaps.push("x= and y= go together");
    }
    if (given.x !== undefined && given.near !== undefined) {
      gaps.push("give near= or x= and y=, not both");
    }
    if (!SIDES.includes(side)) {
      gaps.push(`side=${side} is not one of ${SIDES.join(", ")}`);
    }
    if (given.side !== undefined && given.near === undefined) {
      gaps.push("side= needs near=");
    }
    return { ...x !== undefined && y !== undefined ? { at: { x, y } } : {}, ...near ? { near } : {}, side };
  };
  return { given, gaps, text, card, place };
}
function act(state, action, payload) {
  const read = reader(payload, state);
  const refusal = () => read.gaps.length > 0 ? refuse(`${action}: ${read.gaps.join("; ")}`) : null;
  const others = (except) => state.cards.filter((card) => card.id !== except).map(factOf);
  if (!offered(state).some((one) => one.name === action)) {
    const names = offered(state).map((one) => one.name).join(", ");
    return refuse(`"${action}" cannot be done now. What can: ${names}`);
  }
  switch (action) {
    case "about": {
      const text = read.text("text", MAX_ABOUT, "required");
      if (refusal()) {
        return refusal();
      }
      state.about = text;
      return { ok: true, summary: `the canvas explores: ${text}` };
    }
    case "add": {
      const title = read.text("title", MAX_TITLE, "required");
      const text = read.text("text", MAX_TEXT, "may be empty") ?? "";
      const place = read.place();
      if (refusal()) {
        return refusal();
      }
      const h = heightOf(text);
      const spot = place.at ?? (place.near ? placeBeside(factOf(place.near), place.side, h, others()) : placeApart(h, others()));
      const id = `c${state.nextCard}`;
      state.nextCard += 1;
      state.cards.push({ id, title, text, ...spot });
      return { ok: true, summary: place.near ? `added ${id} ${beside(place.side, place.near.id)}` : place.at ? `added ${id}` : `added ${id} as a new group` };
    }
    case "write": {
      const card = read.card("id", "required");
      const title = read.text("title", MAX_TITLE, "optional");
      const text = read.text("text", MAX_TEXT, "may be empty");
      if (title === undefined && text === undefined) {
        read.gaps.push("give title=, text=, or both");
      }
      if (refusal()) {
        return refusal();
      }
      card.title = title ?? card.title;
      card.text = text ?? card.text;
      return { ok: true, summary: `wrote ${card.id}` };
    }
    case "move": {
      const card = read.card("id", "required");
      const place = read.place();
      if (!place.at && !place.near && read.given.near === undefined) {
        read.gaps.push("say where: near= (with side=) or x= and y=");
      }
      if (card && place.near?.id === card.id) {
        read.gaps.push("a card cannot stand near itself");
      }
      if (refusal()) {
        return refusal();
      }
      const spot = place.at ?? placeBeside(factOf(place.near), place.side, heightOf(card.text), others(card.id));
      card.x = spot.x;
      card.y = spot.y;
      return { ok: true, summary: place.near ? `moved ${card.id} ${beside(place.side, place.near.id)}` : `moved ${card.id}` };
    }
    case "remove": {
      const card = read.card("id", "required");
      if (refusal()) {
        return refusal();
      }
      const gone = state.links.filter((link) => link.from === card.id || link.to === card.id).length;
      state.cards = state.cards.filter((one) => one.id !== card.id);
      state.links = state.links.filter((link) => link.from !== card.id && link.to !== card.id);
      return { ok: true, summary: gone > 0 ? `removed ${card.id} and ${gone} of its links` : `removed ${card.id}` };
    }
    case "link": {
      const from = read.card("from", "required");
      const to = read.card("to", "required");
      const label = read.text("label", MAX_LABEL, "may be empty") ?? "";
      if (from && to && from.id === to.id) {
        read.gaps.push("a card cannot link to itself");
      }
      if (refusal()) {
        return refusal();
      }
      const link = state.links.find((one) => one.from === from.id && one.to === to.id);
      if (link) {
        link.label = label;
      } else {
        state.links.push({ from: from.id, to: to.id, label });
      }
      return { ok: true, summary: `${from.id} → ${to.id}${label ? ` (${label})` : ""}` };
    }
    case "unlink": {
      const from = read.card("from", "required");
      const to = read.card("to", "required");
      if (from && to && !state.links.some((link) => link.from === from.id && link.to === to.id)) {
        const leaving = state.links.filter((link) => link.from === from.id).map((link) => link.to);
        read.gaps.push(`there is no link from ${from.id} to ${to.id} (${from.id} links to: ${leaving.join(", ") || "nothing"})`);
      }
      if (refusal()) {
        return refusal();
      }
      state.links = state.links.filter((link) => !(link.from === from.id && link.to === to.id));
      return { ok: true, summary: `removed the link ${from.id} → ${to.id}` };
    }
    default:
      return refuse(`"${action}" is not an action of a canvas`);
  }
}
var FORM = "canvas/1";
function boot(found) {
  if (!found) {
    return { about: "", cards: [], links: [], nextCard: 1 };
  }
  if (found.form !== FORM && found.form !== "") {
    throw new Error(`this state has the form ${found.form}, and this canvas reads only ${FORM}`);
  }
  const state = found.body;
  if (!state || typeof state.about !== "string" || !Array.isArray(state.cards) || !Array.isArray(state.links) || typeof state.nextCard !== "number") {
    throw new Error("this state is not a canvas: it needs about, cards, links and nextCard");
  }
  return state;
}
var createCanvas = () => defineBlueprint({
  form: FORM,
  about: {
    name: "canvas",
    description: "Make one to draft and explore an idea in space: cards, groups of cards, and links between them",
    version: "0.1.0"
  },
  boot,
  view,
  text: tellCanvas,
  act
});
if (typeof window !== "undefined") {
  registerBaba(createCanvas());
}
export {
  createCanvas
};
