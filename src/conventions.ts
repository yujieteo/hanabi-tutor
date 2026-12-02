// SPDX-License-Identifier: GPL-3.0-only
import { maskFor, name, rank, suit } from "./cards.js";
import { playable } from "./engine.js";
import { game, who } from "./state.js";
import type {
  GameState,
  Knowledge,
  Move,
  Relay,
  Rules,
  SharedPlan,
  Simulation,
} from "./types.js";

// This agreement is decoded from the public clue and its marked slots.
export function relayCue(a: Move, b: GameState) {
  const [type, x, p] = a, n = b.h.length, first = (b.p + 1) % n;
  if (
    game.rules.coded || !game.rules.relay || n < 3 || p !== (b.p + 2) % n ||
    (b.last >= 0 && b.last < 3) || type === "rank" && x === 5
  ) return null;
  const lead = type === "rank" ? x - 1 : x;
  if (lead >= b.h[first].length) return null;
  const target = b.h[p], property = type === "rank" ? rank : suit;
  const tail = target.findLastIndex((c) => property(c) === x);
  return { first, p, lead, tail };
}
export function completesRelay(b: GameState, first: number, second: number) {
  return playable(b, first) &&
    rank(second) ===
      b.t[suit(second)] + 1 + Number(suit(first) === suit(second));
}
export function validRelay(cue: Relay | null, b: GameState): cue is Relay {
  return !!cue && cue.tail >= 0 &&
    completesRelay(b, b.h[cue.first][cue.lead], b.h[cue.p][cue.tail]);
}
export function findRelay(b: GameState): Move | null {
  if (
    !game.rules.relay || b.h.length < 3 || !b.k || (b.last >= 0 && b.last < 3)
  ) return null;
  const first = (b.p + 1) % b.h.length, p = (first + 1) % b.h.length;
  let best: Move | null = null, value = -1;
  for (let i = 0; i < b.h[first].length; i++) {
    const c = b.h[first][i];
    if (!playable(b, c)) continue;
    for (const type of ["rank", "color"] as const) {
      const x = type === "rank" ? i + 1 : i;
      if (type === "rank" && x === 5) continue;
      const a: Move = [type, x, p], cue = relayCue(a, b);
      if (!validRelay(cue, b)) continue;
      const d = b.h[p][cue.tail],
        v = Number(rank(c) === 5) + Number(rank(d) === 5) +
          Number(suit(c) === suit(d));
      if (v > value) {
        best = a;
        value = v;
      }
    }
  }
  return best;
}
export function remembersColour(rules: Rules, players: number) {
  return Boolean(rules.human && rules.rememberColour && !rules.coded && players >= 3);
}

// The engine exposes the same touched positions that a human recipient sees.
export function rememberedColour(a: Move, state: GameState, rules: Rules = game.rules) {
  if (a[0] !== "color" || !remembersColour(rules, state.h.length)) return null;
  const [, colour, seat] = a;
  const slot = state.h[seat]?.findLastIndex((card) => suit(card) === colour) ?? -1;
  if (slot < 0) return null;
  const height = state.t[colour];
  return { slot, card: height < 5 ? colour * 5 + height : -1 };
}

// Truthfulness is checked by the giver, who can see the recipient's hand.
export function falseRememberedColour(a: Move, state: GameState, rules: Rules = game.rules) {
  const mark = rememberedColour(a, state, rules);
  return !!mark && a[2] !== undefined && state.h[a[2]][mark.slot] !== mark.card;
}

export function signalsAfter(
  b: GameState,
  a: Move,
  current: number | null,
  tail: number,
  agreed: boolean,
): [number, number] {
  if (!agreed) return [-1, -1];
  if (
    a[0] === "play" && a[1] === current && tail >= 0 &&
    playable(b, b.h[b.p][a[1]])
  ) return [tail, -1];
  const cue = relayCue(a, b);
  return cue ? [cue.lead, cue.tail] : [conventionSlot(a, b), -1];
}
export function conventionSlot(a: Move, state: GameState) {
  const [type, x, p] = a;
  if (
    game.rules.coded || state.last === 1 || !["rank", "color"].includes(type) ||
    p !== (state.p + 1) % state.h.length
  ) return -1;
  const property = type === "rank" ? rank : suit;
  const slots = state.h[p].flatMap((c, i) => property(c) === x ? [i] : []);
  if (game.rules.human) {
    if (game.rules.numberPlay && type === "rank" && x >= 2 && x <= 4 &&
      slots.length === 1 && slots[0] > 0) return slots[0];
    return type === "color" && slots.length ? slots[slots.length - 1] : -1;
  }
  if (game.rules.fives && type === "rank" && x === 5) return -1;
  return (slots.length === 1 && game.rules.single) ||
      (slots.length > 1 && game.rules.newest)
    ? slots[slots.length - 1]
    : -1;
}
// Material ceiling ignores the clock and assumes surviving cards can eventually be played.
export function maskSize(mask: number) {
  let n = 0;
  for (; mask; mask &= mask - 1) n++;
  return n;
}
export function partitionHand(
  hand: number[],
  ready: number,
  spent: number,
  base: number,
) {
  let slot = 0, best = -1;
  for (let i = 0; i < hand.length; i++) {
    const m = hand[i], size = maskSize(m);
    const value = size + 32 * Number(!!(m & ready) && !!(m & ~ready));
    if (value > best) {
      best = value;
      slot = i;
    }
  }
  const m = hand[slot], key = m + "|" + ready + "|" + spent + "|" + base;
  const prior = partitionCache.get(key);
  if (prior) return { slot, groups: prior };
  const groups = [];
  for (const group of [m & ready, m & spent, m & ~(ready | spent)]) {
    if (group) groups.push(group);
  }
  if (groups.length > base) {
    const last = groups.pop();
    groups[1] |= last!;
  }
  while (groups.length < base) {
    let largest = 0;
    for (let i = 1; i < groups.length; i++) {
      if (maskSize(groups[i]) > maskSize(groups[largest])) largest = i;
    }
    let rest = groups[largest],
      take = 0,
      count = Math.floor(maskSize(rest) / 2);
    if (!count) break;
    // Rank order keeps nearby ranks together when subdividing a group.
    for (const id of rankedIds) {
      if (rest & (1 << id)) {
        take |= 1 << id;
        if (!--count) break;
      }
    }
    groups.splice(largest, 1, take, rest ^ take);
  }
  if (partitionCache.size >= 12000) partitionCache.clear();
  partitionCache.set(key, groups);
  return { slot, groups };
}
export const partitionCache = new Map<string, number[]>();
export const rankedIds = Array.from(
  { length: 25 },
  (_, i) => (i % 5) * 5 + Math.floor(i / 5),
);
export function sharedPlan(b: GameState, know: number[][]): SharedPlan {
  const n = b.h.length, base = 2 * (n - 1), entries = [];
  let ready = 0, spent = 0, sum = 0;
  for (let i = 0; i < 5; i++) {
    if (b.t[i] < 5) ready |= 1 << (5 * i + b.t[i]);
    spent |= ((1 << b.t[i]) - 1) << (5 * i);
  }
  for (let d = 1; d < n; d++) {
    const p = (b.p + d) % n,
      { slot, groups } = partitionHand(know[p], ready, spent, base);
    const digit = groups.findIndex((m) => m & (1 << b.h[p][slot]));
    entries.push({ p, slot, groups, digit });
    sum += digit;
  }
  const code = sum % base, recipient = (b.p + 1 + code % (n - 1)) % n;
  return {
    entries,
    code,
    base,
    ready,
    spent,
    recipient,
    type: code < n - 1 ? "rank" : "color",
  };
}
export function matchesCode(a: Move, plan: SharedPlan) {
  return a[0] === plan.type && a[2] === plan.recipient;
}
export function decodedEntry(plan: SharedPlan, seat: number) {
  const e = plan.entries.find((x) => x.p === seat);
  const others = plan.entries.reduce(
    (sum, x) => sum + (x.p === seat ? 0 : x.digit),
    0,
  );
  const digit = ((plan.code - others) % plan.base + plan.base) % plan.base;
  return e!.groups[digit];
}
export function mergeShared(plan: SharedPlan, know: number[][]) {
  for (const e of plan.entries) know[e.p][e.slot] &= decodedEntry(plan, e.p);
}
export function clueMasks(lists: Knowledge) {
  return lists.map((h) =>
    h.map((slot) => slot.reduce((m, c) => m | (1 << c), 0))
  );
}
export function livePlan() {
  return sharedPlan(game.s, clueMasks(game.possible));
}
export function sharedClue(w: Simulation): Move {
  const plan = sharedPlan(w, w.know),
    p = plan.recipient,
    prop = plan.type === "rank" ? rank : suit;
  let best: Move | null = null, top = -1;
  for (const value of new Set(w.h[p].map(prop))) {
    const mask = maskFor(plan.type, value);
    let benefit = 0;
    for (let i = 0; i < w.h[p].length; i++) {
      const m = w.know[p][i],
        after = m & (prop(w.h[p][i]) === value ? mask : ~mask);
      benefit += Math.log2(maskSize(m) / maskSize(after));
      if (playable(w, w.h[p][i]) && after !== m) benefit += 1;
    }
    if (benefit > top) {
      top = benefit;
      best = [plan.type, value, p];
    }
  }
  return best!;
}
export function sharedExplanation(plan: SharedPlan) {
  return "Signal " + plan.code + " (range 0–" + (plan.base - 1) + "). " +
    plan.entries.map((e) => {
      const others = plan.entries.filter((x) => x.p !== e.p).map((x) =>
        x.digit
      );
      const mask = e.groups[e.digit],
        ids = rankedIds.filter((c) => mask & (1 << c));
      const meaning = !(mask & ~plan.ready)
        ? "ready to play"
        : !(mask & ~plan.spent)
        ? "already played"
        : ids.length <= 3
        ? ids.map(name).join(" or ")
        : ids.length + " possible cards";
      return who(e.p) + " decodes " + (others.length
        ? "(" + plan.code + " − " + others.join(" − ") + ") modulo " + plan.base
        : "the signal directly") +
        " as group " + e.digit + " for slot " + (e.slot + 1) + " (" + meaning +
        ")";
    }).join(". ") + ".";
}
