// SPDX-License-Identifier: GPL-3.0-only
import type { Distribution } from "./types.js";

// Count ordered hands of physical cards. Each mask records which hand slots have been filled.
export function distribution(
  allowed: number[][],
  pool: number[],
): Distribution {
  const size = 1 << allowed.length, full = size - 1;
  const deck = pool.flatMap((n, c) => Array(n).fill(c));
  const masks = deck.map((c) =>
    allowed.reduce(
      (mask, list, i) => list.includes(c) ? mask | (1 << i) : mask,
      0,
    )
  );
  const prefix = [new Float64Array(size)];
  prefix[0][0] = 1;
  for (const mask of masks) {
    const prev = prefix[prefix.length - 1], next = prev.slice();
    for (let state = 0; state < size; state++) {
      if (prev[state]) {
        for (
          let bits = mask & ~state;
          bits;
          bits &= bits - 1
        ) next[state | (bits & -bits)] += prev[state];
      }
    }
    prefix.push(next);
  }
  const total = prefix[deck.length][full],
    prob = allowed.map(() => Array<number>(25).fill(0));
  let suffix = new Float64Array(size);
  suffix[full] = 1;
  for (let j = deck.length - 1; j >= 0; j--) {
    const next = suffix.slice();
    for (let state = 0; state < size; state++) {
      for (let bits = masks[j] & ~state; bits; bits &= bits - 1) {
        const bit = bits & -bits, ways = suffix[state | bit];
        next[state] += ways;
        prob[Math.log2(bit)][deck[j]] += prefix[j][state] * ways;
      }
    }
    suffix = next;
  }
  function sample(random: () => number) {
    let state = full;
    const hand = Array<number>(allowed.length), rest = [];
    for (let j = deck.length - 1; j >= 0; j--) {
      let ticket = random() * prefix[j + 1][state] - prefix[j][state],
        picked = 0;
      for (let bits = state & masks[j]; ticket >= 0 && bits; bits &= bits - 1) {
        const bit = bits & -bits;
        ticket -= prefix[j][state ^ bit];
        if (ticket < 0) {
          picked = bit;
          break;
        }
      }
      if (picked) {
        hand[Math.log2(picked)] = deck[j];
        state ^= picked;
      } else rest.push(deck[j]);
    }
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return { hand, deck: rest };
  }
  return { total, prob: prob.map((row) => row.map((n) => n / total)), sample };
}
export function chance(row: number[], predicate: (c: number) => boolean) {
  return row.reduce((n, w, c) => n + (predicate(c) ? w : 0), 0);
}
// same physical multiset has the same multiplicity, including duplicate ranks.
export function visitOrders(
  counts: number[],
  allowed: number[],
  visit: (hand: number[]) => void,
) {
  const cards = counts.flatMap((n, c) => n ? [c] : []), hand: number[] = [];
  function fill(i: number) {
    if (i === allowed.length) {
      visit(hand);
      return;
    }
    for (const c of cards) {
      if (counts[c] && (allowed[i] & (1 << c))) {
        counts[c]--;
        hand[i] = c;
        fill(i + 1);
        counts[c]++;
      }
    }
  }
  fill(0);
}
export const endOddsCache = new Map<string, number[]>();
export function endPlayOdds(
  available: number[],
  masks: number[],
  ready: number,
) {
  const present = available.flatMap((n, c) => n ? [c * 8 + n] : []).join(",");
  const key = present + "|" + masks.join(",") + "|" + ready;
  if (endOddsCache.has(key)) return endOddsCache.get(key)!;
  const odds = masks.map(() => 0);
  let n = 0;
  visitOrders(available, masks, (hand) => {
    n++;
    hand.forEach((c, i) => {
      if (ready & (1 << c)) odds[i]++;
    });
  });
  const result = odds.map((v) => v / n);
  if (endOddsCache.size >= 4000) endOddsCache.clear();
  endOddsCache.set(key, result);
  return result;
}
