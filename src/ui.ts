// SPDX-License-Identifier: GPL-3.0-only
import { initEngine } from "./engine.js";
import type {
  Advice,
  GameState,
  LogEntry,
  Move,
  RatingRow,
  Snapshot,
} from "./types.js";
import {
  act,
  botSeat,
  chance,
  chooseBot,
  conventionSlot,
  evaluate,
  game,
  label,
  levels,
  livePlan,
  matchesCode,
  memoryAdvice,
  moves,
  next,
  over,
  playable,
  rank,
  recommendedRow,
  relayCue,
  ruleOptions,
  score,
  seatGuidelines,
  selectBotMove,
  sharedExplanation,
  snapshot,
  start as resetDeal,
  suit,
  suits,
  validRelay,
  who,
} from "./core.js";
import {
  best,
  clearReviewSearch,
  describe,
  drawBudget,
  eventMarker,
  latestMoveInspector,
  moveLog,
  oddsText,
  pileView,
  rankPair,
  reviewLessons,
  scoreBreakdown,
  selectionHint,
} from "./review.js";
import {
  cardRow,
  dealGuide,
  discardGuide,
  pip,
  scaleLegend,
  shade,
} from "./table.js";
function advance() {
  if (over(game.s)) {
    finish();
    return;
  }
  if (!botSeat(game.s.p)) {
    game.curtain = game.local;
    render();
    if (game.curtain) {
      document.querySelector<HTMLButtonElement>('[data-click="show-table"]')
        ?.focus();
    } else document.getElementById("your-move")?.focus();
    return;
  }
  render();
  if (game.rules.human && game.botLevel === "best") {
    const state = game.s;
    setTimeout(() => {
      if (!game.ended && game.s === state) {
        act(chooseBot());
        advance();
      }
    }, 80);
    return;
  }
  const rows = evaluate().rows;
  requestRatings(rows, snapshot(), () => {
    const a = selectBotMove(rows);
    act(a);
    advance();
  });
}
function setReview(i: number) {
  game.review = i;
  render();
  document.getElementById("decision")?.focus();
}
function turn(a: Move, advice: Advice | null = null) {
  selectedCard = null;
  previewOrigin = "";
  game.pending = null;
  game.curtain = false;
  act(a, advice);
  advance();
}
function selectMemoryMove() {
  const { a, reason } = memoryAdvice();
  propose(a, ["Human suggestion", reason]);
}
let worker: Worker | null = null;
let activeRows: RatingRow[] | null = null;
function stopRatings(): void {
  worker?.terminate();
  worker = null;
  activeRows = null;
}
function requestRatings(
  rows: RatingRow[],
  context: Snapshot,
  onReady: () => void = render,
): void {
  if (rows[0].literalRated) {
    if (onReady !== render) {
      onReady();
    }
    return;
  }
  if (activeRows === rows && onReady === render) {
    return;
  }
  stopRatings();
  const current = new Worker(new URL("./worker.js", import.meta.url), {
    type: "module",
  });
  worker = current;
  activeRows = rows;
  current.onmessage = ({ data }: MessageEvent<RatingRow[]>) => {
    if (current !== worker) {
      return;
    }
    data.forEach((result, i) => Object.assign(rows[i], result));
    stopRatings();
    onReady();
  };
  current.onerror = () => {
    if (current !== worker) {
      return;
    }
    rows.forEach((row) => {
      row.error = true;
    });
    stopRatings();
    onReady();
  };
  current.postMessage(context);
}
function beliefs() {
  return evaluate().own.map((row) => row.flatMap((v, c) => v > 0 ? [c] : []));
}
function coach(a: Move): Advice {
  const [type, x, p] = a;
  if (game.rules.coded && p !== undefined) {
    return ["Shared information clue", sharedExplanation(livePlan())];
  }
  const cue = game.useSignal ? relayCue(a, game.s) : null;
  if (cue) {
    return [
      validRelay(cue, game.s) ? "Two-play relay" : "Broken relay",
      "The clue asks " + who(cue.first) + " to play slot " + (cue.lead + 1) +
      ", then " + who(cue.p) + " to play slot " + (cue.tail + 1) + ". " +
      (validRelay(cue, game.s)
        ? "Both plays score in that order."
        : "Recheck both ranks against the shared stacks."),
    ];
  }
  if (type === "discard") {
    const evaluation = evaluate(),
      row = evaluation.rows.find((r) => r.a[0] === type && r.a[1] === x);
    const warning = row
      ?.[game.useSignal ? "focusRestriction" : "literalRestriction"];
    if (warning) {
      return [
        "Discard warning",
        warning + " Estimated last-copy risk: " +
        (100 * evaluation.risk[x].prob).toFixed(1) + "%.",
      ];
    }
  }
  if (game.useSignal && game.rules.fives) {
    const row = evaluate().rows.find((r) =>
      r.a[0] === type && r.a[1] === x && r.a[2] === p
    );
    if (row?.focusRestriction?.startsWith("A teammate holds")) {
      return [
        "Five needs protection",
        "A teammate may discard an unmarked five. A save clue can protect it.",
      ];
    }
    if (
      type === "discard" && row?.focusRestriction?.startsWith("Another slot")
    ) {
      return [
        "Avoidable five risk",
        "Another discard puts the five at less risk.",
      ];
    }
  }
  if (game.useSignal && type === "play" && x === game.lastSignal) {
    return [
      "Play requested",
      "Your teammate signalled this card to play now.",
    ];
  }
  if (game.useSignal && game.rules.risk && type === "play" && game.s.f >= 2) {
    const odds = chance(evaluate().own[x], (c) => playable(game.s, c));
    if (odds >= .8 && odds < 1 - 1e-10) {
      return [
        "Calculated play",
        "The chance of scoring meets the table’s 80% threshold. A miss costs one fuse.",
      ];
    }
  }
  if (
    game.useSignal && type === "discard" && game.rules.fives &&
    game.notes[game.s.p][x][1] === 5 && evaluate().risk[x].max
  ) {
    return [
      "Protected by the table",
      "This marked five can still score. Keep it.",
    ];
  }
  if (game.useSignal && (type === "rank" || type === "color")) {
    const target = conventionSlot(a, game.s);
    if (target >= 0) {
      const matches = game.s.h[p].filter((c) =>
        (type === "rank" ? rank(c) : suit(c)) === x
      ).length;
      const meaning = matches > 1
        ? "The rightmost of " + matches + " matches is slot " + (target + 1) +
          ". The other matches keep the clue for later."
        : "The clue singles out slot " + (target + 1) + ".";
      return playable(game.s, game.s.h[p][target])
        ? [
          "Play clue",
          meaning + " Your teammate can score on their next turn.",
        ]
        : [
          "Misleading play clue",
          "The signalled card would miss and cost a fuse.",
        ];
    }
    if (type === "rank" && x === 5 && game.rules.fives) {
      return [
        "Save clue",
        "Each colour has one five. This clue marks the fives to keep.",
      ];
    }
  }
  const hands = beliefs(),
    fits = (c: number) => playable(game.s, c),
    sure = hands.map((opts) => opts.every(fits)),
    someSafe = sure.includes(true);
  if (game.s.last === 1 && someSafe && (type !== "play" || !sure[x])) {
    return [
      "Suboptimal for the final turn",
      "A different play guarantees a point on this last turn.",
    ];
  }
  if (type === "play") {
    if (sure[x]) {
      return [
        "Guaranteed point",
        "Every card this slot could hold fits a stack.",
      ];
    }
    if (!hands[x].some(fits)) {
      return [
        "Avoidable fuse loss",
        "This card cannot fit any stack now.",
      ];
    }
    if (someSafe) {
      return [
        "Avoidable risk",
        "Another card in your hand is certain to score.",
      ];
    }
    if (game.s.last === 1 && game.s.f > 1) {
      return [
        "Final scoring chance",
        "On the final turn, a spare fuse lets you try for one more point.",
      ];
    }
    return [
      "Uncertain play",
      "This card could miss. A clue may identify a safe play.",
    ];
  }
  if (type === "discard") {
    const r = evaluate().risk[x];
    return r.max
      ? [
        "Copy at risk",
        "This might be a last copy. Losing it can block higher ranks too.",
      ]
      : [
        "Copy-safe discard",
        "Every possible card here is spare, played or blocked.",
      ];
  }
  if (p === undefined) {
    throw Error("Clues require a recipient");
  }
  const prop = type === "rank" ? rank : suit;
  const informative = game.s.h[p].some((c, i) =>
    game.possible[p][i].some((v) => (prop(v) === x) !== (prop(c) === x))
  );
  if (!informative) {
    return [
      "Repeated information",
      "The recipient already knows which cards match.",
    ];
  }
  return [
    "Informative clue",
    "Your teammate learns which cards match.",
  ];
}
function autoPick() {
  rememberPreviewOrigin();
  if (
    game.autoPicking || game.pending || game.ended || botSeat(game.s.p) ||
    game.curtain
  ) {
    return;
  }
  const rows = evaluate().rows,
    state = game.s,
    key = game.useSignal ? "focus" : "literal";
  game.autoPicking = true;
  game.pickError = false;
  render();
  requestRatings(rows, snapshot(), () => {
    if (state !== game.s || game.ended || !game.autoPicking) {
      return;
    }
    game.autoPicking = false;
    const leaders = rows.filter((r) => r[`${key}Rank`] === 1);
    if (!leaders.length) {
      game.pickError = true;
      render();
      return;
    }
    const row = recommendedRow(rows), a = row.a, explanation = coach(a);
    const reason = explanation[1];
    game.pending = {
      a,
      advice: ["Computer suggestion", reason],
      row,
    };
    render();
    document.getElementById("coaching")?.focus();
  });
}
function propose(a: Move, advice: Advice = coach(a)): void {
  rememberPreviewOrigin();
  const { rows } = evaluate();
  const row = rows.find((candidate) => candidate.a.join() === a.join());
  if (!row) {
    return;
  }
  game.pending = { a, advice, row };
  requestRatings(rows, snapshot());
  render();
  document.getElementById("coaching")?.focus();
}
function finish() {
  stopRatings();
  selectedCard = null;
  game.pending = null;
  game.ended = true;
  game.review = game.log.length ? 0 : null;
  clearReviewSearch();
  render();
}
function setStrategyMode(value: "human" | "algorithm" | "custom") {
  if (game.log.length || game.ended) {
    return;
  }
  stopRatings();
  selectedCard = null;
  game.strategyMode = value;
  game.customGuidelines = value === "custom";
  game.rules = seatGuidelines(game.players);
  game.useSignal = true;
  game.cached = null;
  game.pending = null;
  game.autoPicking = false;
  game.pickError = false;
  render();
}
function strategyPanel(): string {
  if (game.ended) return "";
  const title = game.strategyMode === "human"
    ? "Human table"
    : game.strategyMode === "algorithm"
    ? "Algorithmic table"
    : "Custom table";
  const rule = game.rules.human
    ? "A colour clue to the next player means “play the rightmost match.” Every other clue gives information."
    : game.rules.coded
    ? "One clue narrows a card in every teammate’s hand. The tutor shows which clues fit the code."
    : game.strategyMode === "algorithm"
    ? "Direct play clues guide the next player. The computer compares the expected score of each move."
    : "Clues follow the agreements in Table settings.";
  return "<p><strong>" + title + "</strong> · " + rule + "</p>";
}
function strategyOptions(): string {
  const locked = game.log.length > 0 || game.ended;
  const modes = [["human", "Human table"], ["algorithm", "Algorithmic table"], [
    "custom",
    "Custom agreements",
  ]];
  const selector = '<label>Strategy <select id="strategy-mode" ' +
    (locked ? "disabled " : "") + 'data-change="change-strategy">' +
    modes.map(([id, title]) =>
      '<option value="' + id + '" ' +
      (id === game.strategyMode ? "selected" : "") + ">" + title + "</option>"
    ).join("") +
    "</select></label>";
  return '<details class="panel" id="strategy-options"><summary>Table settings</summary>' +
    selector + strategyPanel() +
    (game.rules.human && !game.ended && !game.pending
      ? '<button id="compare-score" class="btn" data-click="score-move">Compare by score</button>'
      : "") +
    (locked ? "<p>Choose a strategy before the first move.</p>" : "") +
    guidelines() + tableSettings() + "</details>";
}
function guidelines() {
  const fixed = game.log.length > 0 || game.ended;
  if (game.strategyMode !== "custom") {
    return '<details class="panel"><summary>Bot strength</summary><label>Policy <select ' +
      (fixed ? "disabled " : "") + ' data-change="bot-strength">' +
      Object.entries(levels).map(([v, t]) =>
        '<option value="' + v + '" ' + (game.botLevel === v ? "selected" : "") +
        ">" +
        (v === "best" && game.rules.human ? "Follow the human table rule" : t) +
        "</option>"
      ).join("") + "</select></label></details>";
  }
  return '<details class="panel guide" ' +
    (!fixed && !game.pending ? "open" : "") +
    "><summary>Table guidelines <small>· " +
    ruleOptions.filter(([k]) => game.rules[k]).length +
    ' active</small></summary><p class="caption">' +
    (fixed
      ? "Agreed for this game."
      : "Choose rules before the first move. Clear all for literal clues.") +
    '</p><div class="rulegrid">' +
    ruleOptions.map(([key, title, desc]) =>
      '<label><input type="checkbox" id="rule-' + key + '" ' +
      (game.rules[key] ? "checked " : "") + (fixed ? "disabled " : "") +
      ' data-change="table-rule"><span><b>' + title + "</b><small>" + desc +
      "</small></span></label>"
    ).join("") + '</div><label class="strength">Bot strength <select ' +
    (fixed ? "disabled" : "") + ' data-change="bot-strength">' +
    Object.entries(levels).map(([v, t]) =>
      '<option value="' + v + '" ' + (game.botLevel === v ? "selected" : "") +
      ">" + t + "</option>"
    ).join("") +
    "</select></label><small>Practice bots can choose a lower-rated move within the selected points margin.</small></details>";
}
function changeRule(input: HTMLInputElement) {
  if (game.log.length || game.ended) {
    return;
  }
  game.customGuidelines = true;
  const key = input.id.slice(5);
  if (key === "coded" && input.checked) {
    for (const k of ["single", "newest", "relay", "fives"]) {
      game.rules[k] = false;
    }
  }
  if (["single", "newest", "relay", "fives"].includes(key) && input.checked) {
    game.rules.coded = false;
  }
  selectedCard = null;
  game.rules[key] = input.checked;
  game.useSignal = Object.values(game.rules).some(Boolean);
  stopRatings();
  game.autoPicking = false;
  game.pickError = false;
  game.cached = null;
  game.pending = null;
  render();
  document.getElementById(input.id)?.focus();
}
type SelectedCard = { seat: number; slot: number };
let selectedCard: SelectedCard | null = null;
let previewOrigin = "";
let historyWorker: Worker | null = null;
let historyEntry: LogEntry | null = null;

function stopHistoryRatings(): void {
  historyWorker?.terminate();
  historyWorker = null;
  historyEntry = null;
}

function loadHistoryOdds(entry: LogEntry): void {
  if (
    entry.rows[0].focusRated || entry.rows[0].error || historyEntry === entry
  ) return;
  stopHistoryRatings();
  const current = new Worker(new URL("./worker.js", import.meta.url), {
    type: "module",
  });
  historyEntry = entry;
  historyWorker = current;
  current.onmessage = ({ data }: MessageEvent<RatingRow[]>) => {
    if (historyWorker !== current) return;
    data.forEach((row, i) => Object.assign(entry.rows[i], row));
    stopHistoryRatings();
    render();
  };
  current.onerror = () => {
    if (historyWorker !== current) return;
    entry.rows.forEach((row) => {
      row.error = true;
    });
    stopHistoryRatings();
    render();
  };
  current.postMessage(entry.context);
}

function cardId(card: SelectedCard): string {
  return "hand-" + card.seat + "-slot-" + card.slot;
}
function cancelCard(): void {
  const previous = selectedCard;
  selectedCard = null;
  render();
  if (previous) document.getElementById(cardId(previous))?.focus();
}
function rememberPreviewOrigin(): void {
  const active = document.activeElement;
  previewOrigin = selectedCard
    ? cardId(selectedCard)
    : active instanceof HTMLElement
    ? active.id
    : "";
}
function backFromPreview(): void {
  game.pending = null;
  render();
  (document.getElementById(previewOrigin) ||
    document.getElementById("your-move"))?.focus();
}
function suggestion(): string {
  if (game.pending || game.autoPicking) return "";
  return '<button id="suggest-move" class="btn" data-click="' +
    (game.rules.human ? "human-move" : "score-move") +
    '">Suggest a move</button>' +
    (game.pickError
      ? '<p role="alert">Scores are unavailable. Choose a card or try again.</p>'
      : "");
}
function cardActions(b: GameState, card: SelectedCard): string {
  const { seat, slot } = card;
  const own = seat === b.p;
  const title = own
    ? "Your slot " + (slot + 1)
    : "Clue " + who(seat) + " · slot " + (slot + 1);
  let choices: string;
  if (own) {
    choices = '<button class="btn" data-click="play-card">Play</button>' +
      '<button class="btn" data-click="discard-card" ' +
      (b.k === 8 ? 'disabled aria-describedby="discard-reason"' : "") +
      ">Discard</button>" +
      (b.k === 8 ? '<small id="discard-reason">Clues are full.</small>' : "");
  } else {
    const face = b.h[seat][slot];
    const plan = game.rules.coded ? livePlan() : null;
    choices = moves(b).filter((a) =>
      a.length === 3 && a[2] === seat &&
      (a[0] === "rank" ? rank(face) : suit(face)) === a[1] &&
      (!plan || matchesCode(a, plan))
    ).map((a) => {
      const [kind, value] = a;
      const touched = b.h[seat].flatMap((c, i) =>
        (kind === "rank" ? rank(c) : suit(c)) === value ? [i + 1] : []
      );
      return '<button class="btn" data-click="choose-clue" data-type="' + kind +
        '" data-value="' + value + '" data-recipient="' + seat + '">Clue ' +
        (kind === "rank" ? value : suits[value]) +
        "<small>Touches " + (touched.length === 1 ? "slot " : "slots ") +
        touched.join(", ") + "</small></button>";
    }).join("");
    if (!choices) {
      choices = "<small>" + (!b.k ? "No clue tokens left." : plan
        ? "The table code calls for a " +
          (plan.type === "rank" ? "number" : "colour") + " clue to " +
          who(plan.recipient) + "."
        : "No clue available.") +
        "</small>";
    }
  }
  return '<section class="card-actions" aria-labelledby="card-actions-title"><h3 id="card-actions-title" tabindex="-1">' +
    title +
    '</h3><div class="buttons card-action-buttons">' + choices +
    '<button class="btn" data-click="cancel-card">Cancel</button></div></section>';
}
function preview(b: GameState): string {
  if (game.pending) {
    const row = game.pending.row, key = game.useSignal ? "focus" : "literal";
    const hint = selectionHint(row, key);
    const odds = oddsText(row, key);
    const why = game.pending.advice[0] === "Human suggestion" ||
        game.pending.advice[0] === "Computer suggestion"
      ? "<p><b>Why this move</b> · " + game.pending.advice[1] + "</p>"
      : "";
    const selected = game.pending.a;
    const recipient = selected.length === 3 ? selected[2] : null;
    const matched = recipient === null
      ? ""
      : b.h[recipient].flatMap((c, i) =>
        (selected[0] === "rank" ? rank(c) : suit(c)) === selected[1]
          ? [i + 1]
          : []
      ).join(", ");
    return '<section class="panel coaching" id="coaching" tabindex="-1" aria-labelledby="coaching-title"><h2 id="coaching-title">' +
      label(b, selected, false) + "</h2>" +
      (matched
        ? "<small>Touches " + (matched.includes(",") ? "slots " : "slot ") +
          matched + "</small>"
        : "") +
      (hint ? '<p class="move-hint" role="status">' + hint + "</p>" : "") +
      '<div class="buttons move-preview-actions"><button class="btn primary" data-click="confirm-move">Confirm move</button><button class="btn" data-click="cancel-preview">Go back</button></div>' +
      '<details class="move-odds"><summary>Odds and rankings</summary><p>' +
      odds + "</p>" + why +
      rankPair(row, evaluate().rows, false, key) +
      "</details></section>";
  }
  return "";
}

function tableSettings() {
  const botCount = game.players - game.humanCount,
    people = game.humanCount + " human" + (game.humanCount === 1 ? "" : "s") +
      " and " + botCount + " bot" + (botCount === 1 ? "" : "s");
  return '<details id="table-setup" class="panel"><summary>Players and new deal · ' +
    people +
    '</summary><p>People share this device. Bots fill the other seats.</p><div class="setup"><label>Total players<select id="players" data-change="seat-count">' +
    [2, 3, 4, 5].map((n) => opt(n, game.players)).join("") +
    '</select></label><label>Human players<select id="humans">' +
    Array.from({ length: game.players }, (_, i) => opt(i + 1, game.humanCount))
      .join("") +
    '</select></label><button class="btn" data-click="deal">Deal new game</button></div></details>';
}
function humanOptions(n: number) {
  const el = selectElement("humans"), v = Math.min(n, +el.value);
  el.innerHTML = Array.from({ length: n }, (_, i) => opt(i + 1, v)).join("");
}
function render() {
  const root = tableRoot(),
    e = game.ended && game.review !== null ? game.log[game.review] : null,
    b = e ? e.s : game.s,
    view = b.p,
    ctx = e ? e.context : {
      possible: game.possible,
      discards: game.discards,
      lastSignal: game.lastSignal,
      relayTail: game.relayTail,
    };
  const oldContext = root.dataset?.context,
    context = [
      game.round,
      game.log.length,
      game.review,
      game.ended,
      game.curtain,
      game.strategyMode,
    ].join("/");
  const keep = oldContext === context &&
    typeof document.activeElement !== "undefined";
  const active = keep ? document.activeElement : null;
  const focusKey = (el: HTMLElement) =>
    el.id ? "id:" + el.id : el.tagName + "|" +
      ([
        el.dataset.click || el.dataset.change || "",
        el.dataset.turn || "",
        el.dataset.type || "",
        el.dataset.value || "",
        (el.textContent ?? "").trim(),
      ].join("|"));
  const focusBefore = active instanceof HTMLElement && root.contains(active)
    ? focusKey(active)
    : null;
  const openBefore = keep
    ? new Map(
      Array.from(
        root.querySelectorAll("details"),
        (el) => [el.firstElementChild?.textContent, el.open],
      ),
    )
    : null;
  if (root.dataset) {
    root.dataset.context = context;
  }
  if (!game.ended && botSeat(game.s.p)) {
    root.innerHTML = '<section class="panel" role="status"><h2>' +
      who(game.s.p) + " is choosing a move…</h2><small>" +
      levels[game.botLevel] + "</small></section>";
    return;
  }
  if (game.curtain && !game.ended) {
    root.innerHTML = '<section class="panel handoff"><h2>Pass to ' + who(view) +
      '</h2><button class="btn primary" data-click="show-table">Show table</button></section>';
    return;
  }
  const key = (game.reviewAgreement ?? game.useSignal) ? "focus" : "literal";
  const turnNo = e ? (game.review ?? 0) + 1 : game.log.length + 1;
  const turnOwner = game.ended
    ? "Review"
    : who(view) === "You"
    ? "Your turn"
    : who(view) + "’s turn";
  let html = '<header class="stats toolbar turn-bar"><b id="turn-owner">' +
    turnOwner + " · Turn " + turnNo + "</b><span>" + score(b) +
    "/25 points · " + b.k + " clues · " + b.f + " fuses</span></header>";
  if (game.ended) {
    html += scoreBreakdown();
  }
  if (e) {
    html +=
      '<div class="buttons"><label>Replay <select data-change="review-turn">' +
      game.log.map((v, i) =>
        '<option value="' + i + '" ' + (i === game.review ? "selected" : "") +
        ">Turn " + (i + 1) + " · " + who(v.s.p) + "</option>"
      ).join("") + "</select></label></div>";
  }
  const pendingSeat = game.pending ? game.pending.a[2] ?? view : null;
  html +=
    '<div class="hands card-first-hands" id="your-move" tabindex="-1" aria-label="Hands">';
  if (!game.ended) {
    html += '<div class="card-guide">' +
      (game.autoPicking
        ? '<p role="status">Finding a move…</p>'
        : game.pending
        ? ""
        : "<p>Choose your card to play or discard, or a teammate’s card to give a clue.</p>" +
          suggestion()) +
      "</div>";
  }
  for (const p of [view, ...[...b.h.keys()].filter((p) => p !== view)]) {
    const title = p === view
      ? (who(p) === "You" ? "Your hand" : who(p) + "’s hand")
      : who(p);
    const role = botSeat(p) ? " <small>Bot</small>" : "";
    html += '<section class="seat"><h2>' + title + role + "</h2>" +
      cardRow(b, p, ctx, view, game.ended, selectedCard) +
      (!game.ended && p === pendingSeat
        ? preview(b)
        : !game.ended && !game.pending && !game.autoPicking &&
            selectedCard?.seat === p
        ? cardActions(b, selectedCard)
        : "") +
      "</section>";
  }
  html += "</div>" +
    (!game.ended && !game.pending && !game.autoPicking
      ? latestMoveInspector()
      : "");
  html += '<aside class="felt"><h2>Shared stacks</h2><div class="stackgrid">' +
    b.t.map((v, i) =>
      '<div class="pile" data-tone="' + shade(i, v) + '"><span>' + pip(i) +
      suits[i] + "</span><b>" + v + "</b><small>" +
      (v === 5 ? "Complete" : "Next " + (v + 1)) + "</small></div>"
    ).join("") + "</div><p><b>" + b.d.length + "</b> in deck" +
    (b.last >= 0 ? " · " + b.last + " final turns" : "") + "</p>" +
    (game.ended ? "" : "<details><summary>Remaining turns</summary>" +
      drawBudget(b, ctx.discards) + "</details>") +
    pileView(b, ctx, e ? (game.review ?? 0) : game.log.length) +
    "</aside>";
  if (!game.ended && game.log.length) {
    html += '<div class="caption"><b>Last move</b> · ' +
      describe(game.log[game.log.length - 1]) +
      eventMarker(game.log[game.log.length - 1]) + "</div>";
  }
  if (!game.ended) {
    html += discardGuide();
  }
  if (e) {
    if (!e.rows[0].error) {
      requestRatings(e.rows, e.context);
    }
    const row = e.rows.find((r) => r.a.join() === e.a.join());
    if (!row) {
      throw Error("Missing chosen move in this turn’s ratings");
    }
    html += '<section class="panel" tabindex="-1" id="decision"><h2>Turn ' +
      ((game.review ?? 0) + 1) + " · " + who(b.p) +
      "</h2><b>Chosen move · </b>" + label(b, e.a) +
      '<br><label>Evaluate using <select data-change="review-agreement"><option value="literal">Literal clues</option><option value="focus" ' +
      (key === "focus" ? "selected" : "") +
      ">Agreed guidelines</option></select></label>" + (row[`${key}Rated`]
        ? reviewLessons(e, row, key)
        : rankPair(row, e.rows, true, key)) +
      "<p>" + (key === "literal" && row.literalDetail
        ? row.literalDetail
        : row.detail) +
      "</p><details><summary>Compare legal moves</summary><table><tr><th>Move</th><th>Without hindsight</th><th>With hindsight</th></tr>" +
      e.rows.slice().sort((x, y) =>
        (x[`${key}Rank`] ?? Infinity) - (y[`${key}Rank`] ?? Infinity)
      ).map((r) =>
        "<tr><td>" + label(b, r.a) + "</td><td>" +
        (r[`${key}Rank`] ?? (r[`${key}Rated`] ? "Outside policy" : "…")) +
        "</td><td>" +
        (r[`${key}DealRank`] ?? (r[`${key}Rated`] ? "Outside code" : "…")) +
        "</td></tr>"
      ).join("") + "</table></details></section>";
    if (b.d.length <= 3) {
      const vals = moves(b).map((a) =>
          best(next(b, a))
        ),
        max = Math.max(...vals);
      html += '<details class="panel"><summary>Perfect-play endgame · ' + max +
        "/25 reachable</summary><p>With every card known and unrestricted perfect play:</p>" +
        moves(b).filter((_, i) => vals[i] === max).map((a) => label(b, a)).join(
          " · ",
        ) + "</details>";
    }
  }
  if (game.log.length && !game.ended) {
    html +=
      '<button class="btn" data-click="finish">End game and review</button>';
  }
  if (game.log.length) {
    html += game.ended
      ? moveLog()
      : '<details class="panel history-panel"><summary>Play log · ' +
        game.log.length + (game.log.length === 1 ? " turn" : " turns") +
        "</summary>" + moveLog() + "</details>";
  }
  html += dealGuide(b, ctx) + strategyOptions() +
    '<details class="panel"><summary>Rules and scoring</summary><p>Build all five colours from 1 to 5. See everyone’s hand except your own. Each turn, play a card, give a clue, or discard to recover a clue. A third missed play ends the game with zero points.</p><p>New cards enter on the right. After the last draw, everyone gets one more turn.</p><p>Card shades run from light (1) to dark (5).</p>' +
    scaleLegend() +
    '<p>Rank 1 has the highest estimated final score. “Without hindsight” uses the cards you could see and the clues you had. “With hindsight” uses the actual deal. Equal scores share a rank.</p><small>Shared clues: <a href="https://doi.org/10.4169/math.mag.88.5.323">Cox et al.</a> · Interface reference: <a href="https://github.com/Hanabi-Live/hanabi-live">Hanabi Live</a></small></details>';
  html += game.ended
    ? "<p>Final score · " + score(game.s) +
      '/25</p><button class="btn" data-click="restart">New game</button>'
    : "";
  root.innerHTML = html;
  if (openBefore) {
    for (const el of root.querySelectorAll("details")) {
      const title = el.firstElementChild?.textContent;
      const wasOpen = openBefore.get(title);
      if (wasOpen !== undefined) {
        el.open = wasOpen;
      }
    }
  }
  if (focusBefore) {
    for (
      const el of root.querySelectorAll<HTMLElement>(
        "button,select,input,summary,a,[tabindex]",
      )
    ) {
      if (focusKey(el) === focusBefore && !el.matches(":disabled")) {
        el.focus({ preventScroll: true });
        break;
      }
    }
  }
}
function opt(n: number, v: number) {
  return "<option " + (n === v ? "selected" : "") + ">" + n + "</option>";
}
function deal() {
  if (
    game.log.length && !game.ended &&
    !confirm("End this practice and deal a new table?")
  ) {
    return;
  }
  game.players = +selectElement("players").value;
  if (!game.customGuidelines) {
    game.rules = seatGuidelines(game.players);
    game.useSignal = true;
  }
  game.humanCount = +selectElement("humans").value;
  game.local = game.humanCount > 1;
  newGame();
}
function tableRoot(): HTMLElement {
  const root = document.getElementById("app");
  if (!root) {
    throw Error("Missing the practice table");
  }
  return root;
}
function selectElement(id: string): HTMLSelectElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLSelectElement)) {
    throw Error("Missing table control " + id);
  }
  return element;
}
function newGame(): void {
  stopHistoryRatings();
  selectedCard = null;
  previewOrigin = "";
  stopRatings();
  clearReviewSearch();
  resetDeal();
  render();
}
function connectControls(): void {
  type Handler = (control: HTMLElement) => void;
  const handlers: Record<string, Handler> = {
    "bot-strength"(el) {
      if (
        el instanceof HTMLSelectElement &&
        ["best", "gentle", "loose"].includes(el.value)
      ) {
        game.botLevel = el.value as keyof typeof levels;
      }
    },
    "cancel-preview": backFromPreview,
    "cancel-card": cancelCard,
    "inspect-odds"(el) {
      const index = Number(el.dataset.turn), entry = game.log[index];
      if (!entry || el.closest("details")?.open) return;
      if (!game.ended && entry.s.p !== game.s.p) return;
      loadHistoryOdds(entry);
    },
    "change-strategy"(el) {
      if (!(el instanceof HTMLSelectElement)) {
        return;
      }
      if (
        el.value !== "human" && el.value !== "algorithm" &&
        el.value !== "custom"
      ) {
        return;
      }
      setStrategyMode(el.value);
      const section = document.getElementById("strategy-options");
      if (section instanceof HTMLDetailsElement) {
        section.open = true;
      }
      document.getElementById("strategy-mode")?.focus();
    },
    "choose-clue"(el) {
      const { type, value, recipient } = el.dataset;
      if (type !== "color" && type !== "rank") {
        return;
      }
      const clue: Move = [type, Number(value), Number(recipient)];
      propose(clue);
    },
    "confirm-move"() {
      if (game.pending) {
        turn(game.pending.a, game.pending.advice);
      }
    },
    "deal": deal,
    "discard-card"() {
      if (selectedCard?.seat === game.s.p) {
        propose(["discard", selectedCard.slot]);
      }
    },
    "filter-history"(el) {
      if (el instanceof HTMLInputElement) {
        game.onlyMine = el.checked;
        render();
      }
    },
    "finish": finish,
    "highlight-player"(el) {
      if (el instanceof HTMLSelectElement) {
        game.logSeat = Number(el.value);
        render();
      }
    },
    "human-move"() {
      selectedCard = null;
      selectMemoryMove();
    },
    "jump-turn"(el) {
      setReview(Number(el.dataset.turn));
    },
    "open-setup"() {
      const setup = document.getElementById("table-setup");
      if (setup instanceof HTMLDetailsElement) {
        setup.open = true;
      }
    },
    "play-card"() {
      if (selectedCard?.seat === game.s.p) {
        propose(["play", selectedCard.slot]);
      }
    },
    "restart": newGame,
    "review-agreement"(el) {
      if (el instanceof HTMLSelectElement) {
        game.reviewAgreement = el.value === "focus";
        render();
      }
    },
    "review-turn"(el) {
      if (el instanceof HTMLSelectElement) {
        game.review = Number(el.value);
        render();
      }
    },
    "score-move"() {
      selectedCard = null;
      autoPick();
    },
    "seat-count"(el) {
      if (el instanceof HTMLSelectElement) {
        humanOptions(Number(el.value));
      }
    },
    "select-card"(el) {
      const slot = Number(el.dataset.slot), seat = Number(el.dataset.seat);
      if (selectedCard?.seat === seat && selectedCard.slot === slot) {
        cancelCard();
        return;
      }
      selectedCard = { seat, slot };
      render();
      document.getElementById("card-actions-title")?.focus();
    },
    "show-table"() {
      game.curtain = false;
      render();
      document.getElementById("your-move")?.focus();
    },
    "table-rule"(el) {
      if (el instanceof HTMLInputElement) {
        changeRule(el);
      }
    },
  };
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && game.pending) {
      event.preventDefault();
      backFromPreview();
    } else if (event.key === "Escape" && selectedCard && !game.autoPicking) {
      event.preventDefault();
      cancelCard();
    }
  });
  for (const kind of ["click", "change"] as const) {
    document.addEventListener(kind, (event) => {
      if (!(event.target instanceof Element)) {
        return;
      }
      const control = event.target.closest<HTMLElement>("[data-" + kind + "]");
      if (!control || control.matches(":disabled")) {
        return;
      }
      const action = control.dataset[kind];
      if (action && Object.hasOwn(handlers, action)) {
        handlers[action](control);
      }
    });
  }
}
async function boot(): Promise<void> {
  try {
    await initEngine(new URL("./engine.wasm", import.meta.url));
    connectControls();
    newGame();
  } catch (error) {
    const root = tableRoot();
    root.setAttribute("role", "alert");
    root.textContent =
      "The game could not start. Reload this page to try again.";
    console.error("Hanabi initialization failed", error);
  }
}
void boot();
