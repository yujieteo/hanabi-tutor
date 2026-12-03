// SPDX-License-Identifier: GPL-3.0-only
import { startReplayTactic, type ReplayTactic, initialTactics, chooseTactic, nextTactic, reviewTactic, startEndgame, startLastFuse, startSetupHand, startRecipientHand, standaloneRecipientHand, startTurnCount, leaveTurnCount, startRememberedColour, solvedRememberedColour, leaveRememberedColour, leaveEndgame, tacticsComplete, tacticsView, type TacticsState } from "./tactics.js";
import { createPersonalPractice, emptyPracticeHistory, recordPractice, type PracticeHistory, type PersonalPracticeCase } from "./personal-practice.js";
import { initialRiskExample, nextRiskExample, initialReviewPractice, choosePracticeCard, commitPractice, initialPractice, nextPractice, practiceView, type PracticeRound, type PracticeState } from "./transfer.js";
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
  chooseBot,
  evaluate,
  falseRememberedColour,
  game,
  label,
  levels,
  livePlan,
  matchesCode,
  memoryAdvice,
  moves,
  next,
  over,
  rank,
  recommendedRow,
  ruleOptions,
  score,
  seatGuidelines,
  selectBotMove,
  snapshot,
  start as resetDeal,
  suit,
  suits,
  who,
} from "./core.js";
import {
  best,
  clearReviewSearch,
  compareMoves,
  describe,
  drawBudget,
  eventMarker,
  latestMoveInspector,
  liveReviewSeat,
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
  teammateDiscardKnowledge,
  clueKnowledgePreview,
  dealGuide,
  discardGuide,
  finalTurnOrder,
  lastDrawPreview,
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
let explicitReviewIndex: number | null = null;
function setReview(i: number, fromSelector = false) {
  explicitReviewIndex = i;
  game.review = i;
  render();
  if (fromSelector) {
    document.querySelector<HTMLSelectElement>('[data-change="review-turn"]')?.focus();
  } else {
    document.getElementById("decision")?.focus();
  }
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
  onReady: () => void = refreshRatingsView,
): void {
  if (rows[0].literalRated) {
    if (onReady !== refreshRatingsView) {
      onReady();
    }
    return;
  }
  if (activeRows === rows && onReady === refreshRatingsView) {
    return;
  }
  stopRatings();
  const fail = () => {
    rows.forEach((row) => { row.error = true; });
    stopRatings();
    onReady();
  };
  let current: Worker;
  try {
    current = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  } catch {
    fail();
    return;
  }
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
    fail();
  };
  current.postMessage(context);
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
    const row = recommendedRow(rows), a = row.a;
    const reason = "Highest estimated team score among moves allowed by this policy: " +
      row[key].toFixed(2) + "/25." +
      (row[`${key}Contenders`] > 1 ? " Other moves scored too closely to distinguish." : "");
    game.pending = {
      a,
      advice: ["Computer suggestion", reason],
      row,
    };
    render();
    document.getElementById("coaching")?.focus();
  });
}
function propose(a: Move, advice: Advice | null = null): void {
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
  explicitReviewIndex = null;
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
    ? (game.rules.rememberColour && game.players >= 3
      ? "A colour clue to anyone marks the rightmost match as the rank that colour needs now."
      : "A colour clue to the next player means “play the rightmost match.”") +
      (game.rules.numberPlay ? "" : " All other clues give information.")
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
    (game.rules.human
      ? '<div class="rulegrid"><label><input type="checkbox" id="rule-numberPlay" data-change="table-rule" ' +
        (game.rules.numberPlay ? "checked " : "") + (locked ? "disabled " : "") +
        '><span><b>Number play clues</b><small>A 2, 3 or 4 clue to the next player asks them to play if it touches exactly one card and that card is outside slot 1 (the leftmost, oldest card). Other number clues give information.</small></span></label></div>'
      : "") +
    (game.rules.human && game.players >= 3
      ? '<div class="rulegrid"><label><input type="checkbox" id="rule-rememberColour" data-change="table-rule" ' +
        (game.rules.rememberColour ? "checked " : "") + (locked ? "disabled " : "") +
        '><span><b>Colour play clues to anyone</b><small>Remember the rank at the time of the clue. If someone plays it first, the marked card is safe to discard.</small></span></label></div>'
      : "") +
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
function changeRule(key: string, checked: boolean, focusId: string) {
  if (game.log.length || game.ended) {
    return;
  }
  if (key === "numberPlay" && !game.rules.human) return;
  if (key === "rememberColour" && (!game.rules.human || game.players < 3)) return;
  if (key !== "numberPlay" && key !== "rememberColour") game.customGuidelines = true;
  if (key === "coded" && checked) {
    for (const k of ["single", "newest", "relay", "fives"]) {
      game.rules[k] = false;
    }
  }
  if (["single", "newest", "relay", "fives"].includes(key) && checked) {
    game.rules.coded = false;
  }
  selectedCard = null;
  game.rules[key] = checked;
  game.useSignal = Object.values(game.rules).some(Boolean);
  stopRatings();
  game.autoPicking = false;
  game.pickError = false;
  game.cached = null;
  game.pending = null;
  render();
  document.getElementById(focusId)?.focus();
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
  const fail = () => {
    entry.rows.forEach((row) => {
      row.error = true;
    });
    stopHistoryRatings();
    if (!game.pending) render();
  };
  let current: Worker;
  try {
    current = new Worker(new URL("./worker.js", import.meta.url), {
      type: "module",
    });
  } catch {
    fail();
    return;
  }
  historyEntry = entry;
  historyWorker = current;
  current.onmessage = ({ data }: MessageEvent<RatingRow[]>) => {
    if (historyWorker !== current) return;
    data.forEach((row, i) => Object.assign(entry.rows[i], row));
    stopHistoryRatings();
    if (!game.pending) render();
  };
  current.onerror = () => {
    if (historyWorker !== current) return;
    fail();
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
const practiceEntry = '<button class="btn" id="try-discard" data-click="practice-open">Try a discard</button>' +
  '<button class="btn" id="open-tactics" data-click="tactic-open">Tactics</button>';
function suggestion(): string {
  if (game.pending || game.autoPicking) return "";
  return '<button id="suggest-move" class="btn" data-click="' +
    (game.rules.human ? "human-move" : "score-move") +
    '">Suggest a move</button>' + practiceEntry +
    (game.pickError
      ? '<p role="alert">Scores are unavailable. Choose a card or try again.</p>'
      : "");
}
function decisionTitle(b: GameState, title: string): string {
  return game.local ? who(b.p) + " · " + title : title;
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
      const falsePromise = game.useSignal && falseRememberedColour(a, b);
      return '<button class="btn" ' + (falsePromise ? "disabled " : "") + 'data-click="choose-clue" data-type="' + kind +
        '" data-value="' + value + '" data-recipient="' + seat + '">Clue ' +
        (kind === "rank" ? value : suits[value]) +
        "<small>Touches " + (touched.length === 1 ? "slot " : "slots ") +
        touched.join(", ") + (falsePromise ? " · Rightmost match cannot play now" : "") + "</small></button>";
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
  const knowledge = own ? "" : teammateDiscardKnowledge(b, game, seat, slot);
  const description = knowledge ? ' aria-describedby="recipient-discard-knowledge"' : "";
  return '<section class="card-actions" aria-labelledby="card-actions-title"><h3 id="card-actions-title" tabindex="-1"' +
    description + '>' + decisionTitle(b, title) + '</h3>' +
    (knowledge ? '<p id="recipient-discard-knowledge">' + knowledge + '</p>' : '') +
    '<div class="buttons card-action-buttons">' + choices +
    '<button class="btn" data-click="cancel-card">Cancel</button></div></section>';
}
function awaitingDiscardComparison(row: RatingRow): boolean {
  const key = game.useSignal ? "focus" : "literal";
  return game.s.last !== 1 && row.a[0] === "discard" && !row[`${key}Rated`] && !row.error &&
    (row[`${key}CopyRisk`] > 0 || row[`${key}CheckTempo`] === true);
}
function previewRatings(pending: NonNullable<typeof game.pending>) {
  const row = pending.row, key = game.useSignal ? "focus" : "literal";
  const checking = awaitingDiscardComparison(row);
  const hint = checking ? (row[`${key}CopyRisk`] > 0 ? "Checking safer moves…" : "Comparing moves…") :
    game.s.last !== 1 && row.error && row.a[0] === "discard" ? "Move comparison unavailable. You can still confirm." :
    selectionHint(row, key, pending.advice?.[0] !== "Computer suggestion");
  const legal = evaluate().rows;
  const reason = pending.advice ? "<p><b>Why this move</b> · " + pending.advice[1] + "</p>" : "";
  const clock = lastDrawPreview(game.s, row.a);
  const knowledge = clueKnowledgePreview(game.s, row.a, game.literalPossible);
  const details = knowledge + (clock ? "<p>" + clock + "</p>" : "") + "<p>" + oddsText(row, key, game.rules, legal) + "</p>" + reason + rankPair(row, legal, false, key);
  return { checking, hint, details };
}

function refreshRatingsView(): void {
  if (!game.pending) { render(); return; }
  const panel = document.getElementById("coaching");
  if (!panel) return;
  const rating = previewRatings(game.pending);
  const hint = panel.querySelector<HTMLElement>(".move-hint")!;
  hint.textContent = rating.hint;
  hint.hidden = !rating.hint;
  panel.querySelector<HTMLButtonElement>('[data-click="confirm-move"]')!.disabled = rating.checking;
  panel.querySelector(".move-odds-body")!.innerHTML = rating.details;
}
function preview(b: GameState): string {
  if (game.pending) {
    const rating = previewRatings(game.pending);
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
      decisionTitle(b, label(b, selected, false)) + "</h2>" +
      (matched
        ? "<small>Touches " + (matched.includes(",") ? "slots " : "slot ") +
          matched + "</small>"
        : "") +
      '<p class="move-hint" role="status"' + (rating.hint ? "" : " hidden") + ">" + rating.hint + "</p>" +
      '<div class="buttons move-preview-actions"><button class="btn primary" data-click="confirm-move"' + (rating.checking ? " disabled" : "") + '>Confirm move</button><button class="btn" data-click="cancel-preview">Go back</button></div>' +
      '<details class="move-odds"><summary>Odds and rankings</summary><div class="move-odds-body">' +
      rating.details + "</div></details></section>";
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
const practiceRoundKey = "hanabi-practice-next-round-v1";
let nextPracticeRound: PracticeRound = 0;
try {
  nextPracticeRound = window.localStorage.getItem(practiceRoundKey) === "1" ? 1 : 0;
} catch {
  // Private browsing can still rotate rounds during this visit.
}
let practice: PracticeState | null = null;
const tacticsKey = "hanabi-tactics-v1";
let savedTactics: string | null = null;
let tactics: TacticsState | null = null;
let replayTacticTurn: number | undefined;
let standaloneRecipient = false;
let tacticsHand: PersonalPracticeCase | null = null;
const practisedBySeat = new Map<number, PracticeHistory>();
let tableNeedsUpdate = false;

function currentPlayersExercise(history?: PracticeHistory): PersonalPracticeCase | null {
  const seat = liveReviewSeat();
  if (botSeat(seat) || (!game.ended && (game.curtain || game.autoPicking))) return null;
  return createPersonalPractice(game.log, seat, game.ended ? explicitReviewIndex : null, history);
}

function canUseLearnedColour(state: TacticsState): boolean {
  return solvedRememberedColour(state) && game.strategyMode === "human" && game.players >= 3 &&
    !game.rules.rememberColour && !game.ended && !game.log.length && !game.pending;
}

function updateTactics(state: TacticsState, focusId: string): void {
  const panel = document.getElementById("discard-practice");
  if (!panel) return;
  tactics = state;
  if (replayTacticTurn === undefined && !standaloneRecipient) {
    savedTactics = JSON.stringify(state);
    try { window.localStorage.setItem(tacticsKey, savedTactics); } catch { /* Resume in memory. */ }
  }
  const history = practisedBySeat.get(liveReviewSeat());
  tacticsHand = tacticsComplete(state) ? currentPlayersExercise(history) : null;
  panel.setAttribute("aria-labelledby", "tactic-title");
  panel.innerHTML = tacticsView(state, tacticsHand?.turn, !tacticsHand && !!history?.turns.size, replayTacticTurn, standaloneRecipient);
  if (canUseLearnedColour(state)) {
    panel.querySelector(".practice-result")?.insertAdjacentHTML("beforeend",
      '<button class="btn" data-click="tactic-use-colour">Use this agreement and play</button>');
  }
  (document.getElementById(focusId) ?? document.getElementById("tactic-title"))?.focus();
}

function showPractice(focusId: string): void {
  const panel = document.getElementById("discard-practice");
  if (!panel || !practice) return;
  panel.setAttribute("aria-labelledby", "practice-title");
  panel.innerHTML = practiceView(practice, tactics !== null);
  const reason = document.getElementById("practice-reason");
  if (reason instanceof HTMLInputElement) reason.value = practice.reason;
  document.getElementById(focusId)?.focus();
}
function openPractice(mode: "discard" | "tactics" | "recipient", replaySkill?: ReplayTactic): void {
  if (practice || tactics || game.autoPicking || game.curtain && !game.ended) return;
  const root = tableRoot(), table = document.createElement("div");
  table.id = "paused-table";
  table.hidden = true;
  table.append(...Array.from(root.childNodes));
  const panel = document.createElement("section");
  panel.id = "discard-practice";
  panel.className = "panel";
  panel.setAttribute("aria-labelledby", mode === "discard" ? "practice-title" : "tactic-title");
  root.append(table, panel);
  tableNeedsUpdate = false;
  if (mode === "recipient") {
    standaloneRecipient = true;
    updateTactics(standaloneRecipientHand(), "tactic-title");
    return;
  }
  if (mode === "tactics") {
    if (replaySkill !== undefined && game.ended && game.review !== null) {
      replayTacticTurn = game.review + 1;
      updateTactics(startReplayTactic(replaySkill), "tactic-title");
      return;
    }
    try { savedTactics = window.localStorage.getItem(tacticsKey) ?? savedTactics; } catch { /* Use session progress. */ }
    updateTactics(initialTactics(savedTactics), "tactic-title");
    return;
  }
  practice = game.ended
    ? initialReviewPractice(
      currentPlayersExercise(),
      explicitReviewIndex,
    )
    : initialPractice(nextPracticeRound);
  showPractice("practice-title");
}
function closePractice(): void {
  const table = document.getElementById("paused-table");
  if ((!practice && !tactics) || !table) return;
  if (practice && tactics) {
    const focus = practice.reviewHand?.source === "sample" ? "tactic-risk-example" : "tactic-personal";
    practice = null;
    updateTactics(tactics, focus);
    return;
  }
  tacticsHand = null;
  const entryId = replayTacticTurn !== undefined ? "review-tactic" : tactics ? "open-tactics" : "try-discard";
  replayTacticTurn = undefined;
  standaloneRecipient = false;
  tactics = null;
  practice = null;
  tableRoot().replaceChildren(...Array.from(table.childNodes));
  if (tableNeedsUpdate) render();
  tableNeedsUpdate = false;
  document.getElementById(entryId)?.focus();
}
function render() {
  if (practice || tactics) { tableNeedsUpdate = true; return; }
  const root = tableRoot(),
    e = game.ended && game.review !== null ? game.log[game.review] : null,
    b = e ? e.s : game.s,
    view = b.p,
    ctx = e ? e.context : {
      possible: game.possible,
      literalPossible: game.literalPossible,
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
      (game.rules.human && game.botLevel === "best" ? "Following the human table rule" : levels[game.botLevel]) + "</small></section>";
    return;
  }
  if (game.curtain && !game.ended) {
    root.innerHTML = '<section class="panel handoff"><h2 id="handoff-recipient">Pass to ' + who(view) +
      '</h2><button class="btn primary" data-click="show-table" aria-describedby="handoff-recipient">Show table</button></section>';
    return;
  }
  const key = (game.reviewAgreement ?? e?.context.useSignal ?? game.useSignal) ? "focus" : "literal";
  const turnNo = e ? (game.review ?? 0) + 1 : game.log.length + 1;
  const turnOwner = game.ended
    ? "Review"
    : who(view) === "You"
    ? "Your turn"
    : who(view) + "’s turn";
  const turnText = turnOwner + " · Turn " + turnNo;
  const countdown = !game.ended || e ? finalTurnOrder(b) : "";
  const description = countdown ? ' aria-describedby="turn-countdown"' : "";
  const turnLabel = game.local && !game.ended
    ? '<h2 id="turn-owner" tabindex="-1"' + description + '>' + turnText + "</h2>"
    : '<b id="turn-owner"' + description + '>' + turnText + "</b>";
  let html = '<header class="stats toolbar turn-bar">' + turnLabel + "<span>" + score(b) +
    "/25 points · " + b.k + (b.k === 1 ? " clue · " : " clues · ") + b.f + (b.f === 1 ? " fuse" : " fuses") + "</span>" +
    (countdown ? '<p class="turn-countdown" id="turn-countdown">' + countdown + "</p>" : "") + "</header>";
  if (game.ended) {
    html += scoreBreakdown() + practiceEntry;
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
    ).join("") + "</div><p><b>" + b.d.length + "</b> in deck</p>" +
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
        : rankPair(row, e.rows, true, key, e.context.rules.human)) +
      "<p>" + (row.a[0] === "discard" || (row.a[0] === "play" && e.s.f === 1) || (row.a[0] === "rank" && row.a[1] === 5) ? oddsText(row, key, e.context.rules, e.rows, e.s) :
        key === "literal" && row.literalDetail ? row.literalDetail : row.detail) +
      "</p>" + clueKnowledgePreview(e.s, e.a, e.context.literalPossible) + compareMoves(e, key) + "</section>";
    if (b.d.length <= 3) {
      html += '<details class="panel" id="perfect-endgame"><summary>Perfect-play endgame</summary></details>';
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
  html += dealGuide(b, ctx, e?.rows ?? evaluate().rows) + strategyOptions() +
    '<details class="panel"><summary>Rules and scoring</summary><p>Build all five colours from 1 to 5. See everyone’s hand except your own. Each turn, play a card, give a clue, or discard to recover a clue. A third missed play ends the game with zero points.</p><p>New cards enter on the right. After the last draw, everyone gets one more turn.</p><p>Card shades run from light (1) to dark (5).</p>' +
    scaleLegend() +
    '<p>Rank 1 leads the score model under the selected rules. The human suggestion follows the table rule and can rank differently. “Without hindsight” uses the cards you could see and the clues you had. “With hindsight” uses the actual deal. Equal scores share a rank.</p><small>Shared clues: <a href="https://doi.org/10.4169/math.mag.88.5.323">Cox et al.</a> · Interface reference: <a href="https://github.com/Hanabi-Live/hanabi-live">Hanabi Live</a></small></details>';
  html += game.ended
    ? "<p>Final score · " + score(game.s) +
      '/25</p><button class="btn" data-click="restart">New game</button>'
    : "";
  root.innerHTML = html;
  const endgame = root.querySelector<HTMLDetailsElement>("#perfect-endgame");
  if (endgame) {
    endgame.addEventListener("toggle", () => {
      if (!endgame.open || endgame.childElementCount > 1) return;
      const legal = moves(b), values = legal.map((a) => best(next(b, a)));
      const maximum = Math.max(...values);
      const leaders = legal.filter((_, i) => values[i] === maximum);
      const result = document.createElement("p");
      result.textContent = "With every hand and draw known, these moves can finish at " +
        maximum + "/25. " + leaders.map((a) => label(b, a)).join(" · ");
      endgame.append(result);
    });
  }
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
    const keepNumberPlay = game.rules.human && game.rules.numberPlay;
    const keepRememberColour = game.rules.human && game.rules.rememberColour;
    game.rules = seatGuidelines(game.players);
    if (keepRememberColour && game.rules.human && game.players >= 3) game.rules.rememberColour = true;
    if (keepNumberPlay && game.rules.human) game.rules.numberPlay = true;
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
  practisedBySeat.clear();
  explicitReviewIndex = null;
  stopHistoryRatings();
  selectedCard = null;
  previewOrigin = "";
  stopRatings();
  clearReviewSearch();
  resetDeal();
  if (game.local) advance();
  else render();
}
function connectControls(): void {
  type Handler = (control: HTMLElement) => void;
  const handlers: Record<string, Handler> = {
    "practice-open": () => openPractice("discard"),
    "review-tactic"(el) {
      const skill = el.dataset.skill === "last-fuse" ? "last-fuse" : Number(el.dataset.skill);
      if (skill === "last-fuse" || skill === 0 || skill === 2 || skill === 4) openPractice("tactics", skill);
    },
    "tactic-open": () => openPractice("tactics"),
    "tactic-close": closePractice,
    "tactic-choice"(el) {
      if (tactics) updateTactics(chooseTactic(tactics, Number(el.dataset.choice)), "tactic-feedback");
    },
    "tactic-next"() {
      if (tactics) updateTactics(nextTactic(tactics), "tactic-title");
    },
    "tactic-endgame"() {
      if (tactics) updateTactics(startEndgame(tactics), "tactic-title");
    },
    "tactic-remember"() {
      if (tactics) updateTactics(startRememberedColour(tactics), "tactic-title");
    },
    "tactic-use-colour"() {
      if (!tactics || !canUseLearnedColour(tactics)) return;
      updateTactics(nextTactic(tactics), "tactic-title");
      closePractice();
      changeRule("rememberColour", true, "hand-" + game.s.p + "-slot-0");
    },
    "tactic-remember-back"() {
      if (tactics) updateTactics(leaveRememberedColour(tactics), "tactic-title");
    },
    "tactic-turn-count"() {
      if (tactics) updateTactics(startTurnCount(tactics, game.players), "tactic-title");
    },
    "tactic-turn-count-back"() {
      if (tactics) updateTactics(leaveTurnCount(tactics), "tactic-title");
    },
    "tactic-setup"() {
      if (tactics) updateTactics(startSetupHand(tactics), "tactic-title");
    },
    "tactic-recipient"() {
      if (tactics) updateTactics(startRecipientHand(tactics), "tactic-title");
    },
    "tactic-fuse"() {
      if (tactics) updateTactics(startLastFuse(tactics), "tactic-title");
    },
    "tactic-endgame-back"() {
      if (tactics) updateTactics(leaveEndgame(tactics), tactics.fuseActive ? "tactic-fuse" : "tactic-endgame");
    },
    "tactic-review"() {
      if (tactics) updateTactics(reviewTactic(tactics), "tactic-title");
    },
    "tactic-risk-example"() {
      if (!tactics || !tacticsComplete(tactics) || practice || tacticsHand) return;
      practice = initialRiskExample();
      showPractice("practice-title");
    },
    "tactic-personal"() {
      if (!tactics || !tacticsHand || practice || botSeat(liveReviewSeat()) || (!game.ended && (game.curtain || game.autoPicking))) return;
      practice = initialReviewPractice(tacticsHand, game.ended ? explicitReviewIndex : null);
      showPractice("practice-title");
    },
    "tactic-restart"() {
      if (tactics) updateTactics(initialTactics(), "tactic-title");
    },
    "practice-close": closePractice,
    "practice-card"(el) {
      if (!practice || practice.committed) return;
      const input = document.getElementById("practice-reason");
      if (input instanceof HTMLInputElement) practice.reason = input.value;
      practice = choosePracticeCard(practice, el.dataset.slot === "keep" ? "keep" : Number(el.dataset.slot));
      showPractice("");
      document.querySelector<HTMLElement>('#discard-practice [aria-pressed="true"]')?.focus();
    },
    "practice-check"() {
      if (!practice || practice.committed) return;
      const input = document.getElementById("practice-reason");
      if (input instanceof HTMLInputElement) practice.reason = input.value;
      practice = commitPractice(practice);
      const hand = practice.reviewHand;
      if (practice.committed && hand && hand.source !== "sample") {
        const seat = liveReviewSeat();
        const history = practisedBySeat.get(seat) ?? emptyPracticeHistory();
        recordPractice(history, hand);
        practisedBySeat.set(seat, history);
      }
      if (!practice.reviewHand && practice.index === 1 && practice.committed) {
        nextPracticeRound = practice.round === 0 ? 1 : 0;
        try {
          window.localStorage.setItem(practiceRoundKey, String(nextPracticeRound));
        } catch {
          // Keep the in-memory round when persistence is unavailable.
        }
      }
      showPractice("practice-feedback");
    },
    "practice-risk-next"() {
      if (!practice || practice.riskExample !== 0 || !practice.committed) return;
      practice = nextRiskExample(practice);
      showPractice("practice-title");
    },
    "practice-next"() {
      if (!practice) return;
      practice = nextPractice(practice);
      showPractice("practice-title");
    },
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
      if (game.pending && !awaitingDiscardComparison(game.pending.row)) {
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
        explicitReviewIndex = null;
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
        setReview(Number(el.value), true);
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
      if (seat === game.s.p && game.s.k < 8) {
        const { rows } = evaluate();
        const discard = rows.find(({ a }) => a[0] === "discard" && a[1] === slot);
        if (discard && awaitingDiscardComparison(discard) && activeRows !== rows) {
          // Start while the player chooses an action. Refresh only an open preview
          // so completing the comparison leaves the card menu's focus intact.
          requestRatings(rows, snapshot(), () => {
            if (game.pending) refreshRatingsView();
          });
        }
      }
      render();
      const title = document.getElementById("card-actions-title");
      title?.focus({ preventScroll: true });
      title?.closest(".seat")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    "show-table"() {
      game.curtain = false;
      render();
      document.getElementById("turn-owner")?.focus();
    },
    "table-rule"(el) {
      if (el instanceof HTMLInputElement) {
        changeRule(el.id.slice(5), el.checked, el.id);
      }
    },
  };
  document.addEventListener("keydown", (event) => {
    if (practice || tactics) {
      if (event.key === "Escape") { event.preventDefault(); closePractice(); }
      return;
    }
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
    const mode = new URL(window.location.href).searchParams.get("mode");
    if (mode === "tactics" || mode === "recipient") openPractice(mode);
  } catch (error) {
    const root = tableRoot();
    root.setAttribute("role", "alert");
    root.textContent =
      "The game could not start. Reload this page to try again.";
    console.error("Hanabi initialization failed", error);
  }
}
void boot();
