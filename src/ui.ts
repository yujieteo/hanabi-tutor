// SPDX-License-Identifier: GPL-3.0-only
import { initEngine } from "./engine.js";
import type { Advice, GameState, Move, RatingRow, Snapshot } from "./types.js";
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
  moveLog,
  pileView,
  rankPair,
  reviewLessons,
  scoreBreakdown,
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
  game.pending = null;
  game.clueChoice = null;
  game.clueSeat = null;
  game.sel = null;
  game.curtain = false;
  act(a, advice);
  advance();
}
function selectMemoryMove() {
  const { a, reason } = memoryAdvice();
  propose(a, ["Human table choice · " + label(game.s, a, false), reason]);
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
        "A reachable five is still unmarked. A save clue identifies it; a truthful immediate play signal can also keep its holder from discarding this turn.",
      ];
    }
    if (
      type === "discard" && row?.focusRestriction?.startsWith("Another slot")
    ) {
      return [
        "Avoidable five risk",
        "A different slot has a lower chance of losing a reachable five without increasing expected copy loss.",
      ];
    }
  }
  if (game.useSignal && type === "play" && x === game.lastSignal) {
    return [
      "Play requested",
      "Your teammate marked a play under the table agreement. You can act on that signal before knowing the full identity.",
    ];
  }
  if (game.useSignal && game.rules.risk && type === "play" && game.s.f >= 2) {
    const odds = chance(evaluate().own[x], (c) => playable(game.s, c));
    if (odds >= .8 && odds < 1 - 1e-10) {
      return [
        "Calculated play",
        "This play meets the table’s risk threshold. A missed play still costs one fuse.",
      ];
    }
  }
  if (
    game.useSignal && type === "discard" && game.rules.fives &&
    game.notes[game.s.p][x][1] === 5 && evaluate().risk[x].max
  ) {
    return [
      "Protected by the table",
      "A rank-5 clue asks you to keep this card while its firework can still reach it.",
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
          "Your teammate would act on this signal and lose a fuse. Reconsider the meaning before committing.",
        ];
    }
    if (type === "rank" && x === 5 && game.rules.fives) {
      return [
        "Save clue",
        "Each colour has only one five. This clue identifies every five in the recipient’s hand so they can keep it until its four is played.",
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
      "A point is guaranteed using the public clues. With no turns left afterward, compare the possible identities of each card with what the stacks need.",
    ];
  }
  if (type === "play") {
    if (sure[x]) {
      return [
        "Guaranteed point",
        "Every identity consistent with the clues fits a stack right now.",
      ];
    }
    if (!hands[x].some(fits)) {
      return [
        "Avoidable fuse loss",
        "Every possible identity misses the next rank. Recheck what the stacks need before playing.",
      ];
    }
    if (someSafe) {
      return [
        "Avoidable risk",
        "You can score with certainty this turn. Compare the clues on your hand with the next rank of each stack.",
      ];
    }
    if (game.s.last === 1 && game.s.f > 1) {
      return [
        "Final scoring chance",
        "This is the last action and the team has a spare fuse. Even a miss leaves the final score unchanged.",
      ];
    }
    return [
      "Uncertain play",
      "Some possible identities fit and others would cost a fuse. Consider whether the team can gain information before taking that risk.",
    ];
  }
  if (type === "discard") {
    const r = evaluate().risk[x];
    return r.max
      ? [
        "Copy at risk",
        "This slot could hold the last copy in a reachable sequence. Consider how many higher ranks depend on it.",
      ]
      : [
        "Copy-safe discard",
        "Every possible identity is already played, has a spare, or lies above a missing rank. The remaining cards still support the same score ceiling.",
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
      "The recipient already knows every match and non-match from earlier clues. Consider what new information would help on their turn.",
    ];
  }
  return [
    "Informative clue",
    "This narrows the recipient’s possibilities. Consider whether they can use the information before their next opportunity passes.",
  ];
}
function autoPick() {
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
    const result = row[key].toFixed(2) + " expected final points";
    const runner = rows.filter((r) =>
      (r[`${key}Rank`] ?? 0) > 1
    ).sort((a, b) => b[key] - a[key])[0];
    const margin = leaders.length > 1
      ? "It tied with " + (leaders.length - 1) + " other " +
        (leaders.length === 2 ? "move" : "moves") + "."
      : runner
      ? "The next move averaged " + runner[key].toFixed(2) + " points."
      : "It was the only legal move.";
    const reason = explanation[1] + " " + (row[`${key}Orders`]
      ? "Across all " + row[`${key}Orders`] +
        " possible hand orders, the reference bots average "
      : row[`${key}Exact`]
      ? "On this final turn it gives "
      : "Across 96 deals consistent with your information, this choice averaged ") +
      result + ". " + margin + (row[`${key}Contenders`] > 1
        ? " " + row[`${key}Contenders`] +
          " moves, including this one, are within two paired standard errors of the leader."
        : "");
    if (a.length === 3) {
      game.clueChoice = a;
      game.clueSeat = a[2];
      game.sel = null;
    } else {
      game.sel = a[1];
      game.clueChoice = null;
    }
    game.pending = {
      a,
      advice: ["Recommended · " + label(game.s, a, false), reason],
      row,
    };
    render();
    document.getElementById("coaching")?.focus();
  });
}
function propose(a: Move, advice: Advice = coach(a)): void {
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
  game.strategyMode = value;
  game.customGuidelines = value === "custom";
  game.rules = seatGuidelines(game.players);
  game.useSignal = true;
  game.cached = null;
  game.pending = null;
  game.autoPicking = false;
  game.pickError = false;
  game.clueChoice = null;
  game.clueSeat = null;
  render();
}
function strategyPanel() {
  const locked = game.log.length > 0 || game.ended,
    first = !locked && !game.pending && !game.autoPicking;
  const modes = [["human", "Human table"], ["algorithm", "Algorithmic table"], [
    "custom",
    "Custom agreements",
  ]];
  const modeName = modes.find(([id]) => id === game.strategyMode)?.[1] ??
    "Human table";
  const agreement = game.rules.human
    ? "Give a colour clue to the next player and they play the newest card it touches. All other clues give information."
    : game.rules.coded
    ? "Each clue shares information with every teammate. Open “This deal” to see which clue carries the agreed signal."
    : game.strategyMode === "algorithm"
    ? "The computer compares possible moves using direct play clues."
    : "Your team follows the agreements you selected.";
  const selector = '<label>Strategy <select id="strategy-mode" ' +
    (locked ? "disabled " : "") + 'data-change="change-strategy">' +
    modes.map(([id, title]) =>
      '<option value="' + id + '" ' +
      (id === game.strategyMode ? "selected" : "") + ">" + title + "</option>"
    ).join("") + "</select></label>";
  const setup =
    '<a href="#table-setup" data-click="open-setup">Change players</a>';
  let guide = "<p><strong>" + agreement + "</strong></p>";
  if (first) {
    guide =
      "<p>Build each of the five colours from 1 to 5. You see your teammates’ cards. They see yours.</p>" +
      guide;
  }
  if (first) {
    guide += '<div class="buttons"><button class="btn primary" data-click="' +
      (game.rules.human ? "human-move" : "score-move") +
      '" >Guide my first move</button><a href="#your-move">Choose my own move</a>' +
      setup + "</div>";
  }
  return '<section class="panel"><h2>' + modeName + "</h2>" + guide +
    '<details id="strategy-options"><summary>Table strategy</summary>' +
    selector +
    (locked
      ? "<small> Choose a different strategy before the first move of a new deal.</small>"
      : "") +
    (game.rules.human
      ? "<p>Keep new draws on the right. If a colour clue to the next player touches slots 2 and 4, it asks for slot 4.</p>"
      : "") +
    "</details></section>";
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
      ? "Agreed for this game. Choose again on your next deal."
      : "Agree before the first move. Clear all boxes for literal clues.") +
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
    "</select></label><small>The score model chooses a leading guideline-compatible move by estimated final score. Practice samples a lower-rated move within the chosen margin when one exists.</small></details>";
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
  game.rules[key] = input.checked;
  game.clueChoice = null;
  game.useSignal = Object.values(game.rules).some(Boolean);
  stopRatings();
  game.autoPicking = false;
  game.pickError = false;
  game.cached = null;
  game.pending = null;
  render();
  document.getElementById(input.id)?.focus();
}
function selectClue(p: number) {
  game.clueSeat = p;
  game.clueChoice = null;
  render();
}
function actions(b: GameState) {
  if (game.autoPicking) {
    return '<section id="your-move" class="panel" role="status"><h2>Comparing moves…</h2><p>The tutor is estimating the team’s final score for each choice.</p></section>';
  }
  if (game.pending) {
    const key = game.useSignal ? "focus" : "literal", row = game.pending.row;
    const rank = row[`${key}Rank`],
      assessment = row[`${key}Rated`]
        ? (rank
          ? "Estimated rank " + rank + " of " + row[`${key}Count`]
          : "Outside the table agreement")
        : "Calculating move ranks";
    const warning =
      row[`${key}Rated`] && (!rank || rank > 1 && !row[`${key}Close`])
        ? "<p><strong>" + (!rank
          ? "This move is outside the table policy."
          : "The tutor estimates a higher score for another move.") +
          "</strong></p>"
        : "";
    return '<section class="panel coaching" id="coaching" tabindex="-1" aria-labelledby="coaching-title"><small>Move preview · ' +
      label(b, game.pending.a, false) + '</small><h2 id="coaching-title">' +
      game.pending.advice[0] + "</h2><p>" + game.pending.advice[1] + "</p>" +
      warning +
      '<div class="buttons"><button class="btn primary" data-click="confirm-move">Confirm move</button><button class="btn" data-click="cancel-preview">Choose another move</button></div>' +
      "<details><summary>" + assessment + " · scoring details</summary>" +
      rankPair(row, evaluate().rows.length, false, key) + "<p>" + row.detail +
      "</p></details></section>";
  }
  if (game.clueSeat === null || game.clueSeat === b.p) {
    game.clueSeat = (b.p + 1) % game.players;
  }
  const plan = game.rules.coded ? livePlan() : null;
  if (plan) {
    game.clueSeat = plan.recipient;
  }
  const seat = game.clueSeat;
  const candidates = moves(b).filter((a) =>
    a.length === 3 && a[2] === seat && (!plan || matchesCode(a, plan))
  );
  const slot = game.sel === null ? "" : " slot " + (game.sel + 1);
  const cardActions = "<h3>Use one of your cards</h3><p>" +
    (game.sel === null
      ? "Select a card in your hand above."
      : "You selected slot " + (game.sel + 1) + ".") +
    (b.k === 8
      ? " Clues are full, so discarding is unavailable."
      : " Discarding gives the team one clue token.") +
    "</p>" +
    '<div class="buttons"><button class="btn" ' +
    (game.sel === null ? "disabled" : "") + ' data-click="play-card">Play' +
    slot + '</button><button class="btn" ' +
    (game.sel === null || b.k === 8 ? "disabled" : "") +
    ' data-click="discard-card">Discard' + slot + "</button></div>";
  let clues = "<h3>Give a clue</h3>";
  if (!b.k) {
    clues += "<p>No clue tokens remain. Choose a card to play or discard.</p>";
  } else {
    const chooser = '<label>Teammate <select id="clue-recipient" ' +
      (plan ? "disabled " : "") + 'data-change="choose-recipient">' +
      b.h.map((_, p) =>
        p === b.p ? "" : '<option value="' + p + '" ' +
          (p === game.clueSeat ? "selected" : "") + ">" + who(p) + "</option>"
      ).join("") + "</select></label>";
    const choices = candidates.map((a) => {
      const type = a[0], value = type === "rank" ? a[1] : suits[a[1]];
      return '<button class="chip" aria-label="Preview ' +
        (type === "rank" ? "rank " : "colour ") + value + " clue for " +
        who(seat) + '" data-click="choose-clue" data-type="' + type +
        '" data-value="' + a[1] + '" data-recipient="' + a[2] + '">' + value +
        "</button>";
    }).join("");
    clues +=
      "<p>Pick a rank or colour to see what your teammate would learn.</p>" +
      chooser + '<div class="buttons">' + choices + "</div>";
  }
  const help =
    (game.rules.human
      ? '<button class="btn primary" data-click="human-move">Pick human table move</button>'
      : "") +
    '<button class="btn" data-click="score-move">Pick highest estimated score</button>';
  return '<section id="your-move" class="panel" tabindex="-1" aria-labelledby="your-move-title"><h2 id="your-move-title">Your move</h2><p>Choose an action to preview it. You can change your mind before you confirm.</p>' +
    cardActions + clues +
    '<details><summary>Help me choose</summary><div class="buttons">' + help +
    "</div></details>" +
    (game.pickError
      ? '<p role="alert">The tutor could not calculate the ranks. Try again or choose your own move.</p>'
      : "") +
    "</section>";
}
function tableSettings() {
  const botCount = game.players - game.humanCount,
    people = game.humanCount + " human" + (game.humanCount === 1 ? "" : "s") +
      " and " + botCount + " bot" + (botCount === 1 ? "" : "s");
  return '<details id="table-setup" class="panel"><summary>Players and new deal · ' +
    people +
    '</summary><p>Choose the total number of seats, then choose how many people will share this device. Bots take the other seats.</p><div class="setup"><label>Total players<select id="players" data-change="seat-count">' +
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
  let html = strategyPanel() + dealGuide(b, ctx) + guidelines() +
    '<div class="stats toolbar"><b>Turn ' + turnNo + " · " +
    (game.ended ? "Review" : who(view)) + "</b><span>" + score(b) +
    "/25 points　 " + b.k + " clues　 " + b.f + " fuses</span></div>";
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
  html +=
    '<div class="tablelayout"><aside class="felt"><h2>Shared stacks</h2><div class="stackgrid">' +
    b.t.map((v, i) =>
      '<div class="pile" data-tone="' + shade(i, v) + '"><span>' + pip(i) +
      suits[i] + "</span><b>" + v + "</b><small>" +
      (v === 5 ? "Complete" : "Next " + (v + 1)) + "</small></div>"
    ).join("") + "</div><p><b>" + b.d.length + "</b> in deck" +
    (b.last >= 0 ? " · " + b.last + " final turns" : "") + "</p>" +
    drawBudget(b, ctx.discards) +
    pileView(b, ctx, e ? (game.review ?? 0) : game.log.length) +
    '</aside><div class="hands"><h2>Hands</h2><p class="caption">Suit sets the colour. Rank 1 is lightest and rank 5 darkest. The strip shows what clues allow.</p>' +
    scaleLegend();
  for (const p of [...b.h.keys()].filter((p) => p !== view).concat(view)) {
    html += '<section class="seat"><h3>' + who(p) + " <small>" +
      (botSeat(p) ? "Bot" : p === view && !game.ended ? "Your hand" : "Human") +
      "</small></h3>" + cardRow(b, p, ctx, view, game.ended) + "</section>";
  }
  html += "</div></div>";
  if (!game.ended && game.log.length) {
    html += '<div class="caption"><b>Last move</b> · ' +
      describe(game.log[game.log.length - 1]) +
      eventMarker(game.log[game.log.length - 1]) + "</div>";
  }
  if (!game.ended) {
    html += actions(b) + discardGuide();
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
        : rankPair(row, e.rows.length, true, key)) +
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
      '<button class="btn" data-click="finish">End and review my moves</button>';
  }
  if (game.log.length) {
    html += moveLog();
  }
  html += tableSettings() +
    '<details class="panel"><summary>How to read the table and ranks</summary><p>Each hand shows card faces above a strip of possibilities from positive and negative clues. “Any colour · 1–5” means no colour or rank has been ruled out by a clue. Initials on the strip stand for red, yellow, green, blue and white. Hover over a strip for the full names. Your own card faces stay hidden until clues identify them.</p><p>The human table choice follows the visible play, clue and discard rules. Computer ranks estimate each move by final team score using the same guideline-following continuation bots. Bot strength controls actual decisions; the reference policy stays fixed so the comparisons remain consistent. Without hindsight, the tutor averages 96 compatible deals before the final draw. With the deck empty it averages every compatible ordering of the remaining hand. The final turn has an exact expected score. With hindsight, it replays each move on the actual cards and draw order. Equal scores share rank. Rank 1 is the leader under that model. Before the deck empties, small leads can change with another sample of deals. Both ratings use your selected guidelines. In review, choose literal clues to compare the same decision without the agreements. A relay is available when two other players still have turns. If the intervening player acts differently or misses, the second instruction expires. Clues encoding a slot beyond the next hand are literal. Clue bits measure how much the matching pattern narrows possible hands.</p><p>Play ranks 1–5 in each colour. Discard to regain a clue. Losing three fuses scores zero. Each player gets one turn after the last draw.</p><small>Shared clue code adapted from <a href="https://doi.org/10.4169/math.mag.88.5.323">Cox et al.</a> with seat-specific groups. Interface reference: <a href="https://github.com/Hanabi-Live/hanabi-live">Hanabi Live</a>. Local tutor bots.</small></details>';
  html += game.ended
    ? "<p>Final table score · " + score(game.s) +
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
    "cancel-preview"() {
      game.pending = null;
      render();
      document.getElementById("your-move")?.focus();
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
      game.clueChoice = clue;
      propose(clue);
    },
    "choose-recipient"(el) {
      if (el instanceof HTMLSelectElement) {
        selectClue(Number(el.value));
        document.getElementById("clue-recipient")?.focus();
      }
    },
    "confirm-move"() {
      if (game.pending) {
        turn(game.pending.a, game.pending.advice);
      }
    },
    "deal": deal,
    "discard-card"() {
      if (game.sel !== null) {
        propose(["discard", game.sel]);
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
    "human-move": selectMemoryMove,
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
      if (game.sel !== null) {
        propose(["play", game.sel]);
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
    "score-move": autoPick,
    "seat-count"(el) {
      if (el instanceof HTMLSelectElement) {
        humanOptions(Number(el.value));
      }
    },
    "select-card"(el) {
      game.sel = Number(el.dataset.slot);
      render();
      document.getElementById(el.id)?.focus({ preventScroll: true });
    },
    "show-table"() {
      game.curtain = false;
      render();
    },
    "table-rule"(el) {
      if (el instanceof HTMLInputElement) {
        changeRule(el);
      }
    },
  };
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
