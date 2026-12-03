// SPDX-License-Identifier: GPL-3.0-only
import {
  allMask,
  counts,
  sharedUnseenCopies,
  maskFor,
  material,
  rank,
  rankMasks,
  suit,
} from "./cards.js";
import {
  clueMasks,
  completesRelay,
  conventionSlot,
  remembersColour,
  findRelay,
  relayCue,
  sharedClue,
} from "./conventions.js";
import { moves, playable } from "./engine.js";
import { endPlayOdds, visitOrders } from "./probability.js";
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
function oldestUnmarked(hand: number[]): number {
  return hand.findIndex((mask) => {
    const first = 31 - Math.clz32(mask & -mask);
    return Boolean(mask & ~maskFor("color", suit(first))) &&
      Boolean(mask & ~rankMasks[rank(first)]);
  });
}

// Both players can do this count. A clue giver must leave their own hand
// among the unknowns when estimating what a teammate can already deduce.
function unseenCopies(w: Simulation, holder: number): number[] {
  return sharedUnseenCopies(w.remaining, w.h, w.p, holder);
}

function liveMask(copies: number[]): number {
  return copies.reduce((mask, count, card) => count > 0 ? mask | (1 << card) : mask, 0);
}

function signalMask(w: Simulation, ready: number): number {
  const tail = w.tail ?? -1;
  if (tail < 0) return ready;
  const nextHand = w.h[(w.p + 1) % w.h.length];
  if (tail >= nextHand.length) return ready;
  const second = nextHand[tail];
  let mask = 0;
  for (let c = 0; c < 25; c++) {
    if (completesRelay(w, c, second)) mask |= 1 << c;
  }
  return mask;
}

// Hall's marriage condition on <= 5 hand slots: exact joint feasibility
// of assigning physical cards from `copies` to `own` with `slot` restricted to `target`.
function canMatchSlot(
  copies: number[],
  own: number[],
  slot: number,
  target: number,
): boolean {
  const restricted = own[slot] & target;
  if (!restricted) return false;
  const n = own.length;
  const union = new Int32Array(1 << n);
  for (let subset = 1; subset < (1 << n); subset++) {
    const low = subset & -subset;
    const i = 31 - Math.clz32(low);
    const mask = union[subset ^ low] | (i === slot ? restricted : own[i]);
    union[subset] = mask;
    let need = 0;
    for (let s = subset; s; s &= s - 1) need++;
    let cap = 0;
    for (let bits = mask; bits && cap < need; bits &= bits - 1) {
      cap += copies[31 - Math.clz32(bits & -bits)];
    }
    if (cap < need) return false;
  }
  return true;
}

interface HumanClue {
  action: Move;
  value: number;
  reason: string;
}

function humanClue(w: Simulation, ready: number): HumanClue | null {
  let best: HumanClue | null = null;
  const n = w.h.length;
  for (let offset = 1; offset < n && (w.last < 0 || offset < w.last); offset++) {
    const p = (w.p + offset) % n, hand = w.h[p], known = w.know[p];
    const common = liveMask(unseenCopies(w, p)), oldest = oldestUnmarked(known);
    let alreadyReady = 0;
    for (let i = 0; i < hand.length; i++) {
      const before = known[i] & common;
      if (before && !(before & ~ready)) alreadyReady |= 1 << hand[i];
    }
    for (const type of ["rank", "color"] as const) {
      let visited = 0;
      for (const card of hand) {
        const value = type === "rank" ? rank(card) : suit(card);
        if (visited & (1 << value)) continue;
        visited |= 1 << value;

        const mask = maskFor(type, value);
        let newest = -1, newPlays = 0, marks = 0, counted = alreadyReady;
        for (let i = 0; i < hand.length; i++) {
          const id = 1 << hand[i], hit = Boolean(mask & id);
          if (hit) newest = i;
          const before = known[i] & common;
          const after = before & (hit ? mask : ~mask);
          if (before === after) continue;
          if (hit) marks++;
          // Two copies of the same card can add only one point to a stack.
          if ((before & ~ready) && !(after & ~ready) && !(counted & id)) {
            counted |= id;
            newPlays++;
          }
        }
        const memory = type === "color" && remembersColour(game.rules, n);
        const signal = memory || conventionSlot([type, value, p], w) >= 0;
        const focus = hand[newest];
        if (signal) {
          if (!playable(w, focus)) continue;
          if (!(counted & (1 << focus))) newPlays++;
        }
        const save = type === "rank" && oldest >= 0 && !alreadyReady &&
          Boolean(mask & (1 << hand[oldest])) && w.loss[hand[oldest]] > 0;
        const saveFive = type === "rank" && value === 5 && offset === 1 && !alreadyReady &&
          hand.some((c, i) => rank(c) === 5 && w.loss[c] > 0 && (known[i] & common & ~mask));
        if (!newPlays && !save && !saveFive) continue;
        const follows = signal && rank(focus) < 5 &&
          w.h.some((cards, seat) => seat !== w.p && cards.includes(focus + 1));
        // Prefer a clue that frees multiple plays. A five at the discard slot
        // can take priority over one play. Break close choices by what follows.
        // In the final round a seat can use only one of its scoring cards.
        const extraPlay = n === 5 && remembersColour(game.rules, n) && w.last > 0 &&
          alreadyReady !== 0 && newPlays > 0 && !save && !saveFive;
        const priority = 20 * newPlays + 15 * Number(save) + 12 * Number(saveFive) +
          3 * Number(follows) + 4 * Number(signal && rank(focus) === 5 && w.k < 8) +
          Math.min(marks, 3) - offset / n - 10 * Number(extraPlay);
        if (best && priority <= best.value) continue;
        const reason = newPlays > 1 ? "One clue sets up more than one scoring card." :
          signal ? (type === "rank"
            ? "This number clues a single card outside the oldest slot. Your next teammate can play it."
            : memory ? "The newest card of this colour matches the next rank on its stack. Your teammate can remember that rank."
            : "Your next teammate can play the newest card of this colour.") :
          save || saveFive ? "Mark the last copy before its holder might discard it." :
          "This clue lets a teammate identify a scoring card.";
        best = { action: [type, value, p], value: priority, reason };
      }
    }
  }
  return best;
}

// With only one teammate left to act, a save clue has no later turn to pay off.
// Use only evidence the giver can see when deciding whether a clue creates a point.
function finalScoringClue(w: Simulation, ready: number, preferred: HumanClue | null): Move | null {
  const seat = (w.p + 1) % w.h.length, hand = w.h[seat];
  const common = liveMask(unseenCopies(w, seat));
  const known = w.know[seat].map((mask) => mask & common);
  const certain = (mask: number) => mask !== 0 && !(mask & ~ready);
  if (known.some(certain)) return null;
  function setsUpPlay(a: Move): boolean {
    if (a.length !== 3 || a[2] !== seat) return false;
    const requested = conventionSlot(a, w);
    if (requested >= 0) return playable(w, hand[requested]);
    const matching = maskFor(a[0], a[1]);
    return known.some((mask, i) =>
      certain(mask & (matching & (1 << hand[i]) ? matching : ~matching))
    );
  }
  if (preferred && setsUpPlay(preferred.action)) return preferred.action;
  return moves(w).find(setsUpPlay) ?? null;
}

function discardChoice(w: Simulation, copies: number[], unseen: number, spent: number) {
  let slot = 0, lowestRisk = Infinity, fewestNeeded = Infinity;
  for (let i = 0; i < w.know[w.p].length; i++) {
    let total = 0, loss = 0, needed = 0;
    for (let bits = w.know[w.p][i] & unseen; bits; bits &= bits - 1) {
      const c = 31 - Math.clz32(bits & -bits), count = copies[c];
      total += count;
      if (w.loss[c]) {
        // Losing a last copy cuts off higher ranks. Give single-copy fives
        // extra protection even when they are the only point at stake.
        loss += count * (w.loss[c] + 1 + (rank(c) === 5 ? 2 : 0));
      }
      if (!(spent & (1 << c)) && copies[c] === w.remaining[c]) needed += count;
    }
    if (!total) continue;
    const risk = loss / total, need = needed / total;
    if (risk < lowestRisk || (risk === lowestRisk && need < fewestNeeded)) {
      slot = i;
      lowestRisk = risk;
      fewestNeeded = need;
    }
  }
  return { slot, safe: lowestRisk === 0 };
}

// Both seats must be able to see the follow-up from the clue marks. The
// current player's hidden hand cannot eliminate possibilities for this test.
function playThatSetsUpNext(w: Simulation, slots: number[], unseen: number, ready: number): number {
  const next = (w.p + 1) % w.h.length;
  const common = liveMask(unseenCopies(w, next));
  const nextHand = w.know[next].map((mask) => mask & common);
  const hasSurePlay = (playableMask: number) =>
    nextHand.some((mask) => mask !== 0 && !(mask & ~playableMask));
  let own = w.know[w.p];
  if (w.last === 2 && w.d.length === 0) {
    // With the deck empty the unseen copies are exactly our own hand, in unknown order.
    // A play may consume the very rank the final teammate was ready to play.
    const possible = own.map(() => 0);
    visitOrders(unseenCopies(w, w.p), own, hand => {
      hand.forEach((card, i) => { possible[i] |= 1 << card; });
    });
    own = possible;
  } else if (hasSurePlay(ready)) return slots[0];

  for (const slot of slots) {
    let possible = own[slot] & unseen & ready;
    if (!possible) continue;
    // An ambiguous sure play sets up the next seat only if every possible
    // scoring identity leaves that seat a sure play.
    while (possible) {
      const card = 31 - Math.clz32(possible & -possible);
      const after = (ready & ~(1 << card)) | (rank(card) < 5 ? 1 << (card + 1) : 0);
      if (!hasSurePlay(after)) break;
      possible &= possible - 1;
    }
    if (!possible) return slot;
  }
  return slots[0];
}

function clueBeforeLastDraw(w: Simulation, ownPlay: number, ready: number): Move | null {
  if (w.d.length !== 1 || w.k === 0) return null;
  const partner = (w.p + 1) % w.h.length;
  // Other seats act before us after the draw. They could score a duplicate first.
  if (w.h.some((hand, seat) => seat !== partner && seat !== w.p &&
    hand.some(card => ownPlay & (1 << card)))) return null;
  const visible = liveMask(unseenCopies(w, partner));
  if (w.know[partner].some(mask => (mask & visible) && !(mask & visible & ~ready))) return null;
  for (const colour of new Set(w.h[partner].map(suit))) {
    const clue: Move = ["color", colour, partner];
    const slot = conventionSlot(clue, w);
    if (slot < 0) continue;
    const card = w.h[partner][slot];
    if (playable(w, card) && !(ownPlay & (1 << card))) return clue;
  }
  return null;
}

// With just two fives to build, a rank clue can set up the whole finish.
function finishingFiveClue(w: Simulation, sureSlots: number[], ready: number): Move | null {
  if (!w.k || !w.d.length || !w.t.every(top => top >= 4) ||
      w.t.filter(top => top === 4).length !== 2) return null;
  const live = liveMask(w.remaining);
  // Even our teammate can see from the clue marks that our five is ready.
  // They need not spend their own turn cluing it back to us.
  if (!sureSlots.some(slot => !(w.know[w.p][slot] & live & ~ready))) return null;
  const next = (w.p + 1) % w.h.length;
  const slot = w.h[next].findIndex(card => rank(card) === 5);
  if (slot < 0) return null;
  const before = w.know[next][slot] & liveMask(unseenCopies(w, next));
  return before & ~ready ? ["rank", 5, next] : null;
}

interface HumanDecision {
  a: Move;
  reason: string;
  finalPlan?: "shot" | "clue" | "lastDraw" | "finishFives";
}
export function memoryMove(
  w: Simulation,
  explain: true,
): HumanDecision;
export function memoryMove(w: Simulation, explain?: false): Move;
export function memoryMove(
  w: Simulation,
  explain = false,
): Move | HumanDecision {
  const result = (a: Move, reason: string, finalPlan?: HumanDecision["finalPlan"]) =>
    explain ? { a, reason, finalPlan } : a;
  const own = w.know[w.p], copies = unseenCopies(w, w.p), unseen = liveMask(copies);
  let ready = 0, spent = 0;
  for (let c = 0; c < 25; c++) {
    if (playable(w, c)) ready |= 1 << c;
    if (rank(c) <= w.t[suit(c)] || rank(c) > w.tops[suit(c)]) spent |= 1 << c;
  }
  const end = w.last >= 1 ? endPlayOdds(copies, own, ready) : null;
  const target = signalMask(w, ready);
  if (
    w.signal >= 0 &&
    (end && target === ready
      ? end[w.signal] > 0
      : canMatchSlot(copies, own, w.signal, target))
  ) {
    return result(["play", w.signal], "The last clue asked you to play this card.");
  }
  const sureSlots = own.flatMap((mask, i) => {
    const certain = end ? end[i] >= 1 - 1e-10 : Boolean(mask & unseen) && !(mask & unseen & ~ready);
    return certain ? [i] : [];
  });
  if (sureSlots.length) {
    const finish = finishingFiveClue(w, sureSlots, ready);
    if (finish) return result(finish, "Clue the other five first. Your teammate can score it, and your five stays ready for your next turn.", "finishFives");
    const first = sureSlots[0];
    const slot = sureSlots.length > 1 && w.last !== 1 ? playThatSetsUpNext(w, sureSlots, unseen, ready) : first;
    const setup = clueBeforeLastDraw(w, own[slot] & unseen, ready);
    if (setup) return result(setup, "Let your partner score and draw the last card. Your own scoring play will still be there.", "lastDraw");
    return result(["play", slot], slot === first
      ? "The clues and visible cards leave only scoring possibilities."
      : "Several cards can score. This one also gives the next player a certain play from their clues.");
  }
  if (w.last === 1 && w.f >= 2 && end && Math.max(...end) > 0) {
    return result(
      ["play", end.indexOf(Math.max(...end))],
      "Last turn with a spare fuse. Try the slot most likely to score.",
    );
  }
  const clue = w.k && w.last !== 1 ? humanClue(w, ready) : null;
  if (w.last === 2 && w.f > w.last && end && Math.max(...end) > 0) {
    const scoringClue = w.k ? finalScoringClue(w, ready, clue) : null;
    if (scoringClue) return result(scoringClue, "This clue sets up a scoring play for the final teammate.", "clue");
    const best = Math.max(...end);
    return result(
      ["play", end.indexOf(best)],
      "Two turns remain and three fuses are left. Try the slot most likely to score. Even two misses leave the score intact.",
      "shot",
    );
  }
  if (clue) return result(clue.action, clue.reason);
  const spare = own.findIndex((m) => (m & unseen) && !(m & unseen & ~spent));
  if (w.k < 8 && spare >= 0) {
    return result(["discard", spare], "Every possible card here is played or blocked. Recover a clue token.");
  }
  const discard = discardChoice(w, copies, unseen, spent);
  if (w.k < 8 && discard.safe) {
    return result(["discard", discard.slot], "The remaining copies keep every reachable rank in play.");
  }
  if ((w.k >= 3 && w.last !== 1) || w.k === 8) {
    const n = w.h.length, next = (w.p + 1) % n;
    let best: Move = ["rank", rank(w.h[next][0]), next], bestValue = -1;
    const live = liveMask(w.remaining);
    for (let offset = 1; offset < n && (w.last < 0 || offset < w.last); offset++) {
      const p = (w.p + offset) % n;
      for (let i = 0; i < w.h[p].length; i++) {
        const c = w.h[p][i], r = rank(c);
        if (!(w.know[p][i] & live & ~rankMasks[r])) continue;
        const request = conventionSlot(["rank", r, p], w);
        if (request >= 0 && !playable(w, w.h[p][request])) continue;
        const value = 2 * Number(w.loss[c] > 0) + Number(playable(w, c));
        if (value > bestValue) {
          bestValue = value;
          best = ["rank", r, p];
        }
      }
    }
    if (bestValue >= 0 || w.k === 8) {
      return result(best, "Use a number clue to keep a card for later.");
    }
  }
  return result(
    ["discard", discard.slot],
    "Every slot could hold a last copy. This one looks least costly after protecting fives and lower ranks.",
  );
}

export function memoryAdvice(): HumanDecision {
  const remaining = game.discards.map((v, c) =>
    counts[rank(c)] - v - Number(rank(c) <= game.s.t[suit(c)])
  );
  return memoryMove({
    ...game.s,
    remaining,
    know: clueMasks(game.possible),
    ...material(game.s.t, remaining),
    signal: game.lastSignal ?? -1,
    tail: game.relayTail,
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
  const target = signalMask(w, ready);
  if (
    signal && w.signal >= 0 &&
    (endOdds && target === ready
      ? endOdds[w.signal] > 0
      : canMatchSlot(available, know, w.signal, target))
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
