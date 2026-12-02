// SPDX-License-Identifier: GPL-3.0-only
import { counts, material, name, rank, suit, suits } from "./cards.js";
import { remembersColour } from "./conventions.js";
import { distribution } from "./probability.js";
import type { LogEntry } from "./types.js";

interface PracticeCard {
  slot: number;
  possibilities: number[];
  losses: number[];
  risk: number;
  expectedLoss: number;
  explanation: string;
}

export interface PersonalPracticeCase {
  turn: number;
  players: number;
  clues: number;
  stacks: number[];
  discards: number[];
  safeSlot: number;
  cards: PracticeCard[];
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
  log: readonly LogEntry[], seat: number, selectedIndex: number | null = null,
): PersonalPracticeCase | null {
  let best: PersonalPracticeCase | null = null;
  let shortest = Infinity;
  const indices = [...log.keys()];
  if (selectedIndex !== null && log[selectedIndex]) {
    indices.splice(selectedIndex, 1);
    indices.unshift(selectedIndex);
  }
  for (const index of indices) {
    const entry = log[index];
    const { s, discards, literalPossible, rules, lastSignal, relayTail, players } = entry.context;
    if (s.p !== seat || s.k >= 8 || lastSignal !== null || relayTail >= 0 || rules.coded) continue;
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
      if (!possibilities.length || possibilities.length > 3) continue;
      cards.push({
        slot: slot + 1,
        possibilities,
        losses: possibilities.map((id) => loss[id]),
        risk: possibilities.every((id) => loss[id] > 0) ? 1 :
          possibilities.reduce((sum, id) => sum + (loss[id] ? row[id] : 0), 0),
        expectedLoss: possibilities.reduce((sum, id) => sum + row[id] * loss[id], 0),
        explanation: possibilities.map((id) => explain(id, loss[id], remaining, tops, s.t)).join(" "),
      });
    }
    for (const safe of cards.filter((card) => !card.risk)) {
      for (const other of cards.filter((card) => card.risk > 0)) {
        const length = safe.possibilities.length + other.possibilities.length;
        if (length >= shortest) continue;
        shortest = length;
        best = {
          turn: index + 1, players, clues: s.k, stacks: s.t.slice(), discards: discards.slice(),
          safeSlot: safe.slot, cards: [safe, other].sort((a, b) => a.slot - b.slot),
        };
        if (shortest === 2) return best;
      }
    }
    // Prefer a comparison from the selected turn even when a later hand is simpler.
    if (index === selectedIndex && best) return best;
  }
  return best;
}
