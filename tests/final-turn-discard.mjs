// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  act, chooseBot, evaluate, game, initEngine, label, score, seatGuidelines, snapshot, start,
} from "../dist/core.js";
import { compareMoves, copyEvent, eventMarker, pileView, scoreBreakdown, oddsText, rankPair, reviewLessons, selectionHint, whatToLearn } from "../dist/review.js";

await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function replayToFinal(dealSeed, spendFuses = false) {
  let seed = dealSeed;
  game.players = 2;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  const random = Math.random;
  try {
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    start();
  } finally { Math.random = random; }
  for (let turn = 0; turn < 100 && game.s.last !== 1; turn++) {
    const miss = spendFuses && game.s.f > 1 && game.s.last < 0
      ? evaluate().rows.find(r => r.a[0] === "play" && r.playOdds === 0) : null;
    // Reproduce the original final hand even after the bot learned to defer this draw.
    const recorded = dealSeed === 42070029 && turn === 67 ? ["play", 0] : null;
    act(recorded ?? miss?.a ?? chooseBot());
  }
  assert.equal(game.s.last, 1);
}

for (const scenario of [
  { seed: 41000721, discard: 0, play: 4, odds: 1, score: 20, fuses: 3, hint: /certain point/, gain: "one" },
  { seed: 42070029, discard: 1, play: 4, odds: 1 / 3, score: 20, fuses: 2, hint: /spare fuse/, gain: "0.33" },
  { seed: 58040329, spendFuses: true, play: 0, odds: 1, score: 18, fuses: 1, hint: /certain point/, gain: "one" },
  { seed: 58129438, spendFuses: true, odds: .5, score: 23, fuses: 1 },
  { seed: 41030424, odds: 0, score: 23, fuses: 3 },
]) {
  test(`final discard on deal ${scenario.seed}, ${scenario.fuses} fuses and best odds ${scenario.odds}`, () => {
    replayToFinal(scenario.seed, scenario.spendFuses);
    assert.equal(score(game.s), scenario.score);
    assert.equal(game.s.f, scenario.fuses);
    const rows = evaluate().rows;
    const copySafe = rows.filter(r => r.a[0] === "discard" && r.focusCopyRisk === 0);
    const discard = scenario.discard === undefined ? copySafe[0] : copySafe.find(r => r.a[1] === scenario.discard);
    assert.ok(discard);
    assert.equal(discard.focusRated, false);
    const bestOdds = Math.max(...rows.filter(r => r.a[0] === "play").map(r => r.signalPlayOdds ?? r.playOdds));
    assert.ok(Math.abs(bestOdds - scenario.odds) < 1e-9);
    const hint = selectionHint(discard, "focus");
    if (scenario.hint) {
      assert.match(hint, scenario.hint);
      assert.doesNotMatch(hint, /slot|#/i);
    } else assert.equal(hint, "");
    const rated = evaluate(true).rows;
    const chosen = rated.find(r => r.a.join() === discard.a.join());
    assert.equal(selectionHint(chosen, "focus"), hint);
    const best = rated.filter(r => r.a[0] === "play").sort((a, b) => b.focus - a.focus)[0];
    if (scenario.seed === 42070029) {
      assert.ok(best.focus > chosen.focus);
      const missed = rated.find(r => r.a.join() === "play,4");
      assert.equal(missed.focus, best.focus);
      assert.equal(missed.focusDeal, chosen.focusDeal); // This equally strong slot missed.
      assert.ok(best.focusDeal > chosen.focusDeal);
    }
    act(chosen.a);
    const entry = game.log.at(-1);
    const review = whatToLearn(entry, chosen, "focus");
    if (scenario.gain) {
      assert.ok(review.includes(scenario.gain + " more point"));
      const slot = Number(review.match(/slot (\d+)/)?.[1]) - 1;
      assert.ok(rated.some(r => r.a[0] === "play" && r.a[1] === slot && r.focus === best.focus));
      assert.match(review, /clues ruled out losing a needed last copy/);
    } else assert.doesNotMatch(review, /more point/);
  });
}

test("the same final-turn evidence gives the same advice after a hidden swap", () => {
  replayToFinal(42070029);
  const state = game.s, hand = state.h[state.p], masks = game.possible[state.p];
  const record = () => {
    const rows = evaluate(true).rows;
    const discard = rows.find(r => r.a.join() === "discard,1");
    const entry = { s: state, rows, a: discard.a };
    return {
      hint: selectionHint(discard, "focus"),
      lesson: whatToLearn(entry, discard, "focus"),
      values: rows.filter(r => r.a[0] === "play").map(r => r.focus),
      revealed: rows.filter(r => r.a[0] === "play").map(r => r.focusDeal),
    };
  };
  const before = record();
  const missed = 4;
  const hit = before.revealed.findIndex((result, i) => result > before.revealed[missed] &&
    masks[i].includes(hand[missed]) && masks[missed].includes(hand[i]));
  assert.ok(hit >= 0);
  [hand[missed], hand[hit]] = [hand[hit], hand[missed]];
  game.cached = null;
  const after = record();
  assert.notDeepEqual(after.revealed, before.revealed);
  assert.deepEqual(after.values, before.values);
  assert.equal(after.hint, before.hint);
  assert.equal(after.lesson, before.lesson);
});

test("on one fuse the tutor accepts banking 23 and warns before risking the score", () => {
  replayToFinal(58129438, true);
  const banked = score(game.s);
  assert.equal(game.s.f, 1);
  assert.equal(banked, 23);
  for (const rated of [false, true]) {
    const rows = evaluate(rated).rows;
    for (const key of ["focus", "literal"]) {
      const banks = rows.filter(row => row.a[0] !== "play" && !row[key + "Restriction"]);
      assert.ok(banks.some(row => row.a[0] === "discard"));
      assert.ok(banks.some(row => row.a[0] === "rank" || row.a[0] === "color"));
      for (const row of banks) {
        assert.equal(selectionHint(row, key), "");
        if (rated) assert.equal(row[key], banked);
      }
      const plays = rows.filter(row => row.a[0] === "play");
      const odds = plays.map(row => (key === "literal" ? row.literalPlayOdds : row.signalPlayOdds) ?? row.playOdds);
      assert.equal(Math.max(...odds), 0.5);
      for (const [index, row] of plays.entries()) {
        const expected = (banked + 1) * odds[index];
        assert.ok(expected < banked);
        if (rated) assert.ok(Math.abs(row[key] - expected) < 1e-9);
        const hint = selectionHint(row, key);
        assert.match(hint, /last fuse/i);
        assert.match(hint, /los\w* (?:the |all )?23 points/i);
        assert.doesNotMatch(hint, /slot|#/i);
      }
    }
  }
});

test("both equally strong scoring plays on the final fuse are accepted", () => {
  replayToFinal(18670079, true);
  assert.equal(game.s.f, 1);
  assert.equal(score(game.s), 16);
  for (const rated of [false, true]) {
    const rows = evaluate(rated).rows;
    for (const key of ["focus", "literal"]) {
      for (const slot of [2, 3]) {
        const row = rows.find(r => r.a[0] === "play" && r.a[1] === slot);
        const odds = (key === "literal" ? row.literalPlayOdds : row.signalPlayOdds) ?? row.playOdds;
        assert.equal(odds, 1);
        assert.equal(row[key + "Restriction"], "");
        if (rated) assert.equal(row[key], 17);
        assert.equal(selectionHint(row, key), "");
      }
    }
  }
});

test("final discards tie in value despite different copies, risks and reveals", () => {
  for (const [seed, banked, bestDiscardRank, hindsightRank] of [
    [58129438, 23, 1, 2], // A blind play could score, but loses value before the reveal.
    [58040329, 18, 2, 2], // A known play gains a point.
  ]) {
    replayToFinal(seed, true);
    assert.equal(score(game.s), banked);
    for (const rated of [false, true]) {
      const rows = evaluate(rated).rows.filter(row => row.a[0] === "discard");
      assert.equal(rows.length, game.s.h[game.s.p].length);
      for (const key of ["literal", "focus"]) {
        assert.ok(rows.some(row => row[key + "CopyRisk"] === 0));
        assert.ok(rows.some(row => row[key + "CopyRisk"] > 0));
        for (const row of rows) {
          assert.equal(row[key + "Restriction"], "");
          if (!rated) continue;
          assert.equal(row[key], banked);
          assert.equal(row[key + "Deal"], banked);
          assert.equal(row[key + "Rank"], bestDiscardRank);
          assert.equal(row[key + "DealRank"], hindsightRank);
        }
      }
    }
  }
});

test("last-turn White 4 remains a real last copy but its discard banks 19", () => {
  replayToFinal(18670553, true);
  assert.equal(score(game.s), 19);
  const rows = evaluate(true).rows;
  const chosen = rows.find(row => row.a.join() === "discard,0");
  assert.equal(game.s.h[game.s.p][0], 23); // White 4.
  for (const key of ["literal", "focus"]) {
    assert.equal(chosen[key + "CopyRisk"], 1);
    assert.equal(chosen[key + "CopyLoss"], 2);
    assert.equal(chosen[key + "Rank"], 1);
    assert.equal(selectionHint(chosen, key), "");
    assert.match(oddsText(chosen, key), /Every discard ends the game at 19/);
  }
  act(chosen.a);
  const entry = game.log.at(-1);
  assert.equal(score(game.s), 19);
  assert.equal(game.s.last, 0);
  assert.deepEqual(copyEvent(entry), { c: 23, last: true, reachable: true, loss: 2 });
  for (const key of ["literal", "focus"]) {
    const lesson = whatToLearn(entry, chosen, key);
    assert.match(lesson, /Every discard ends the game at 19/);
    assert.doesNotMatch(lesson, /put .+ points out of reach|safer discard/i);
    assert.match(oddsText(chosen, key, entry.context.rules, rows, entry.s), /Every discard ends the game at 19/);
  }
});

test("literal replay compares the same legal moves regardless of action or table policy", () => {
  replayToFinal(58129438, true);
  const rows = evaluate(true).rows;
  const context = snapshot();
  const state = context.s;
  const plays = [
    { row: rows.find(r => r.a.join() === "play,1"), before: 12, after: 13 },
    { row: rows.find(r => r.a.join() === "play,3"), before: 13, after: 1 },
  ];
  assert.equal(rows.length, 16);
  let referenceTable;
  for (const human of [false, true]) {
    const frozen = { ...context, rules: { ...context.rules, human } };
    for (const chosen of rows) {
      const entry = { a: chosen.a, s: state, context: frozen, rows };
      const table = compareMoves(entry, "literal");
      assert.equal(table.split("<tr><td>").length - 1, 16);
      assert.doesNotMatch(table, /Outside policy|Outside code/);
      referenceTable ??= table;
      assert.equal(table, referenceTable);
    }
    for (const { row, before, after } of plays) {
      const entry = { a: row.a, s: state, context: frozen, rows };
      assert.equal(1 + rows.filter(other => other.literal > row.literal + 1e-9).length, before);
      assert.equal(1 + rows.filter(other => other.literalDeal > row.literalDeal + 1e-9).length, after);
      const cells = "<td>" + label(state, row.a) + "</td><td>" + before + "</td><td>" + after + "</td>";
      assert.ok(referenceTable.includes(cells));
      const rank = "#" + before + " of 16 legal moves";
      const lessons = reviewLessons(entry, row, "literal");
      assert.ok(lessons.includes("Your move " + rank));
      assert.ok(lessons.includes("Your move #" + after + " of 16"));
      assert.doesNotMatch(lessons, /outside the agreement|requires better odds/i);
      const pair = rankPair(row, rows, true, "literal", human);
      assert.ok(pair.includes(rank));
      assert.ok(pair.includes("#" + after + " of 16"));
      assert.doesNotMatch(pair, /outside policy|outside agreement/i);
      const preview = rankPair(row, rows, false, "literal", human);
      assert.ok(preview.includes(rank));
      assert.ok(preview.includes("In hindsight</small><b>—</b>"));
      const lesson = whatToLearn(entry, row, "literal");
      assert.match(lesson, after === 1 ? /ranked first after the reveal/ : /miss used the last fuse/i);
      assert.match(lessons, /data-skill="last-fuse"/);
      if (after === 1) {
        assert.match(lesson, /16.7% chance of scoring meant an average finish of 4/);
        assert.match(lesson, /guaranteed 23/);
      }
      assert.ok(row.focusRestriction);
      assert.ok(compareMoves(entry, "focus").includes("<td>" + label(state, row.a) + "</td><td>Outside policy</td>"));
      assert.ok(rankPair(row, rows, true, "focus", human).includes("outside policy"));
    }
  }
});

// Seed 22 includes an early play signal and, later, two equally likely threes.
// Two actual misplays spent the first two fuses before either decision.
const oneFuseActions = [
  ["rank",1,1],["play",0],["rank",1,1],["play",1],["rank",5,1],["play",0],
  ["color",2,1],["play",2],["rank",3,1],["color",2,0],["play",0],["rank",5,0],
  ["discard",4],["discard",1],["rank",5,1],["discard",1],["color",1,1],["play",4],
  ["discard",0],["color",1,0],["play",2],["color",2,0],["play",4],["rank",4,0],
  ["play",2],["discard",1],["rank",4,1],["discard",1],["discard",3],["color",1,0],
  ["play",4],["discard",4],["play",0],["play",0],["color",3,1],["play",4],
  ["color",0,1],["play",4],["discard",2],["color",4,0],["play",3],["discard",1],
  ["color",4,1],["play",3],["discard",1],["rank",3,0],
];

function oneFuseTurn(turn, t) {
  let seed = 22;
  t.mock.method(Math, "random", () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  game.players = 2;
  game.strategyMode = "human";
  game.rules = seatGuidelines(2, "human");
  game.useSignal = true;
  start();
  for (const a of oneFuseActions.slice(0, turn - 1)) act(a);
  assert.equal(game.s.p, 0);
  assert.equal(game.s.f, 1);
  assert.equal(game.s.last, -1);
}

test("midgame fuse hints and odds use the selected clue agreement before the player commits", t => {
  oneFuseTurn(11, t);
  assert.equal(score(game.s), 2);
  const { rows } = evaluate();
  const signalled = rows.find(r => r.a.join() === "play,0");
  const other = rows.find(r => r.a.join() === "play,1");
  assert.equal(signalled.playOdds, 2 / 9);
  assert.equal(signalled.signalPlayOdds, 1);
  for (const humanRule of [false, true]) {
    assert.doesNotMatch(selectionHint(signalled, "focus", humanRule), /end.*at zero/);
    assert.equal(selectionHint(signalled, "literal", humanRule), "77.8% chance to miss. A miss ends the game at zero.");
    assert.match(selectionHint(other, "focus", humanRule), /65\.6% chance to miss.*Another slot is certain to score/);
    assert.doesNotMatch(selectionHint(other, "literal", humanRule), /certain to score/);
  }
  const originalState = structuredClone(game.s);
  game.s.f = 2;
  assert.doesNotMatch(oddsText(signalled, "focus", game.rules, rows, originalState), /ends the game at zero/);
  assert.match(oddsText(signalled, "literal", game.rules, rows, originalState), /77\.8% chance this play ends the game at zero/);
  assert.doesNotMatch(oddsText(signalled, "literal", game.rules, rows, game.s), /ends the game at zero/);
  assert.doesNotMatch(selectionHint(signalled, "literal"), /ends the game at zero/);
});

test("swapping a legal hidden face preserves one-fuse warnings for a coin flip, a miss and a sure play", t => {
  oneFuseTurn(47, t);
  assert.equal(score(game.s), 14);
  assert.equal(game.s.d.length, 13);
  const warnings = () => {
    const { rows, own } = evaluate();
    const play = slot => rows.find(row => row.a.join() === "play," + slot);
    assert.equal(own[3][17], .5); // Blue 3.
    assert.equal(own[3][22], .5); // White 3.
    assert.deepEqual([play(3).playOdds, play(0).playOdds, play(1).playOdds], [.5, 0, 1]);
    return ["focus", "literal"].map(lens => {
      assert.equal(selectionHint(play(3), lens), "50% chance to miss. A miss ends the game at zero. Another slot is certain to score.");
      assert.equal(selectionHint(play(0), lens), "This play will miss and end the game at zero. Another slot is certain to score.");
      assert.doesNotMatch(selectionHint(play(1), lens), /ends? the game at zero/);
      assert.match(oddsText(play(0), lens), /100% chance this play ends the game at zero/);
      assert.doesNotMatch(oddsText(play(1), lens), /ends the game at zero/);
      return oddsText(play(3), lens);
    });
  };
  const before = warnings();
  const deckSlot = game.s.d.indexOf(17);
  assert.ok(deckSlot >= 0);
  assert.equal(game.s.h[0][3], 22);
  [game.s.d[deckSlot], game.s.h[0][3]] = [game.s.h[0][3], game.s.d[deckSlot]];
  game.cached = null;
  assert.deepEqual(warnings(), before);
});

test("a missed last-copy play on the final turn costs a fuse without a second points penalty", () => {
  for (const fuses of [1, 3]) {
    replayToFinal(84);
    const state = game.s;
    assert.equal(score(state), 18);
    assert.equal(state.h[state.p][2], 9); // Yellow 5 with Yellow built to 2.
    state.f = fuses;
    game.cached = null;
    const before = pileView(state, game, game.log.length).split("</summary>")[0];
    const chosen = evaluate(true).rows.find(row => row.a.join() === "play,2");
    act(chosen.a);
    const entry = game.log.at(-1);
    assert.equal(copyEvent(entry).loss, 1);
    assert.equal(score(game.s), fuses === 1 ? 0 : 18);
    const summary = pileView(game.s, game, game.log.length).split("</summary>")[0];
    assert.equal(summary.split(" · ").at(-1), before.split(" · ").at(-1));
    assert.match(eventMarker(entry), fuses === 1 ? /last fuse used/ : /spare fuse used/);
    assert.match(scoreBreakdown(), /before the missed play ended the game/);
    assert.doesNotMatch(scoreBreakdown(), /Turn 73 · [^<]*Yellow 5/);
    for (const key of ["literal", "focus"]) {
      const text = whatToLearn(entry, chosen, key);
      assert.match(text, /chance to score/);
      assert.match(text, fuses === 1 ? /reset the score to zero/ : /finished on 18\/25/);
    }
  }
});
