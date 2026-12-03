// SPDX-License-Identifier: GPL-3.0-only
import { copy, counts, material, name, rank, suit, suits } from "./cards.js";
import {
  decodedEntry,
  falseRememberedColour,
  rememberedColour,
  remembersColour,
  livePlan,
  matchesCode,
  sharedExplanation,
  signalsAfter,
} from "./conventions.js";
import { next, playable } from "./engine.js";
import { evaluate, selectable } from "./ratings.js";
import { game, who } from "./state.js";
import { continuation, memoryAdvice } from "./strategy.js";
import type { Advice, GameState, Move, RatingRow, Snapshot } from "./types.js";
export * from "./cards.js";
export * from "./conventions.js";
export * from "./engine.js";
export * from "./probability.js";
export * from "./ratings.js";
export * from "./state.js";
export * from "./strategy.js";

export function start() {
  game.autoPicking = false;
  game.pickError = false;
  game.logSeat = 0;
  game.onlyMine = false;
  game.reviewAgreement = null;
  game.round++;
  game.cached = null;
  game.lastSignal = null;
  game.relayTail = -1;
  const live = shuffle(
    Array.from({ length: 25 }, (_, c) => Array(counts[rank(c)]).fill(c)).flat(),
  );
  const handSize = game.players < 4 ? 5 : 4, total = handSize * game.players;
  game.s = {
    p: 0,
    h: Array.from(
      { length: game.players },
      (_, i) => live.slice(i * handSize, (i + 1) * handSize),
    ),
    d: live.slice(total),
    t: Array(5).fill(0),
    k: 8,
    f: 3,
    last: -1,
  };
  game.pending = null;
  game.discards = Array<number>(25).fill(0);
  game.possible = game.s.h.map((hand) =>
    hand.map(() => Array.from({ length: 25 }, (_, i) => i))
  );
  game.literalPossible = copy(game.possible);
  game.notes = game.s.h.map((hand) => hand.map(() => [null, null]));
  game.log = [];
  game.review = null;
  game.ended = false;
  game.curtain = game.local;
}
export function shuffle(a: number[]) {
  for (let i = a.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function label(s: GameState, [t, x, p]: Move, reveal = true) {
  return t === "color"
    ? "Clue " + who(p) + " · " + suits[x]
    : t === "rank"
    ? "Clue " + who(p) + " · " + x
    : t[0].toUpperCase() + t.slice(1) + " #" + (x + 1) +
      (reveal ? " (" + name(s.h[s.p][x]) + ")" : "");
}
export function chooseBot() {
  const remaining = Array.from(
    { length: 25 },
    (_, c) =>
      counts[rank(c)] - game.discards[c] - Number(rank(c) <= game.s.t[suit(c)]),
  );
  const knowledge = !game.useSignal && remembersColour(game.rules, game.players) ? game.literalPossible : game.possible;
  const know = knowledge.map((hand) =>
    hand.map((list) => list.reduce((mask, c) => mask | (1 << c), 0))
  );
  return continuation({
    ...game.s,
    remaining,
    know,
    ...material(game.s.t, remaining),
    signal: game.lastSignal ?? -1,
    tail: game.useSignal ? game.relayTail : -1,
  }, game.useSignal);
}
export function act(a: Move, advice: Advice | null = null) {
  const [t, x, p] = a;
  const mark = game.useSignal ? rememberedColour(a, game.s) : null;
  if (mark && falseRememberedColour(a, game.s)) {
    throw Error("The newest touched card does not match the next rank of this colour.");
  }
  const advanced = next(game.s, a);
  const plan = game.rules.coded && a.length === 3 ? livePlan() : null;
  if (plan && !matchesCode(a, plan)) {
    throw Error("Clue disagrees with shared code");
  }
  const rows = evaluate().rows;
  game.log.push({
    s: copy(game.s),
    a,
    advice,
    rows,
    humanChoice: game.rules.human ? memoryAdvice().a.join() : null,
    context: snapshot(),
    codeNote: plan ? sharedExplanation(plan) : null,
  });
  if (plan) {
    for (const e of plan.entries) {
      game.possible[e.p][e.slot] = game.possible[e.p][e.slot].filter((c) =>
        decodedEntry(plan, e.p) & (1 << c)
      );
    }
  }
  if (p !== undefined) {
    const property = t === "color" ? suit : rank;
    game.s.h[p].forEach((c, i) => {
      game.literalPossible[p][i] = game.literalPossible[p][i].filter((v) =>
        (property(v) === x) === (property(c) === x)
      );
    });
  } else {
    game.literalPossible[game.s.p].splice(x, 1);
    if (game.s.d.length) {
      game.literalPossible[game.s.p].push(
        Array.from({ length: 25 }, (_, i) => i),
      );
    }
  }
  const [target, tail] = signalsAfter(
    game.s,
    a,
    game.lastSignal,
    game.relayTail,
    game.useSignal,
  );
  game.lastSignal = target < 0 ? null : target;
  game.relayTail = tail;
  game.cached = null;
  if (t === "color" || t === "rank") {
    game.s.h[p].forEach((c, i) => {
      const property = t === "color" ? suit : rank;
      game.possible[p][i] = game.possible[p][i].filter((v) =>
        (property(v) === x) === (property(c) === x)
      );
      if (property(c) === x) game.notes[p][i][t === "color" ? 0 : 1] = x;
    });
    if (mark) game.possible[p][mark.slot] = [mark.card];
  } else {
    if (t === "discard" || !playable(game.s, game.s.h[game.s.p][x])) {
      game.discards[game.s.h[game.s.p][x]]++;
    }
    game.possible[game.s.p].splice(x, 1);
    if (game.s.d.length) {
      game.possible[game.s.p].push(Array.from({ length: 25 }, (_, i) => i));
    }
    game.notes[game.s.p].splice(x, 1);
    if (game.s.d.length) game.notes[game.s.p].push([null, null]);
  }
  game.s = advanced;
}
export function selectBotMove(rows: RatingRow[]) {
  const key = game.useSignal ? "focus" : "literal", base = chooseBot();
  if (game.rules.human && game.botLevel === "best") return base;
  if (!Number.isFinite(rows[0][key])) return base;
  const pool = selectable(rows, key);
  const max = Math.max(...pool.map((r) => r[key]));
  const best = pool.filter((r) => max - r[key] < 1e-9);
  const budget = game.botLevel === "gentle"
    ? .5
    : game.botLevel === "loose"
    ? 1.5
    : 0;
  const alternatives = pool.filter((r) =>
    max - r[key] > 1e-9 && max - r[key] <= budget
  );
  const choices = alternatives.length ? alternatives : best;
  return choices[Math.floor(Math.random() * choices.length)].a;
}
export function snapshot(): Snapshot {
  return {
    s: game.s,
    possible: copy(game.possible),
    literalPossible: copy(game.literalPossible),
    discards: game.discards.slice(),
    lastSignal: game.lastSignal,
    relayTail: game.relayTail,
    players: game.players,
    useSignal: game.useSignal,
    rules: { ...game.rules },
  };
}
