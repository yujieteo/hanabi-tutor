// SPDX-License-Identifier: GPL-3.0-only
import type { Move } from "./types.js";

export const suits = ["Red", "Yellow", "Green", "Blue", "White"],
  icons = ["◆", "☀", "♣", "●", "✦"],
  inks = ["#b62037", "#ffdb35", "#17612c", "#174ab6", "#ffffff"],
  faces = ["#fff", "#21201c", "#fff", "#fff", "#21201c"],
  counts = [0, 3, 2, 2, 2, 1];
export const suit = (c: number) => Math.floor(c / 5),
  rank = (c: number) => c % 5 + 1,
  name = (c: number) => suits[suit(c)] + " " + rank(c),
  copy = <T>(value: T): T => structuredClone(value);
export function groupedFaces(ids: readonly number[]): string | undefined {
  if (ids.length < 4) return;
  if (ids.every(id => rank(id) === rank(ids[0]))) {
    const colours = ids.length === suits.length ? "any colour" : ids.map(id => suits[suit(id)]).join(", ");
    return "Rank " + rank(ids[0]) + " · " + colours;
  }
  if (ids.every(id => suit(id) === suit(ids[0]))) {
    return suits[suit(ids[0])] + " · " + (ids.length === 5 ? "any rank" : "ranks " + ids.map(rank).join(", "));
  }
}

// A clue giver and recipient both see every hand except their own two.
export function sharedUnseenCopies(remaining: number[], hands: number[][], viewer: number, holder: number) {
  const copies = remaining.slice();
  for (const [seat, hand] of hands.entries()) {
    if (seat !== viewer && seat !== holder) {
      for (const card of hand) copies[card]--;
    }
  }
  return copies;
}

export const colours = 5;
export function material(stacks: number[], remaining: number[]) {
  const tops = stacks.map((top, i) => {
    while (top < 5 && remaining[i * 5 + top] > 0) top++;
    return top;
  });
  const loss = remaining.map((n, c) =>
    n === 1 && rank(c) > stacks[suit(c)]
      ? Math.max(0, tops[suit(c)] - rank(c) + 1)
      : 0
  );
  return { tops, loss, ceiling: tops.reduce((a, b) => a + b, 0) };
}
export const allMask = (1 << 25) - 1;
export const colourMasks = suits.map((_, i) => 31 << (5 * i));
export const rankMasks = Array.from(
  { length: 6 },
  (_, r) =>
    r
      ? Array.from({ length: 5 }, (_, i) => 1 << (5 * i + r - 1)).reduce(
        (a, b) => a | b,
        0,
      )
      : 0,
);
export function maskFor(type: Move[0], x: number) {
  return type === "rank" ? rankMasks[x] : colourMasks[x];
}
export function updateKnowledge(
  hand: number[],
  cards: number[],
  type: Move[0],
  x: number,
) {
  const mask = maskFor(type, x);
  for (let i = 0; i < hand.length; i++) {
    hand[i] &= mask & (1 << cards[i]) ? mask : ~mask;
  }
}
