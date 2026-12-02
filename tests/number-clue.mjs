// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  act, chooseBot, conventionSlot, evaluate, game, initEngine, memoryAdvice,
  rank, score, seatGuidelines, signalsAfter, snapshot, start, suit,
} from "../dist/core.js";
import { clueKnowledgePreview } from "../dist/table.js";
import { selectionHint } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function deal(enabled) {
  game.players = 5;
  game.strategyMode = "human";
  game.rules = seatGuidelines(5, "human");
  if (enabled) game.rules.numberPlay = true;
  game.useSignal = true;
  const original = Math.random;
  let seed = 7072529;
  try {
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    start();
  } finally {
    Math.random = original;
  }
}

test("only a single non-oldest 2–4 in the next hand requests a play", () => {
  deal(true);
  const state = { ...game.s, p: 4 };
  for (const value of [2, 3, 4]) {
    state.h = [[0, value - 1, 4, 5], ...game.s.h.slice(1)];
    const clue = ["rank", value, 0];
    assert.equal(conventionSlot(clue, state), 1);
    assert.deepEqual(signalsAfter(state, clue, null, -1, false), [-1, -1]);
    assert.equal(conventionSlot(clue, { ...state, last: 1 }), -1);
    assert.equal(conventionSlot(clue, { ...state, last: 2 }), 1);
    assert.equal(conventionSlot(["rank", value, 1], state), -1);
    state.h[0] = [value - 1, 0, 4, 5];
    assert.equal(conventionSlot(clue, state), -1);
    state.h[0] = [0, value - 1, 5 + value - 1, 4];
    assert.equal(conventionSlot(clue, state), -1);
  }
  state.h[0] = [2, 0, 4, 5];
  for (const value of [1, 5]) {
    assert.equal(conventionSlot(["rank", value, 0], state), -1);
  }
  assert.equal(conventionSlot(["color", 0, 0], state), 2);
});

for (const enabled of [false, true]) {
  test(`five-player deal 7072529 with number plays ${enabled ? "on" : "off"}`, () => {
    deal(enabled);
    const prefix = [["rank", 1, 4], ["rank", 1, 3], ["rank", 5, 3], ["play", 0]];
    for (const [i, move] of prefix.entries()) {
      if (i === 2) {
        // The sole two in the next hand is a yellow 2 on an empty stack.
        const row = evaluate().rows.find(({ a }) => a.join() === "rank,2,3");
        assert.equal(row.literalRestriction, "");
        if (enabled) {
          assert.match(row.focusRestriction, /miss/);
          assert.match(selectionHint(row, "focus"), /only match/);
        } else {
          assert.equal(row.focusRestriction, "");
        }
      }
      assert.deepEqual(chooseBot(), move);
      act(move);
    }
    // Blue 2 is playable. A newer blue 3 would be the focus of a colour clue.
    assert.deepEqual(game.s.h[0], [18, 16, 17, 7]);
    assert.equal(game.s.t[3], 1);
    const clue = ["rank", 2, 0];
    const expected = enabled ? clue : ["discard", 1];
    assert.deepEqual(chooseBot(), expected);
    assert.deepEqual(memoryAdvice().a, expected);
    const row = evaluate().rows.find(({ a }) => a.join() === clue.join());
    assert.equal(row.playSignal, enabled);
    assert.equal(row.focusRestriction, "");
    act(clue);
    assert.deepEqual(game.notes[0][1], [null, 2]);
    assert.equal(game.lastSignal, enabled ? 1 : null);
    if (enabled) {
      assert.deepEqual(chooseBot(), ["play", 1]);
      const before = score(game.s);
      act(chooseBot());
      assert.equal(score(game.s), before + 1);
      assert.equal(game.s.f, 3);
    }
  });
}

// Compare the displayed changes with the ones produced by committing the
// very same clue. The oracle uses the recipient’s before/after literal lists.
function checkKnowledgePreview(move) {
  const before = structuredClone(snapshot());
  const count = game.log.length;
  const html = clueKnowledgePreview(game.s, move, game.literalPossible);
  assert.deepEqual(snapshot(), before);
  assert.equal(game.log.length, count);
  const [type, value, target] = move;
  const alternative = structuredClone(game.s);
  const giver = game.s.p;
  [alternative.h[giver][0], alternative.d[0]] = [alternative.d[0], alternative.h[giver][0]];
  assert.equal(clueKnowledgePreview(alternative, move, game.literalPossible), html);
  act(move);
  const property = type === "color" ? suit : rank;
  const hit = [], miss = [];
  for (const [seat, hand] of game.literalPossible.entries()) {
    if (seat !== target) {
      assert.deepEqual(hand, before.literalPossible[seat]);
      continue;
    }
    for (const [i, possibilities] of hand.entries()) {
      if (possibilities.length === before.literalPossible[seat][i].length) continue;
      if (possibilities.every(id => property(id) === value)) hit.push(i + 1);
      else {
        assert.ok(possibilities.every(id => property(id) !== value));
        miss.push(i + 1);
      }
    }
  }
  const sentenceSlots = prefix => {
    const sentence = html.match(new RegExp(prefix + "[^.<]*", "i"))?.[0];
    if (!sentence) return [];
    return [...sentence.slice(sentence.indexOf("slot")).matchAll(/\d+/g)].map(match => Number(match[0]));
  };
  assert.deepEqual(sentenceSlots("Learns "), hit);
  assert.deepEqual(sentenceSlots("Rules out "), miss);
  assert.equal(html.includes("already known"), !hit.length && !miss.length);
  return html;
}

test("colour clue reports new matches and exclusions, then only a fresh draw's exclusion", () => {
  deal(false);
  const clue = ["color", 0, 1];
  assert.deepEqual(game.s.h[1], [23, 3, 1, 16]);
  assert.equal(clueKnowledgePreview(game.s, ["play", 0], game.literalPossible), "");
  assert.equal(clueKnowledgePreview(game.s, ["color", 3, game.s.p], game.literalPossible), "");
  assert.equal(clueKnowledgePreview({ ...game.s, k: 0 }, clue, game.literalPossible), "");
  assert.equal(clueKnowledgePreview(game.s, ["color", 2, 1], game.literalPossible), "");
  const redSlotsSwapped = structuredClone(game.s);
  [redSlotsSwapped.h[1][1], redSlotsSwapped.h[1][2]] = [redSlotsSwapped.h[1][2], redSlotsSwapped.h[1][1]];
  assert.equal(clueKnowledgePreview(redSlotsSwapped, clue, game.literalPossible),
    clueKnowledgePreview(game.s, clue, game.literalPossible));
  const first = checkKnowledgePreview(clue);
  assert.match(first, /Learns Red in slots 2 and 3/);
  assert.match(first, /Rules out Red in slots 1 and 4/);
  assert.doesNotMatch(first, /rank|White|Blue|Green|Yellow/i);
  act(["discard", 0]);
  assert.equal(game.s.h[1][3], 10); // New Green 1, seen only as not red.
  const partial = checkKnowledgePreview(clue);
  assert.doesNotMatch(partial, /Learns Red/);
  assert.match(partial, /Rules out Red in slot 4/);
  const repeat = checkKnowledgePreview(clue);
  assert.match(repeat, /already known.*agreement/i);
});

test("rank clue reports a new positive mark even when the older cards repeat", () => {
  deal(false);
  const clue = ["rank", 1, 4];
  assert.deepEqual(game.s.h[4], [4, 20, 10, 0]);
  const first = checkKnowledgePreview(clue);
  assert.match(first, /Learns rank 1/);
  assert.match(first, /Rules out rank 1 in slot 1/);
  for (const move of [["rank", 3, 2], ["rank", 2, 3], ["rank", 2, 0]]) act(move);
  assert.equal(game.s.p, 4);
  act(["discard", 0]);
  assert.equal(game.s.h[4][3], 10);
  const partial = checkKnowledgePreview(clue);
  assert.match(partial, /Learns rank 1 in slot 4/);
  assert.doesNotMatch(partial, /Rules out|Red|White|Blue|Green|Yellow/);
  assert.match(checkKnowledgePreview(clue), /already known/i);
});
