// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { counts, game, initEngine, moves, next, over, rank, score, suit } from "../dist/core.js";
import { finalTurnOrder, lastDrawPreview } from "../dist/table.js";
import { best, scoreBreakdown } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

// Final draws from three-player deals 36906330 and 37110314, respectively.
const forced = {
  p: 0, h: [[20, 2, 5, 3, 20], [4, 1, 0, 6, 24], [18, 3, 21, 15, 8]],
  d: [], t: [1, 5, 5, 5, 4], k: 1, f: 3, last: 3,
};
const recoverable = {
  p: 2, h: [[19, 16, 1, 20, 14], [23, 15, 10, 18, 10], [13, 7, 3, 15, 11]],
  d: [], t: [5, 5, 4, 3, 5], k: 0, f: 3, last: 3,
};
function pile(board) {
  const visible = board.h.flat().concat(board.d);
  return Array.from({ length: 25 }, (_, id) => counts[rank(id)] -
    Number(rank(id) <= board.t[suit(id)]) - visible.filter((card) => card === id).length);
}
function review(start, actions) {
  game.players = start.h.length;
  game.log = [];
  let s = start;
  for (const a of actions) {
    game.log.push({ s, a, rows: [], context: { discards: pile(s), useSignal: false } });
    s = next(s, a);
  }
  game.s = s;
  game.discards = pile(s);
  return scoreBreakdown();
}
function exhaustive(s) {
  return over(s) ? score(s) : Math.max(...moves(s).map((a) => exhaustive(next(s, a))));
}

test("seat order limits the final draw even when every move preserves its exact maximum", () => {
  assert.equal(exhaustive(forced), 21);
  assert.equal(best(forced), 21);
  const text = review(forced, [["color", 4, 1], ["play", 4], ["discard", 2]]);
  assert.match(text, /highest possible finish was 21\/25/);
  assert.match(text, /team reached that score/);
  assert.doesNotMatch(text, /first move that lowered/);
});

test("the hindsight link points to the first move that reduced the achievable finish", () => {
  assert.equal(exhaustive(recoverable), 24);
  const text = review(recoverable, [["discard", 0], ["color", 3, 1], ["play", 3]]);
  assert.match(text, /Team score · 23\/25/);
  assert.match(text, /highest possible finish was 24\/25/);
  assert.match(text, /data-turn="1">Turn 2<\/button>.*hindsight maximum, from 24 to 23/);
});

test("practice may stop before the final draw, exactly on it, or during the last round", () => {
  const early = { ...forced, d: [0], last: -1 };
  assert.doesNotMatch(review(early, []), /<summary>Final draw/);
  for (const actions of [[], [["color", 4, 1]]]) {
    const text = review(forced, actions);
    assert.match(text, /highest possible finish was 21\/25/);
    assert.match(text, /still possible when practice stopped/);
    assert.doesNotMatch(text, /team reached that score/);
  }
});

test("a final fuse loss ends the game immediately and can erase previously built points", () => {
  const text = review({ ...forced, f: 1 }, [["play", 0]]);
  assert.match(text, /Team score · 0\/25/);
  assert.match(text, /20 points built/);
  assert.match(text, /third blown fuse reset the score to zero/);
  assert.match(text, /Turn 1<\/button>.*hindsight maximum, from 21 to 0/);
});

test("the final order follows each legal turn through the last drawer at every table size", () => {
  for (const size of [2, 3, 4, 5]) {
    game.humanCount = size;
    for (let drawer = 0; drawer < size; drawer++) {
      const handSize = size < 4 ? 5 : 4;
      const h = Array.from({length: size}, (_, p) =>
        Array.from({length: handSize}, (_, slot) => p * 5 + slot));
      const before = { p: drawer, h, d: [0], t: [0, 0, 0, 0, 0], k: 6, f: 3, last: -1 };
      assert.equal(finalTurnOrder({...before, d: [0, 5]}), "");
      assert.match(finalTurnOrder(before), /Whoever draws it takes the last turn/);
      let s = next(before, ["discard", 0]);
      const ordered = Array.from({length: size}, (_, i) => (drawer + i + 1) % size);
      const namesAfterDraw = ordered.map(p => "Player " + (p + 1)).join(", then ");
      for (const action of ["play", "discard"]) {
        assert.ok(lastDrawPreview(before, [action, 0]).includes(namesAfterDraw));
      }
      assert.match(lastDrawPreview(before, ["rank", 1, ordered[0]]), /leaves the last card in the deck/);
      assert.equal(lastDrawPreview(s, ["play", 0]), "");
      for (let i = 0; i < size; i++) {
        const remaining = ordered.slice(i);
        assert.equal(s.p, remaining[0]);
        const names = remaining.map(p => "Player " + (p + 1)).join(", then ");
        assert.equal(finalTurnOrder(s), (remaining.length === 1 ? "Last turn" : "Final " + remaining.length + " turns") + " · " + names);
        const target = (s.p + 1) % size;
        s = next(s, ["rank", rank(s.h[target][0]), target]);
      }
      assert.ok(over(s));
      assert.equal(finalTurnOrder(s), "");
    }
  }
  game.humanCount = 1;
  assert.equal(finalTurnOrder({...forced, p: 2}), "Final 3 turns · Bea, then You, then Alex");
});
