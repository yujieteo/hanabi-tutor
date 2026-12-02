// SPDX-License-Identifier: GPL-3.0-only
import { counts, groupedFaces, material, name, rank, suit, suits } from "./cards.js";
import { rememberedColour, remembersColour } from "./conventions.js";
import { distribution } from "./probability.js";
import type { LogEntry } from "./types.js";

interface PracticeCard {
  slot: number;
  possibilities: number[];
  weights: number[];
  losses: number[];
  risk: number;
  expectedLoss: number;
  clue?: { turn: number; colour: number; height: number };
  explanation: string;
}

export interface PersonalPracticeCase {
  turn: number;
  players: number;
  clues: number;
  stacks: number[];
  discards: number[];
  safeSlot: number | null;
  preferredSlot: number;
  cards: PracticeCard[];
}

// Each seat keeps its own history for the current deal. Slot numbers can
// change after a draw while the publicly knowable discard decision stays the same.
export interface PracticeHistory {
  turns: Set<number>;
  decisions: Set<string>;
}

export function emptyPracticeHistory(): PracticeHistory {
  return { turns: new Set(), decisions: new Set() };
}

function decisionKey(cards: readonly PracticeCard[]): string {
  const bothRisky = cards.every(card => card.risk > 0);
  const keys = cards.map(card => {
    const outcomes = card.possibilities.map((id, i) => bothRisky
      ? [id, card.losses[i], Number(card.weights[i].toPrecision(15))] : [id, card.losses[i]])
      .sort((a, b) => a[0] - b[0]);
    // Equivalent sums of probabilities can differ by floating-point roundoff.
    return JSON.stringify([outcomes, card.risk.toPrecision(15)]);
  });
  return JSON.stringify(keys.sort());
}

export function recordPractice(history: PracticeHistory, hand: PersonalPracticeCase): void {
  history.turns.add(hand.turn);
  history.decisions.add(decisionKey(hand.cards));
}

// Walk the slot back through draws so a replacement never inherits a clue.
function clueForCard(log: readonly LogEntry[], index: number, seat: number, slot: number, id: number): PracticeCard["clue"] {
  for (let i = index - 1; i >= 0; i--) {
    const { a, context } = log[i];
    const board = context.s;
    if (a[0] === "color" && a[2] === seat && context.useSignal) {
      const mark = rememberedColour(a, board, context.rules);
      if (mark?.slot === slot && mark.card === id) {
        return { turn: i + 1, colour: a[1], height: board.t[a[1]] };
      }
    }
    if (board.p === seat && (a[0] === "play" || a[0] === "discard")) {
      if (board.d.length && slot === board.h[seat].length - 1) break;
      if (slot >= a[1]) slot++;
    }
  }
}

function explain(id: number, loss: number, remaining: number[], tops: number[], stacks: number[]) {
  const card = name(id), colour = suit(id), value = rank(id);
  if (loss) {
    return card + " is the last reachable copy. Losing it costs " + loss +
      (loss === 1 ? " point." : " points through " + suits[colour] + " " + tops[colour] + ".");
  }
  if (value <= stacks[colour]) return card + " is already on its stack.";
  if (value > tops[colour]) {
    return card + " is blocked because no " + suits[colour] + " " +
      (tops[colour] + 1) + " remains.";
  }
  return card + " has " + remaining[id] + " copies left.";
}

// The caller selects the reviewing human's seat. Only pre-turn public evidence
// enters this exercise, including the other hands visible to that seat.
export function createPersonalPractice(
  log: readonly LogEntry[], seat: number, selectedIndex: number | null = null, history?: PracticeHistory,
): PersonalPracticeCase | null {
  let bestSafe: PersonalPracticeCase | null = null;
  let bestRisky: PersonalPracticeCase | null = null;
  let shortestSafe = Infinity, shortestRisky = Infinity;
  const indices = [...log.keys()];
  if (selectedIndex !== null && log[selectedIndex]) {
    indices.splice(selectedIndex, 1);
    indices.unshift(selectedIndex);
  }
  for (const index of indices) {
    if (history?.turns.has(index + 1)) continue;
    const entry = log[index];
    const { s, discards, literalPossible, rules, lastSignal, relayTail, players } = entry.context;
    // Every final-turn discard banks the same score, even if a needed copy is lost.
    if (s.last === 1 || s.p !== seat || s.k >= 8 || lastSignal !== null || relayTail >= 0 || rules.coded) continue;
    const remaining = discards.map((gone, id) =>
      counts[rank(id)] - gone - Number(rank(id) <= s.t[suit(id)])
    );
    const pool = remaining.slice();
    s.h.forEach((hand, player) => {
      if (player !== seat) for (const id of hand) pool[id]--;
    });
    // A remembered colour rank was public at clue time, just like the literal marks.
    const knowledge = entry.context.useSignal && remembersColour(rules, players)
      ? entry.context.possible : literalPossible;
    const law = distribution(knowledge[seat], pool);
    if (!law.total) continue;
    const { loss, tops } = material(s.t, remaining);
    const cards: PracticeCard[] = [];
    for (const [slot, row] of law.prob.entries()) {
      const possibilities = row.flatMap((weight, id) => weight > 0 ? [id] : []);
      if (!possibilities.length || (possibilities.length > 3 && !groupedFaces(possibilities))) continue;
      let explanation = possibilities.map(id => explain(id, loss[id], remaining, tops, s.t)).join(" ");
      if (possibilities.length > 3 && possibilities.every(id => loss[id] === 0)) {
        const reasons = new Set(possibilities.map(id => rank(id) <= s.t[suit(id)] ? "already built" :
          rank(id) > tops[suit(id)] ? "blocked by a missing rank" : "still available in another copy"));
        explanation = "Every possible card is " + new Intl.ListFormat("en", { type: "disjunction" }).format(reasons) + ".";
      }
      cards.push({
        slot: slot + 1,
        possibilities,
        weights: possibilities.map(id => row[id]),
        clue: knowledge !== literalPossible && possibilities.length === 1 && literalPossible[seat][slot].length > 1
          ? clueForCard(log, index, seat, slot, possibilities[0]) : undefined,
        losses: possibilities.map((id) => loss[id]),
        risk: possibilities.every((id) => loss[id] > 0) ? 1 :
          possibilities.reduce((sum, id) => sum + (loss[id] ? row[id] : 0), 0),
        expectedLoss: possibilities.reduce((sum, id) => sum + row[id] * loss[id], 0),
        explanation,
      });
    }
    for (const preferred of cards) {
      const bothRisky = preferred.risk > 0;
      if (bothRisky && (bestSafe || preferred.possibilities.length > 3)) continue;
      for (const other of cards) {
        if (!other.risk) continue;
        if (bothRisky && (other.possibilities.length > 3 ||
          other.expectedLoss - preferred.expectedLoss < 0.05 - 1e-9)) continue;
        const length = preferred.possibilities.length + other.possibilities.length;
        if (length >= (bothRisky ? shortestRisky : shortestSafe)) continue;
        const pair = [preferred, other];
        if (history?.decisions.size && history.decisions.has(decisionKey(pair))) continue;
        const exercise = {
          turn: index + 1, players, clues: s.k, stacks: s.t.slice(), discards: discards.slice(),
          safeSlot: bothRisky ? null : preferred.slot, preferredSlot: preferred.slot,
          cards: pair.sort((a, b) => a.slot - b.slot),
        };
        if (bothRisky) {
          bestRisky = exercise;
          shortestRisky = length;
        } else {
          bestSafe = exercise;
          shortestSafe = length;
          if (length === 2) return exercise;
        }
      }
    }
    // The selected turn is visited first. An automatic check keeps the
    // familiar zero-risk comparison whenever the game contains an unused one.
    if (index === selectedIndex && (bestSafe || bestRisky)) return bestSafe ?? bestRisky;
  }
  return bestSafe ?? bestRisky;
}
