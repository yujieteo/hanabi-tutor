// SPDX-License-Identifier: GPL-3.0-only
import {
  allMask,
  counts,
  maskFor,
  material,
  rank,
  rankMasks,
  suit,
} from "./cards.js";
import {
  clueMasks,
  conventionSlot,
  findRelay,
  relayCue,
  sharedClue,
} from "./conventions.js";
import { moves, playable } from "./engine.js";
import { endPlayOdds } from "./probability.js";
import { game } from "./state.js";
import type { GameState, Move, Simulation } from "./types.js";

// Automatic choices require public evidence. A high rollout average cannot authorize a blind play.
// Only the other seats are inspected. A rank clue marks every matching five at once.
export function fiveSaveSeat(
  state: GameState,
  known: number[][],
  loss: number[],
) {
  if (!state.k || state.last >= 0) return -1;
  for (let offset = 1; offset < state.h.length; offset++) {
    // Another giver can protect a later seat unless we are holding the team's last clue.
    if (offset > 1 && state.k > 1) break;
    const p = (state.p + offset) % state.h.length;
    if (
      state.h[p].some((c, i) =>
        rank(c) === 5 && loss[c] > 0 && (known[p][i] & ~rankMasks[5])
      )
    ) return p;
  }
  return -1;
}
export function isSaveAction(a: Move, state: GameState, seat: number) {
  const [type, x, p] = a;
  if (p !== seat) return false;
  if (type === "rank" && x === 5) return true;
  const slot = conventionSlot(a, state);
  return slot >= 0 && playable(state, state.h[p][slot]);
}
// Continuation policy only inspects its own clue masks, public piles and other players' cards.
// This policy can be followed from the cards, stacks and clue marks at the table.
export function memoryMove(
  w: Simulation,
  explain: true,
): { a: Move; reason: string };
export function memoryMove(w: Simulation, explain?: false): Move;
export function memoryMove(
  w: Simulation,
  explain = false,
): Move | { a: Move; reason: string } {
  const result = (a: Move, reason: string) => explain ? { a, reason } : a;
  const n = w.h.length, p = w.p, next = (p + 1) % n, own = w.know[p];
  let ready = 0, spent = 0, live = 0, critical = 0;
  for (let c = 0; c < 25; c++) {
    if (!w.remaining[c]) continue;
    live |= 1 << c;
    if (playable(w, c)) ready |= 1 << c;
    if (rank(c) <= w.t[suit(c)] || rank(c) > w.tops[suit(c)]) spent |= 1 << c;
    if (w.loss[c]) critical |= 1 << c;
  }
  if (w.signal >= 0 && (own[w.signal] & ready)) {
    return result(
      ["play", w.signal],
      "The player just before you gave a colour clue. Play its newest match now.",
    );
  }
  const certain = own.findIndex((m) => (m & live) && !(m & live & ~ready));
  if (certain >= 0) {
    return result(
      ["play", certain],
      "Everything this slot can hold is ready on a stack.",
    );
  }
  const spare = own.findIndex((m) => (m & live) && !(m & live & ~spent));
  let usefulRank: Move | null = null;
  if (w.k && w.last !== 1) {
    for (const c of w.h[next]) {
      const a: Move = ["color", suit(c), next], i = conventionSlot(a, w);
      if (i >= 0 && playable(w, w.h[next][i])) {
        return result(
          a,
          "The newest card touched by this colour fits its stack. Your next teammate can score immediately.",
        );
      }
    }
    for (let d = 1; d < n && (w.last < 0 || d < w.last); d++) {
      const seat = (p + d) % n;
      for (let i = 0; i < w.h[seat].length; i++) {
        const c = w.h[seat][i], r = rank(c), mask = w.know[seat][i] & live;
        if (!(mask & ~rankMasks[r])) continue;
        if (w.loss[c] && d === 1 && r === 5) {
          return result(
            ["rank", r, seat],
            "This teammate holds a reachable last copy. A number clue helps them keep it.",
          );
        }
        if (!usefulRank && playable(w, c)) usefulRank = ["rank", r, seat];
      }
    }
  }
  if (w.k < 8 && spare >= 0) {
    return result(
      ["discard", spare],
      "Every possible card in this slot is already played or blocked. Discard it to recover a clue.",
    );
  }
  if (usefulRank) {
    return result(
      usefulRank,
      "This number identifies a card the stacks need. Its holder can play once their clues establish that it fits.",
    );
  }
  const safe = own.findIndex((m) => (m & live) && !(m & critical));
  if (w.k < 8 && safe >= 0) {
    return result(
      ["discard", safe],
      "The discard pile and stacks show that no possible card here is a reachable last copy.",
    );
  }
  if (w.k >= 4 && w.last !== 1) {
    for (let d = 1; d < n && (w.last < 0 || d < w.last); d++) {
      const seat = (p + d) % n;
      for (let i = 0; i < w.h[seat].length; i++) {
        const r = rank(w.h[seat][i]);
        if (w.know[seat][i] & live & ~rankMasks[r]) {
          return result(
            ["rank", r, seat],
            "Give fresh number information while the available discards could cost a last copy.",
          );
        }
      }
    }
  }
  if (w.k === 8) {
    return result(
      ["rank", rank(w.h[next][0]), next],
      "Clues are full. A number clue is a legal information move.",
    );
  }
  const unmarked = own.findIndex((m) => m === allMask);
  const uncertain = own.findIndex((m) => m & live & ~critical);
  return result(
    ["discard", unmarked >= 0 ? unmarked : uncertain >= 0 ? uncertain : 0],
    "There is no certain play or proven safe discard. Prefer an unmarked card, oldest first. A last copy can still be lost.",
  );
}
export function memoryAdvice(): { a: Move; reason: string } {
  const remaining = game.discards.map((v, c) =>
    counts[rank(c)] - v - Number(rank(c) <= game.s.t[suit(c)])
  );
  return memoryMove({
    ...game.s,
    remaining,
    know: clueMasks(game.possible),
    ...material(game.s.t, remaining),
    signal: game.lastSignal ?? -1,
  }, true);
}

export function continuation(w: Simulation, signal: boolean): Move {
  if (signal && game.rules.human) return memoryMove(w);
  const p = w.p, h = w.h[p], know = w.know[p], q = (p + 1) % game.players;
  const available = w.remaining.slice();
  for (let seat = 0; seat < game.players; seat++) {
    if (seat !== p) {
      for (const c of w.h[seat]) available[c]--;
    }
  }
  let unseen = 0, ready = 0, spent = 0;
  for (let c = 0; c < 25; c++) {
    if (available[c]) unseen |= 1 << c;
    if (playable(w, c)) ready |= 1 << c;
    if (rank(c) <= w.t[suit(c)] || rank(c) > w.tops[suit(c)]) spent |= 1 << c;
  }
  const endOdds = w.last >= 1 ? endPlayOdds(available, know, ready) : null;
  if (
    signal && w.signal >= 0 &&
    (endOdds ? endOdds[w.signal] > 0 : know[w.signal] & unseen & ready)
  ) return ["play", w.signal];
  if (signal && !game.rules.coded && game.rules.relay) {
    const relay = findRelay(w);
    if (relay) {
      const save = game.rules.fives ? fiveSaveSeat(w, w.know, w.loss) : -1;
      if (save < 0 || save === q || save === relay[2]) return relay;
    }
  }
  if (signal && !game.rules.coded && game.rules.fives) {
    const save = fiveSaveSeat(w, w.know, w.loss);
    if (save >= 0) {
      if (w.k === 8 || save !== q) {
        const certain = know.findIndex((m) =>
          (m & unseen) && !(m & unseen & ~ready)
        );
        if (certain >= 0) return ["play", certain];
      }
      if (save === q) {
        for (const c of w.h[q]) {
          if (playable(w, c)) {
            for (const type of ["rank", "color"] as const) {
              const a: Move = [type, type === "rank" ? rank(c) : suit(c), q];
              if (isSaveAction(a, w, save)) return a;
            }
          }
        }
      }
      return ["rank", 5, save];
    }
  }
  // Only use stacks and the other seats' visible cards to value follow-up plays.
  const follows = (c: number) =>
    rank(c) < 5 &&
    w.h.some((cards, seat) => seat !== p && cards.includes(c + 1));
  let certainSlot = -1, certainValue = -1;
  let spare = -1,
    lowRisk = 0,
    minRisk = Infinity,
    allCritical = true,
    bestPlay = 0,
    bestOdds = -1;
  for (let i = 0; i < h.length; i++) {
    const mask = know[i] & unseen;
    if (endOdds ? endOdds[i] >= 1 - 1e-10 : mask && !(mask & ~ready)) {
      let value = 0, copies = 0;
      for (let bits = mask & ready; bits; bits &= bits - 1) {
        const c = 31 - Math.clz32(bits & -bits), n = available[c];
        value += n * (Number(follows(c)) + Number(rank(c) === 5 && w.k < 8));
        copies += n;
      }
      if (value / copies > certainValue) {
        certainValue = value / copies;
        certainSlot = i;
      }
    }
    if (mask && !(mask & ~spent) && spare < 0) spare = i;
    let count = 0, risk = 0, plays = 0, fiveRisk = 0, criticalCopies = 0;
    for (let bits = mask; bits; bits &= bits - 1) {
      const bit = bits & -bits, c = 31 - Math.clz32(bit), n = available[c];
      if (w.loss[c]) criticalCopies += n;
      else allCritical = false;
      count += n;
      risk += w.loss[c] * n;
      if (rank(c) === 5 && w.loss[c]) fiveRisk += n;
      if (bit & ready) plays += n;
    }
    const protectedFive = signal && game.rules.fives &&
      !(know[i] & ~rankMasks[5]) && (mask & ~spent);
    const discardCost =
      (risk + criticalCopies + (signal && game.rules.fives ? fiveRisk : 0)) /
        count + (protectedFive ? 10 : 0) + (criticalCopies === count ? 100 : 0);
    if (count && discardCost < minRisk) {
      minRisk = discardCost;
      lowRisk = i;
    }
    if (count && plays / count > bestOdds) {
      bestOdds = plays / count;
      bestPlay = i;
    }
  }
  if (signal && game.rules.coded) {
    if (certainSlot >= 0) return ["play", certainSlot];
    const early = w.remaining.reduce((a, b) => a + b) > 44;
    if (w.last !== 1 && w.k && (spare < 0 || w.k >= (early ? 7 : 2))) {
      return sharedClue(w);
    }
    if (w.last === 1 && w.f > 1 && Math.max(...endOdds!) > 0) {
      return ["play", endOdds!.indexOf(Math.max(...endOdds!))];
    }
    if (game.rules.risk && w.f >= 2 && bestOdds >= .8) {
      return ["play", bestPlay];
    }
    if (w.k === 8 || (w.k && allCritical)) return sharedClue(w);
    return ["discard", spare >= 0 ? spare : lowRisk];
  }
  if (certainSlot >= 0) return ["play", certainSlot];
  if (w.last === 1) {
    const odds = endOdds!, best = Math.max(...odds);
    if (best >= 1 - 1e-10 || (w.f > 1 && best > 0)) {
      return ["play", odds.indexOf(best)];
    }
    if (w.k) return ["rank", rank(w.h[q][0]), q];
    return ["discard", spare >= 0 ? spare : lowRisk];
  }
  let clue: Move | null = null, bestClue = 0;
  if (w.k) {
    for (let offset = 1; offset < game.players; offset++) {
      if (w.last >= 0 && offset >= w.last) break;
      const seat = (p + offset) % game.players,
        other = w.h[seat],
        known = w.know[seat];
      // Public from the giver's viewpoint: never subtract the giver's hidden hand.
      let common = 0;
      for (let id = 0; id < 25; id++) {
        if (w.remaining[id] > 0) common |= 1 << id;
      }
      for (const c of other) {
        if (!playable(w, c)) continue;
        for (const type of ["rank", "color"] as const) {
          const x = type === "rank" ? rank(c) : suit(c),
            mask = maskFor(type, x);
          if (
            signal && seat === (w.p + 2) % game.players &&
            relayCue([type, x, seat], w)
          ) continue;
          let touched = 0, slot = -1, proven = 0, changed = 0, chain = 0;
          for (let j = 0; j < other.length; j++) {
            const hit = (mask & (1 << other[j])) !== 0,
              after = known[j] & (hit ? mask : ~mask);
            if (hit) {
              touched++;
              slot = j;
            }
            if (after !== known[j]) {
              changed++;
              if (!(after & common & ~ready) && (known[j] & common & ~ready)) {
                proven++;
                if (follows(other[j])) chain = 1;
              }
            }
          }
          const save = signal && game.rules.fives && type === "rank" && x === 5;
          const commands = signal && !save && seat === q &&
            (touched === 1 ? game.rules.single : game.rules.newest);
          if (commands && !playable(w, other[slot])) continue;
          const freshSignal = commands && !!(known[slot] & common & ~ready);
          if (freshSignal && follows(other[slot])) chain = 1;
          const value = (proven || freshSignal ? 10 : 0) + Math.min(proven, 3) +
            chain +
            changed / (other.length + 1) - offset / 100;
          if (value > bestClue) {
            bestClue = value;
            clue = [type, x, seat];
          }
        }
      }
    }
  }
  if (clue && bestClue >= 9) return clue;
  if (signal && game.rules.risk && w.f >= 2 && bestOdds >= .8) {
    return ["play", bestPlay];
  }
  if (clue && w.k === 8) return clue;
  if (w.k < 8 && !(allCritical && w.k)) {
    return ["discard", spare >= 0 ? spare : lowRisk];
  }
  // At full tokens a literal clue always remains legal.
  for (const a of moves(w)) {
    if (a.length === 3) {
      if (signal && relayCue(a, w)) continue;
      const slot = signal ? conventionSlot(a, w) : -1;
      if (slot < 0 || playable(w, w.h[a[2]][slot])) return a;
    }
  }
  // A legal clue remains available at full tokens. A recipient with contradictory
  // literal evidence ignores its play signal. Never spend a fuse on an impossible play.
  return ["rank", rank(w.h[q][0]), q];
}
// The public slot and partition depend only on prior clue masks and the stacks.
