// SPDX-License-Identifier: GPL-3.0-only
import type {
  GameState,
  LogEntry,
  Move,
  RatingKey,
  RatingRow,
  Snapshot,
} from "./types.js";
import {
  conventionSlot,
  counts,
  game,
  label,
  material,
  name,
  next,
  over,
  playable,
  rank,
  relayCue,
  score,
  suit,
  suits,
  who,
} from "./core.js";
export function whatToLearn(e: LogEntry, r: RatingRow, key: RatingKey) {
  const moveRank = r[`${key}Rank`],
    actual = r[`${key}DealRank`],
    [type, i, p] = e.a;
  if (r[`${key}Rated`] && !moveRank) {
    return (e.context.rules.human && key === "focus" &&
        e.humanChoice === e.a.join()
      ? "This follows the human table policy. The computer applies an additional restriction: "
      : "") + r[`${key}Restriction`];
  }
  if (!moveRank) {
    return "";
  }
  if (
    e.context.rules.human && key === "focus" && e.humanChoice === e.a.join() &&
    moveRank > 1
  ) {
    return "This move follows the human table policy. The score model favoured another move on this turn. Following the agreement is consistent play.";
  }
  if (moveRank === 1) {
    return actual === 1
      ? "This choice led both comparisons. The evidence points to no error."
      : "Your choice led on the information available. Another move did better on this particular deal; the difference alone is no evidence of a misconception.";
  }
  if (r[`${key}Close`] && !r[`${key}Exact`]) {
    return "The expected-score difference is within sampling uncertainty. These results do not establish that your reasoning was mistaken.";
  }
  const best = e.rows.filter((x) => x[`${key}Rank`] === 1),
    types = new Set(best.map((x) => x.a[0])),
    state = e.s;
  const c = state.h[state.p][i];
  let lesson;
  if (type === "play" && !playable(state, c)) {
    lesson =
      "A possible trap is treating a plausible play as a certain one. Compare the pre-move play probability below with the cost of losing a fuse.";
  } else if (type === "discard") {
    const remaining = Array.from(
      { length: 25 },
      (_, v) =>
        counts[rank(v)] - e.context.discards[v] -
        Number(rank(v) <= state.t[suit(v)]),
    );
    const loss = material(state.t, remaining).loss[c];
    lesson = loss
      ? "The discarded card was the last reachable " + name(c) +
        ". Losing it cut the copy ceiling by " + loss +
        ". Before discarding, check whether your clues leave a critical identity possible."
      : "This discard preserved the copy ceiling. A spare can still be worth playing now if the team has few turns or clues to find another copy.";
  } else if (type === "rank" || type === "color") {
    const slot = key === "focus" ? conventionSlot(e.a, state) : -1;
    if (slot >= 0 && !playable(state, state.h[p][slot])) {
      lesson =
        "The literal clue was true, but its agreed meaning requested a play that could not score. Check the recipient’s action as well as the cards touched.";
    } else if (key === "focus" && e.codeNote) {
      lesson =
        "Compare which slots the shared code clarified with what the team needed next. A clue can narrow several cards and still leave the next player without a scoring play.";
    } else if (r.detail.startsWith("0.00 bits")) {
      lesson =
        "The clue repeated a matching pattern already known. A repeated clue spends a token; check whether a convention gives it a useful new instruction.";
    } else {
      lesson =
        "A clue can narrow several identities while leaving the recipient without an actionable play. Compare what the top-rated move enables on the next turn.";
    }
  } else if (types.has("rank") || types.has("color")) {
    lesson =
      "An immediate point can be attractive even when a clue helps later turns more. Compare the expected final scores before judging the play by its immediate result.";
  } else {
    lesson =
      "Compare the alternatives’ final scores and the resources each spends. This ranking measures the whole continuation, including later draws and turns.";
  }
  return (actual === 1
    ? "This move did best on the actual deal, even though another led before the reveal. "
    : "") + lesson;
}
export function reviewLessons(e: LogEntry, r: RatingRow, key: RatingKey) {
  if (!r[`${key}Rated`]) {
    return "";
  }
  const entries = [
    {
      title: "Computer estimate at the time",
      metric: key,
      rankKey: `${key}Rank`,
    },
    { title: "In hindsight", metric: `${key}Deal`, rankKey: `${key}DealRank` },
  ] as const;
  return finalTurnGap(r, key) + '<div class="leaders">' +
    entries.map(({ title, metric, rankKey }) => {
      const top = e.rows.filter((v) => v[rankKey] === 1),
        gap = top[0][metric] - r[metric];
      return "<section><h3>" + title + "</h3><p><b>" + top.length + " best " +
        (top.length === 1 ? "move" : "moves") + "</b> · " +
        top[0][metric].toFixed(metric === key ? 2 : 0) + " points</p><p>" +
        label(e.s, top[0].a, metric !== key) + "</p>" +
        (top.length > 1
          ? "<details><summary>Show all " + top.length +
            " tied moves</summary><ul>" + top.map((v) =>
              "<li>" + label(e.s, v.a, metric !== key) + "</li>"
            ).join("") + "</ul></details>"
          : "") +
        "<small>" + (r[rankKey]
          ? "Chosen move #" + r[rankKey] + " of " +
            (metric === key ? r[`${key}Count`] : r[`${key}DealCount`]) + " · " +
            gap.toFixed(metric === key ? 2 : 0) + " points behind"
          : "Chosen move outside the table policy") +
        "</small></section>";
    }).join("") + "</div><h3>What to learn from this turn</h3><p>" +
    whatToLearn(e, r, key) + "</p>";
}
export function drawBudget(b: GameState, gone: number[]) {
  const left = gone.map((n, c) =>
    counts[rank(c)] - n - Number(rank(c) <= b.t[suit(c)])
  );
  const target = material(b.t, left).ceiling;
  const turns = b.last >= 0 ? b.last : b.d.length + b.h.length;
  const slack = turns - (target - b.t.reduce((a, v) => a + v, 0));
  if (b.f === 0 || over(b)) {
    return "";
  }
  return '<p class="caption">' +
    (slack >= 0
      ? "For " + target + "/25, at most " + slack +
        " more discards or missed plays."
      : "The clock already caps the score at " + (target + slack) + "/25.") +
    " <small>Clues preserve the deck. In the final round each clue uses a turn.</small></p>";
}
export function scoreBreakdown() {
  const built = game.s.t.reduce((a, b) => a + b, 0),
    ceiling = material(
      game.s.t,
      Array.from({ length: 25 }, (_, c) =>
        counts[rank(c)] - game.discards[c] -
        Number(rank(c) <= game.s.t[suit(c)])),
    ).ceiling;
  const losses = [];
  for (let i = 0; i < game.log.length; i++) {
    const e = game.log[i], [t, x] = e.a, b = e.s, c = b.h[b.p][x];
    if (t !== "discard" && (t !== "play" || playable(b, c))) {
      continue;
    }
    const remaining = Array.from(
      { length: 25 },
      (_, v) =>
        counts[rank(v)] - e.context.discards[v] -
        Number(rank(v) <= b.t[suit(v)]),
    );
    const loss = material(b.t, remaining).loss[c];
    if (loss) {
      losses.push(
        '<li><button class="reviewlink" data-click="jump-turn" data-turn="' +
          i + '">Turn ' + (i + 1) + " · " + who(b.p) + " · " + name(c) +
          "</button> Lowered the ceiling by " + loss + ".</li>",
      );
    }
  }
  const finalIndex = game.log.findIndex((e) => e.s.last >= 0);
  let clockNote = "";
  if (finalIndex >= 0) {
    const entry = game.log[finalIndex], b = entry.s;
    const rem = entry.context.discards.map((n, c) =>
      counts[rank(c)] - n - Number(rank(c) <= b.t[suit(c)])
    );
    const cap = material(b.t, rem).ceiling,
      points = score(b),
      upper = Math.min(cap, points + b.last);
    clockNote = "<p>At the final draw the team had " + points + " points and " +
      b.last +
      " turns left. Even a point on every turn could produce at most " + upper +
      "/25 given the remaining copies.</p>";
  }
  return '<section class="panel"><h2>Where the score went · ' + score(game.s) +
    "/25</h2><p>" + built + " points built. Last-copy losses removed " +
    (25 - ceiling) + " possible points. " + (ceiling - built) +
    " more remained unbuilt " +
    (over(game.s) ? "when the game ended." : "when practice stopped.") +
    (game.s.f === 0
      ? " The third lost fuse reset the final score to zero."
      : "") +
    "</p>" + clockNote +
    (losses.length
      ? "<details><summary>Review the last-copy losses</summary><ul>" +
        losses.join("") + "</ul></details>"
      : "") +
    "</section>";
}
export function moveLog() {
  const seat = game.local && !game.ended ? game.s.p : game.logSeat;
  return '<section class="panel"><h2>Play log</h2><div class="buttons">' +
    (game.ended && game.humanCount > 1
      ? '<label>Highlight <select data-change="highlight-player">' +
        Array.from(
          { length: game.humanCount },
          (_, i) =>
            '<option value="' + i + '" ' + (i === seat ? "selected" : "") +
            ">" +
            who(i) + "</option>",
        ).join("") +
        "</select></label>"
      : "") +
    '<label><input type="checkbox" ' + (game.onlyMine ? "checked" : "") +
    ' data-change="filter-history"> Only my moves</label></div><ol class="history">' +
    game.log.map((v, i) => {
      const mine = v.s.p === seat;
      if (game.onlyMine && !mine) {
        return "";
      }
      return '<li class="' + (mine ? "myturn" : "") + '"><span>Turn ' +
        (i + 1) + "</span><div>" + (mine
          ? '<b class="mine">' +
            (game.humanCount > 1 ? who(seat) + "’s move" : "Your move") + "</b>"
          : "") +
        describe(v) + eventMarker(v) + (game.ended
          ? ' <button class="reviewlink" data-click="jump-turn" data-turn="' +
            i + '">Review turn ' + (i + 1) + "</button>"
          : "") +
        "</div></li>";
    }).reverse().join("") + "</ol></section>";
}
export function copyEvent(v: LogEntry) {
  const [type, i] = v.a, b = v.s, c = b.h[b.p][i];
  if (type !== "discard" && (type !== "play" || playable(b, c))) {
    return null;
  }
  if (rank(c) <= b.t[suit(c)]) {
    return null;
  }
  const remaining = v.context.discards.map((n, id) =>
    counts[rank(id)] - n - Number(rank(id) <= b.t[suit(id)])
  );
  if (remaining[c] > 2) {
    return null;
  }
  const stock = material(b.t, remaining);
  return {
    c,
    last: remaining[c] === 1,
    reachable: rank(c) <= stock.tops[suit(c)],
    loss: stock.loss[c],
  };
}
export function eventMarker(v: LogEntry) {
  const e = copyEvent(v);
  if (!e) {
    return "";
  }
  const text = e.last
    ? "Last copy lost · " +
      (e.loss
        ? "−" + e.loss + " possible point" + (e.loss === 1 ? "" : "s")
        : "already blocked")
    : e.reachable
    ? "One copy left"
    : "One copy left · already blocked";
  return ' <strong class="copyflag">' + text + "</strong>";
}
export function pileView(
  b: GameState,
  ctx: Pick<Snapshot, "discards">,
  upto: number,
) {
  const rem = ctx.discards.map((n, c) =>
      counts[rank(c)] - n - Number(rank(c) <= b.t[suit(c)])
    ),
    stock = material(b.t, rem);
  const losses = new Map<number, number>();
  for (const entry of game.log.slice(0, upto)) {
    const e = copyEvent(entry);
    if (e?.last) {
      losses.set(e.c, e.loss);
    }
  }
  const lines = ctx.discards.flatMap((n, c) => {
    if (!n) {
      return [];
    }
    const status = losses.has(c)
      ? "Last copy lost · −" + losses.get(c) + " pts"
      : stock.loss[c]
      ? "! One copy left"
      : rank(c) <= b.t[suit(c)]
      ? "Played"
      : rank(c) > stock.tops[suit(c)]
      ? "Blocked"
      : rem[c] + " left";
    return [
      "<tr><th>" + name(c) + "</th><td>" + n + "</td><td>" + status +
      "</td></tr>",
    ];
  });
  const critical = rem.flatMap((_, c) => stock.loss[c] ? [name(c)] : []);
  return '<details class="pileguide"><summary>Discard pile · ' +
    ctx.discards.reduce((a, n) => a + n, 0) + " cards · " + losses.size +
    " last copies lost</summary><small>! Reachable last copies: " +
    (critical.join(", ") || "none") + "</small>" +
    (lines.length
      ? "<table><tr><th>Card</th><th>Out</th><th>Status</th></tr>" +
        lines.join("") + "</table>"
      : "<p>Discard pile empty.</p>") +
    "</details>";
}
export function describe(v: LogEntry) {
  const [type, x, p] = v.a, actor = who(v.s.p), card = v.s.h[v.s.p][x];
  if (type === "rank" || type === "color") {
    const prop = type === "rank" ? rank : suit;
    const slots = v.s.h[p].flatMap((c, i) => prop(c) === x ? [i + 1] : []);
    if (v.codeNote) {
      return actor + " gave " + who(p) + " a " +
        (type === "rank" ? "rank " + x : suits[x]) +
        " clue. <small>Matched slots " + slots.join(", ") +
        ".</small> <details><summary>Decode this clue</summary>" + v.codeNote +
        "</details>";
    }
    const relay = v.context.rules?.relay ? relayCue(v.a, v.s) : null;
    const slot = v.context.useSignal === false ? -1 : conventionSlot(v.a, v.s);
    const relayNote = v.context.useSignal === false
      ? ""
      : relay
      ? " <small>Relay: " + who(relay.first) + " #" + (relay.lead + 1) + " → " +
        who(relay.p) + " #" + (relay.tail + 1) + ".</small>"
      : slot >= 0
      ? " <small>Play signal for slot " + (slot + 1) +
        (slots.length > 1 ? ", the newest match" : "") + ".</small>"
      : "";
    return actor + " told " + (who(p) === "You" ? "you" : who(p)) +
      " which cards " +
      (type === "rank" ? "had rank " + x : "were " + suits[x].toLowerCase()) +
      ". <small>Matched " + (slots.length === 1 ? "slot " : "slots ") +
      slots.join(", ") + ".</small>" + relayNote;
  }
  return actor + (type === "play" ? " played " : " discarded ") + name(card) +
    " from slot " + (x + 1) + ". <small>" +
    (type === "discard"
      ? "Recovered one clue."
      : playable(v.s, card)
      ? "Added one point to the shared fireworks."
      : "The rank did not fit. The team lost one fuse.") +
    "</small>";
}
const memo = new Map<string, number>();
export function clearReviewSearch(): void {
  memo.clear();
}
export function best(s: GameState): number {
  if (over(s)) {
    return score(s);
  }
  let key = JSON.stringify(s);
  const cached = memo.get(key);
  if (cached !== undefined) {
    return cached;
  }
  let current = score(s),
    limit = Math.min(
      s.t.length * 5,
      current + (s.last >= 0 ? s.last : s.d.length + s.h.length),
    );
  let hand = s.h[s.p], seen = new Set<number>(), options: Move[] = [];
  hand.forEach((c, i) => {
    if (seen.has(c)) {
      return;
    }
    seen.add(c);
    if (playable(s, c)) {
      options.push(["play", i]);
    }
  });
  // After the last draw each seat acts at most once. All safe passes then have the same scoring potential.
  const recipient = (s.p + 1) % s.h.length;
  const pass: Move = ["rank", rank(s.h[recipient][0]), recipient];
  if (s.last >= 0) {
    options.push(s.k ? pass : ["discard", 0]);
  } else {
    if (s.k) {
      options.push(pass);
    }
    seen.clear();
    hand.forEach((c, i) => {
      if (seen.has(c)) {
        return;
      }
      seen.add(c);
      if (s.k < 8) {
        options.push(["discard", i]);
      }
      if (!playable(s, c)) {
        options.push(["play", i]);
      }
    });
  }
  let value = 0;
  for (let a of options) {
    value = Math.max(value, best(next(s, a)));
    if (value === limit) {
      break;
    }
  }
  memo.set(key, value);
  return value;
}
export function finalTurnGap(r: RatingRow, key: RatingKey) {
  const max = r[`${key}LegalMax`];
  if (max === undefined) {
    return "";
  }
  const policyMax = r[key] + r[`${key}Gap`];
  if (max <= policyMax + 1e-9) {
    return "";
  }
  return "<p><b>Final-turn trade-off.</b> Your table policy tops out at " +
    policyMax.toFixed(2) +
    " expected points. Across all legal moves the exact maximum is " +
    max.toFixed(2) +
    ". The higher expectation comes from a move outside the agreement.</p>";
}
export function rankPair(
  r: RatingRow,
  count: number,
  replay: boolean,
  key: RatingKey,
) {
  const rated = r[`${key}Rated`];
  const box = (title: string, value: string, sub: string) =>
    "<div><small>" + title + "</small><b>" + value + "</b><small>" + sub +
    "</small></div>";
  return "<small>Computer estimates under the selected agreement</small>" +
    finalTurnGap(r, key) + '<div class="ratings">' +
    box(
      "Without hindsight",
      rated
        ? (r[`${key}Rank`]
          ? "#" + r[`${key}Rank`] + " of " + r[`${key}Count`]
          : "Outside table policy")
        : "…",
      rated ? r[key].toFixed(2) + " expected points" : "Calculating",
    ) +
    box(
      "With hindsight",
      replay && rated
        ? "#" + r[`${key}DealRank`] + " of " + r[`${key}DealCount`]
        : "—",
      replay
        ? (rated ? r[`${key}Deal`] + " points on this deal" : "Calculating")
        : "Shown in review",
    ) + "</div>" +
    (r.error
      ? "<p>Rank calculation unavailable for this turn.</p>"
      : rated && !r[`${key}Exact`] && r[`${key}Close`]
      ? "<small>Expected score is within sampling uncertainty of the leader.</small>"
      : "");
}
