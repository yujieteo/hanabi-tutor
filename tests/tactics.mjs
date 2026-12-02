// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { counts, material, rank, suits } from "../dist/cards.js";
import { shade } from "../dist/table.js";
import { initEngine, next, over, score } from "../dist/engine.js";
import { solvedRememberedColour, chooseTactic, initialTactics, nextTactic, reviewTactic, startEndgame, startLastFuse, startSetupHand, startRecipientHand, leaveEndgame, startRememberedColour, leaveRememberedColour, startTurnCount, leaveTurnCount, tacticsView } from "../dist/tactics.js";

// Expected actions come from the stacks, public copy counts and table agreement
// in each position. Match the card or clue so button order can change.
const solutions = [
  ["Red 1", "Green 3", "A 4 that could be Red or White"],
  ["Blue 2", "Red 2 or Red 3", "A 2 that could be Yellow or Blue"],
  ["White 3", "Red 5", "Green 4"],
  ["Slot 3", "Clue Green", "Clue White"],
  ["Blue 3 or Blue 4", "Green 3, Green 4 or Green 5", "Blue 3 or Blue 5"],
];

function visibleFaces(contents) {
  return [...contents.matchAll(/class="tactic-colour">([^<]+)<\/span>\s*<span class="tactic-rank">(\d+)</g)]
    .map(([, colour, rank]) => colour + " " + rank);
}

function option(state, label) {
  const choices = [...tacticsView(state).matchAll(/<button\b([^>]*\bdata-choice="(\d+)"[^>]*)>([\s\S]*?)<\/button>/g)];
  assert.equal(choices.length, 2);
  const match = choices.find(([, attributes, , content]) => {
    const name = attributes.match(/aria-label="([^"]+)"/)?.[1];
    return name === label || name?.startsWith(label + ", ") || content === label;
  });
  assert.ok(match, "Expected choice: " + label);
  return Number(match[2]);
}

function resume(state) {
  const restored = initialTactics(JSON.stringify(state));
  assert.deepEqual(restored, state);
  assert.equal(tacticsView(restored), tacticsView(state));
  return restored;
}

test("damaged or out-of-range progress opens a fresh guided hand", (t) => {
  t.mock.method(Math, "random", () => 0.75);
  for (const saved of [undefined, "", "[", "null", "1", "[]", "{}",
    '{"level":-1,"hand":0,"choice":null}', '{"level":6,"hand":0,"choice":null}',
    '{"level":1,"hand":3,"choice":null}', '{"level":1,"hand":0,"choice":2}',
    '{"level":5,"hand":1,"choice":null}', '{"level":5,"hand":0,"choice":1}',
    '{"level":2,"hand":0,"choice":null,"flipped":"false"}',
    '{"level":"2","hand":0,"choice":null}', '{"level":0,"hand":0.5,"choice":1}']) {
    assert.deepEqual(initialTactics(saved), initialTactics());
  }
});

test("all five tactics require an unassisted check and preserve progress at each step", (t) => {
  t.mock.method(Math, "random", () => 0.75);
  let state = initialTactics();
  for (const [level, [guided, firstCheck, secondCheck]] of solutions.entries()) {
    assert.equal(state.level, level);
    assert.equal(state.hand, 0);
    assert.equal(state.choice, null);
    assert.deepEqual(nextTactic(state), state);
    assert.deepEqual(chooseTactic(state, -1), state);
    const guideChoice = option(state, guided);
    const incorrect = resume(chooseTactic(state, 1 - guideChoice));
    assert.deepEqual(incorrect.missed, Array.from({ length: level + 1 }, (_, i) => i));
    assert.match(tacticsView(incorrect), /Look again/);
    assert.deepEqual(chooseTactic(incorrect, guideChoice), incorrect);
    state = nextTactic(incorrect);
    assert.equal(state.hand, 0);
    state = resume(nextTactic(chooseTactic(state, guideChoice)));
    assert.equal(state.level, level);
    assert.match(tacticsView(state), /Your check/);
    assert.doesNotMatch(tacticsView(state), /id="tactic-feedback"/);
    const checkChoice = option(state, firstCheck);
    const direct = nextTactic(chooseTactic(state, checkChoice));
    assert.equal(direct.level, level + 1);
    const firstFacts = tacticsView(state);
    state = resume(nextTactic(chooseTactic(state, 1 - checkChoice)));
    assert.equal(state.level, level);
    assert.notEqual(tacticsView(state), firstFacts);
    assert.doesNotMatch(tacticsView(state), /id="tactic-feedback"/);
    const alternateChoice = option(state, secondCheck);
    const solved = resume(chooseTactic(state, alternateChoice));
    assert.match(tacticsView(solved), /Correct/);
    state = resume(nextTactic(solved));
    assert.deepEqual(state, direct);
  }
  assert.match(tacticsView(state), /Five tactics complete/);
  assert.doesNotMatch(tacticsView(state), /data-click="tactic-choice"/);
  assert.deepEqual(nextTactic(state), state);
  assert.deepEqual(chooseTactic(state, 0), state);
});

test("displayed order is independent of the solution and fixed while resuming a hand", (t) => {
  const rng = t.mock.method(Math, "random", () => 0.1);
  const first = initialTactics();
  rng.mock.mockImplementation(() => 0.9);
  const second = initialTactics();
  assert.notEqual(option(first, "Red 1"), option(second, "Red 1"));
  for (const state of [first, second]) {
    const correct = option(state, "Red 1");
    const chosen = chooseTactic(state, correct);
    assert.equal(option(chosen, "Red 1"), correct);
    assert.equal(option(initialTactics(JSON.stringify(chosen)), "Red 1"), correct);
    assert.equal(nextTactic(chosen).hand, 1);
  }
});

function finishCourse(missChecks) {
  let state = initialTactics();
  for (const [guide, first, alternate] of solutions) {
    state = nextTactic(chooseTactic(state, option(state, guide)));
    const answer = option(state, first);
    if (missChecks) {
      state = nextTactic(chooseTactic(state, 1 - answer));
      state = nextTactic(chooseTactic(state, option(state, alternate)));
    } else {
      state = nextTactic(chooseTactic(state, answer));
    }
  }
  return state;
}

test("a perfect course finishes without a review prompt", () => {
  const completed = resume(finishCourse(false));
  assert.deepEqual(completed.missed, []);
  assert.equal(completed.reviewing, false);
  assert.doesNotMatch(tacticsView(completed), /data-click="tactic-review"/);
  assert.deepEqual(reviewTactic(completed), completed);
});

test("targeted review independently clears each missed skill on a fresh hand", () => {
  let state = resume(finishCourse(true));
  const reviewSolutions = ["Blue 2 or Yellow 1", "White 1 or White 4", "Red 4", "Clue Yellow", "The red card"];
  for (const [i, correctLabel] of reviewSolutions.entries()) {
    const remaining = solutions.map((_, index) => index).slice(i);
    assert.deepEqual(state.missed, remaining);
    assert.match(tacticsView(state), /data-click="tactic-review"/);
    const fresh = resume(reviewTactic(state));
    assert.equal(fresh.reviewing, true);
    assert.equal(fresh.hand, 3);
    assert.doesNotMatch(tacticsView(fresh), /id="tactic-feedback"/);
    const answer = option(fresh, correctLabel);
    const cleared = resume(nextTactic(chooseTactic(fresh, answer)));
    assert.equal(cleared.reviewing, false);
    assert.deepEqual(cleared.missed, remaining.slice(1));

    const miss = resume(chooseTactic(fresh, 1 - answer));
    assert.deepEqual(miss.missed, remaining);
    assert.match(tacticsView(miss), /Look again/);
    assert.deepEqual(chooseTactic(miss, answer), miss);
    const changed = resume(nextTactic(miss));
    assert.equal(changed.reviewing, true);
    assert.deepEqual(changed.missed, remaining);
    assert.notEqual(changed.hand, fresh.hand);
    assert.doesNotMatch(tacticsView(changed), /id="tactic-feedback"/);
    state = resume(nextTactic(chooseTactic(changed, option(changed, solutions[i][changed.hand]))));
    assert.deepEqual(state.missed, cleared.missed);
    assert.equal(state.reviewing, false);
    assert.equal(state.level, solutions.length);
  }
  assert.doesNotMatch(tacticsView(state), /data-click="tactic-review"/);
});

test("a saved clue choice still refers to the same hand slot in either displayed order", () => {
  for (const flipped of [false, true]) {
    for (const correct of [false, true]) {
      // v1.8 stored the index of the shuffled button list.
      const previousChoice = Number(correct !== flipped);
      const saved = { level: 3, hand: 0, choice: previousChoice, flipped,
        missed: correct ? [] : [3], reviewing: false };
      const restored = initialTactics(JSON.stringify(saved));
      assert.equal(option(restored, correct ? "Slot 3" : "Slot 1"), previousChoice);
      assert.match(tacticsView(restored), correct ? />Correct</ : />Look again</);
      assert.equal(nextTactic(restored).hand, correct ? 1 : 0);
    }
  }
});

test("sender clue checks present the teammate's actual slots in physical order", () => {
  const positions = [
    ["Blue 2", "Blue 4", "Green 2", "Yellow 1"],
    ["Red 3", "White 4", "Red 5", "White 2"],
    ["Green 2", "Yellow 5", "Green 4", "Yellow 3"],
  ];
  for (const [i, faces] of positions.entries()) {
    const hand = i + 1, reviewing = hand === 3;
    for (const flipped of [false, true]) {
      const state = initialTactics(JSON.stringify({ level: reviewing ? 5 : 3, hand,
        choice: null, flipped, missed: reviewing ? [3] : [], reviewing }));
      const before = tacticsView(state);
      const row = before.match(/<ol\b[^>]*class="[^"]*\btactic-hand\b[^"]*"[^>]*>([\s\S]*?)<\/ol>/);
      assert.ok(row, "Expected an ordered teammate hand");
      const slots = [...row[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)];
      assert.equal(slots.length, faces.length);
      for (const [index, face] of faces.entries()) {
        const card = slots[index][0];
        const [colour, rank] = face.split(" ");
        assert.ok(card.includes('class="tactic-slot">Slot ' + (index + 1) + '<'));
        assert.ok(card.includes('class="tactic-colour">' + colour + '<'));
        assert.ok(card.includes('class="tactic-rank">' + rank + '<'));
        assert.ok(!card.includes('data-click="tactic-choice"'));
        assert.ok(!card.includes('>Clued<'));
      }
      assert.doesNotMatch(before, /id="tactic-feedback"/);
    }
  }
});

test("a colour clue marks exactly its matches after the choice and after resuming", () => {
  const hands = [
    [["Green", [3]], ["Blue", [1, 2]]],
    [["Red", [1, 3]], ["White", [2, 4]]],
    [["Yellow", [2, 4]], ["Green", [1, 3]]],
  ];
  for (const [i, candidates] of hands.entries()) {
    const hand = i + 1, reviewing = hand === 3;
    for (const flipped of [true, false]) {
      const fresh = initialTactics(JSON.stringify({level: reviewing ? 5 : 3, hand, choice:null,
        reviewing, missed:reviewing ? [3] : [], flipped}));
      assert.ok(!tacticsView(fresh).includes('data-marked="true"'));
      const facesBefore = visibleFaces(tacticsView(fresh));
      for (const [colour, slots] of candidates) {
        const picked = chooseTactic(fresh, option(fresh, "Clue " + colour));
        const html = tacticsView(initialTactics(JSON.stringify(picked)));
        assert.deepEqual(visibleFaces(html), facesBefore);
        const marked = [...html.matchAll(/<li>(.*?)<\/li>/g)].flatMap(([card], n) => {
          assert.equal(card.includes('>Clued<'), card.includes('data-marked="true"'));
          return card.includes('>Clued<') ? [n + 1] : [];
        });
        assert.deepEqual(marked, slots);
        assert.ok(!html.match(/<ol[^>]*>(.*?)<\/ol>/)[1].includes("<button"));
      }
    }
  }
});

test("the course offers a real game turn only on its completion screen", () => {
  const completed = initialTactics(JSON.stringify({level: 5, hand: 0, choice: null, missed: [0]}));
  assert.doesNotMatch(tacticsView(completed), /data-click="tactic-personal"/);
  assert.match(tacticsView(completed), /data-click="tactic-risk-example"/);
  assert.match(tacticsView(completed, 17), /Try a discard from turn 17/);
  assert.doesNotMatch(tacticsView(completed, 17), /data-click="tactic-risk-example"/);
  for (const active of [initialTactics(), reviewTactic(completed)]) {
    assert.doesNotMatch(tacticsView(active, 17), /data-click="tactic-personal"/);
    assert.doesNotMatch(tacticsView(active), /data-click="tactic-risk-example"/);
  }
});

test("legacy progress retains the core course, submitted answer and missed skills", () => {
  const legacy = [
    { level: 0, hand: 0, choice: null, flipped: true, missed: [], reviewing: false },
    { level: 3, hand: 0, choice: 0, flipped: true, missed: [2], reviewing: false },
    { level: 5, hand: 0, choice: null, flipped: false, missed: [2], reviewing: false },
    { level: 5, hand: 3, choice: 1, flipped: false, missed: [2], reviewing: true },
  ];
  for (const saved of legacy) {
    const restored = initialTactics(JSON.stringify(saved));
    assert.deepEqual(restored, { ...saved, endgameActive: false, endgameCompleted: false, fuseActive: false, fuseCompleted: false });
    const mayEnter = saved.level === 5 && !saved.reviewing;
    assert.equal(tacticsView(restored).includes('data-click="tactic-endgame"'), mayEnter);
    assert.equal(startEndgame(restored).endgameActive, mayEnter);
  }
});

test("endgame practice stays optional and passes only on a correct independent check", () => {
  const core = finishCourse(true);
  let state = resume(startEndgame(core));
  assert.equal(state.endgameActive, true);
  assert.equal(state.endgameCompleted, false);
  assert.equal(state.hand, 0);
  assert.deepEqual(reviewTactic(state), state);
  assert.deepEqual(leaveEndgame(state).missed, core.missed);
  assert.equal(leaveEndgame(state).endgameActive, false);
  assert.match(tacticsView(state), /only five|other stacks are finished/i);
  const guidedAnswer = option(state, "Clue 5");
  const wrong = resume(chooseTactic(state, 1 - guidedAnswer));
  assert.match(tacticsView(wrong), />Look again</);
  state = nextTactic(wrong);
  assert.equal(state.hand, 0);
  state = resume(nextTactic(chooseTactic(state, option(state, "Clue 5"))));
  assert.equal(state.hand, 1);
  const correct = option(state, "Play Red 4");
  const direct = resume(nextTactic(chooseTactic(state, correct)));
  assert.equal(direct.endgameCompleted, true);
  state = resume(nextTactic(chooseTactic(state, 1 - correct)));
  assert.equal(state.endgameActive, true);
  assert.equal(state.endgameCompleted, false);
  assert.equal(state.hand, 2);
  assert.match(tacticsView(state), /only five|other stacks are finished/i);
  state = resume(nextTactic(chooseTactic(state, option(state, "Clue 5"))));
  assert.equal(state.endgameActive, false);
  assert.equal(state.endgameCompleted, true);
  assert.equal(state.level, core.level);
  assert.deepEqual(state.missed, core.missed);
  assert.match(tacticsView(state), /Replay the endgame/);
  assert.equal(leaveEndgame(startEndgame(state)).endgameCompleted, true);
});

test("the rules engine reproduces the draw and final-turn order in all three endgame hands", async () => {
  await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));
  // Cards are zero-based, in groups of five ordered Red, Yellow, Green, Blue, White.
  const guided = { p: 0, h: [[4, 0, 5, 10, 15], [14, 1, 6, 11, 16]], d: [20],
    t: [4, 5, 4, 5, 5], k: 1, f: 3, last: -1 };
  const clue = next(guided, ["rank", 5, 1]);
  assert.deepEqual([clue.p, clue.d.length, clue.last], [1, 1, -1]);
  const greenFive = next(clue, ["play", 0]);
  assert.deepEqual([greenFive.p, greenFive.d.length, greenFive.last, score(greenFive)], [0, 0, 2, 24]);
  assert.equal(score(next(greenFive, ["play", 0])), 25);
  // Playing first leaves the partner's only remaining turn before we can clue them.
  const redFirst = next(guided, ["play", 0]);
  const partnerTurn = next(redFirst, ["discard", 1]);
  const lateClue = next(partnerTurn, ["rank", 5, 1]);
  assert.equal(score(lateClue), 24);
  assert.equal(over(lateClue), true);

  // After the partner draws last, our Red 4 unlocks their already known Red 5.
  const setup = { ...guided, h: [[3, 0, 5, 10, 15], [4, 1, 6, 11, 16]],
    t: [3, 5, 5, 5, 5], d: [], last: 2 };
  const redFour = next(setup, ["play", 0]);
  assert.deepEqual([redFour.p, redFour.last, score(redFour)], [1, 1, 24]);
  assert.equal(score(next(redFour, ["play", 0])), 25);
  const clueInstead = next(setup, ["rank", 5, 1]);
  assert.equal(score(next(clueInstead, ["play", 0])), 23);

  // When only Blue 5 can score and lies in the partner's hand, they still get
  // one turn to use our clue even though the deck is already empty.
  const finish = { ...guided, h: [[0, 1, 5, 10, 15], [19, 2, 6, 11, 16]],
    t: [5, 5, 5, 4, 5], d: [], last: 2 };
  const blueClue = next(finish, ["rank", 5, 1]);
  assert.deepEqual([blueClue.p, blueClue.last], [1, 1]);
  assert.equal(score(next(blueClue, ["play", 0])), 25);
  const discard = next(finish, ["discard", 0]);
  assert.deepEqual([discard.p, discard.last, discard.k], [1, 1, 2]);
});

test("last-fuse practice unlocks after the optional endgame and preserves old progress", () => {
  const finishedCore = finishCourse(true);
  const playingEndgame = startEndgame(finishedCore);
  for (const state of [initialTactics(), finishedCore, playingEndgame]) {
    assert.equal(startLastFuse(state), state);
    assert.doesNotMatch(tacticsView(state), /data-click="tactic-fuse"/);
  }
  const legacy = { level: 5, hand: 0, choice: null, flipped: false, missed: [1, 4],
    reviewing: false, endgameActive: false, endgameCompleted: true };
  const migrated = initialTactics(JSON.stringify(legacy));
  assert.deepEqual(migrated, { ...legacy, fuseActive: false, fuseCompleted: false });
  assert.match(tacticsView(migrated), /data-click="tactic-fuse"/);
  const started = resume(startLastFuse(migrated));
  assert.equal(started.fuseActive, true);
  assert.equal(started.endgameActive, false);
  assert.deepEqual(leaveEndgame(started), migrated);
  const reviewing = reviewTactic(migrated);
  assert.equal(startLastFuse(reviewing), reviewing);
});

test("a spare fuse reverses the choice and a missed check transfers to a sure last-fuse play", () => {
  const core = initialTactics(JSON.stringify({ level: 5, hand: 0, choice: null,
    missed: [2], endgameCompleted: true }));
  let state = resume(startLastFuse(core));
  const guided = resume(chooseTactic(state, option(state, "Discard slot 1")));
  assert.match(tacticsView(guided), /averaging 12 points/);
  state = resume(nextTactic(guided));
  assert.equal(state.hand, 1);
  assert.match(tacticsView(state), /two fuses/i);
  assert.doesNotMatch(tacticsView(state), /23\.5/);
  const solve = resume(chooseTactic(state, option(state, "Play slot 2")));
  assert.match(tacticsView(solve), /23\.5/);
  const direct = resume(nextTactic(solve));
  assert.equal(direct.fuseCompleted, true);

  const miss = resume(chooseTactic(state, option(state, "Discard slot 1")));
  assert.match(tacticsView(miss), /Look again/);
  assert.equal(miss.fuseCompleted, false);
  assert.deepEqual(miss.missed, [2]);
  state = resume(nextTactic(miss));
  assert.equal(state.hand, 2);
  assert.match(tacticsView(state), /16 points, one fuse/);
  const certain = resume(chooseTactic(state, option(state, "Play Blue 4")));
  assert.match(tacticsView(certain), /sure play for 17/);
  assert.equal(certain.fuseCompleted, false);
  assert.doesNotMatch(tacticsView(certain), /Finish last fuse/);
  const transfer = resume(nextTactic(certain));
  assert.equal(transfer.hand, 3);
  assert.equal(transfer.fuseActive, true);
  assert.equal(transfer.fuseCompleted, false);
  assert.doesNotMatch(tacticsView(transfer), /id="tactic-feedback"/);
  const missedTransfer = resume(chooseTactic(transfer, option(transfer, "Discard slot 2")));
  assert.equal(missedTransfer.fuseCompleted, false);
  assert.match(tacticsView(missedTransfer), /Look again/);
  const retry = resume(nextTactic(missedTransfer));
  assert.equal(retry.hand, 1);
  assert.equal(retry.fuseCompleted, false);
  const solvedTransfer = resume(chooseTactic(transfer, option(transfer, "Play slot 5")));
  assert.match(tacticsView(solvedTransfer), /averaging 20⅓/);
  assert.match(tacticsView(solvedTransfer), /Discarding banks 20/);
  const done = resume(nextTactic(solvedTransfer));
  assert.equal(done.fuseActive, false);
  assert.equal(done.fuseCompleted, true);
  assert.equal(done.endgameCompleted, true);
  assert.deepEqual(done.missed, [2]);
  assert.match(tacticsView(done), /Replay the last fuse/);
  assert.equal(leaveEndgame(startLastFuse(done)).fuseCompleted, true);
});

test("last-fuse lesson averages the final scores of the two equally likely hidden hands", async () => {
  await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));
  // Yellow is built to 3 and the other four colours are finished. Swap Yellow 1
  // and Yellow 4 within our hand so visible cards and their copy counts agree.
  const board = { p: 0, h: [[6, 5, 8, 0, 15], [1, 11, 16, 21, 2]], d: [],
    t: [5, 3, 5, 5, 5], k: 2, f: 1, last: 1 };
  for (const fuses of [1, 2]) {
    const worlds = [board.h[0], [6, 8, 5, 0, 15]];
    const payoffs = worlds.map(hand => {
      const state = { ...board, h: [hand, board.h[1]], f: fuses };
      const discard = next(state, ["discard", 0]);
      const play = next(state, ["play", 1]);
      assert.equal(over(discard), true);
      assert.equal(over(play), true);
      assert.equal(score(discard), 23);
      return score(play);
    });
    assert.deepEqual(payoffs, fuses === 1 ? [0, 24] : [23, 24]);
    assert.equal((payoffs[0] + payoffs[1]) / 2, fuses === 1 ? 12 : 23.5);
  }
  const certain = { ...board, t: [3, 3, 3, 3, 4], h: [[6, 5, 18, 0, 15], board.h[1]] };
  assert.equal(score(next(certain, ["discard", 0])), 16);
  assert.equal(score(next(certain, ["play", 2])), 17);
});

test("restoring an answered scaffold still requires a fresh spare-fuse check", (t) => {
  t.mock.method(Math, "random", () => 0.75);
  for (const flipped of [false, true]) {
    const saved = { level: 5, hand: 2, choice: Number(flipped), flipped, missed: [], reviewing: false,
      endgameActive: false, endgameCompleted: true, fuseActive: true, fuseCompleted: false };
    const scaffold = initialTactics(JSON.stringify(saved));
    assert.match(tacticsView(scaffold), /sure play for 17/);
    const check = nextTactic(scaffold);
    assert.equal(check.fuseActive, true);
    assert.equal(check.fuseCompleted, false);
    assert.equal(check.choice, null);
    assert.equal(check.hand, 3);
    assert.deepEqual(initialTactics(JSON.stringify({ ...saved, hand: 4 })), initialTactics());
    assert.deepEqual(initialTactics(JSON.stringify({ ...saved, hand: 3, fuseActive: false, endgameActive: true, endgameCompleted: false })), initialTactics());
  }
});

test("deal 42070029 gives one scoring slot-five identity in three with a spare fuse", async () => {
  await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));
  // Turn 70. With the deck empty and the first two slots identified, there is
  // one physical copy of each remaining face for the three indistinguishable slots.
  const remaining = [13, 16, 18]; // Green 4, Blue 2, Blue 4.
  const payoffs = new Map(remaining.map(card => [card, []]));
  for (const third of remaining) {
    for (const fourth of remaining.filter(card => card !== third)) {
      const fifth = remaining.find(card => card !== third && card !== fourth);
      const board = { p: 1, h: [[8, 19, 5, 7], [9, 0, third, fourth, fifth]], d: [],
        t: [5, 2, 5, 3, 5], k: 3, f: 2, last: 1 };
      assert.equal(score(board), 20);
      assert.equal(score(next(board, ["discard", 1])), 20);
      const play = next(board, ["play", 4]);
      assert.equal(over(play), true);
      payoffs.get(fifth).push(score(play));
    }
  }
  assert.deepEqual(payoffs.get(13), [20, 20]);
  assert.deepEqual(payoffs.get(16), [20, 20]);
  assert.deepEqual(payoffs.get(18), [21, 21]);
  const scores = [...payoffs.values()].flat();
  assert.equal(scores.reduce((a, b) => a + b) / scores.length, 61 / 3);
});

test("the five-player hand is optional after either solved two-player endgame check", () => {
  const core = finishCourse(true);
  const guided = startEndgame(core);
  assert.equal(startSetupHand(core), core);
  assert.equal(startSetupHand(guided), guided);
  const guidedAnswer = chooseTactic(guided, option(guided, "Clue 5"));
  assert.equal(startSetupHand(guidedAnswer), guidedAnswer);
  const first = nextTactic(guidedAnswer);
  const miss = chooseTactic(first, 1 - option(first, "Play Red 4"));
  assert.equal(startSetupHand(first), first);
  assert.equal(startSetupHand(miss), miss);
  const alternate = nextTactic(miss);
  for (const solved of [chooseTactic(first, option(first, "Play Red 4")),
    chooseTactic(alternate, option(alternate, "Clue 5"))]) {
    assert.match(tacticsView(solved), /Finish endgame/);
    assert.match(tacticsView(solved), /data-click="tactic-setup"/);
    const done = resume(nextTactic(solved));
    assert.equal(done.endgameActive, false);
    assert.equal(done.endgameCompleted, true);
    const five = resume(startSetupHand(solved));
    assert.equal(five.hand, 3);
    assert.equal(five.endgameActive, true);
    assert.equal(five.endgameCompleted, true);
    assert.deepEqual(five.missed, core.missed);
    assert.deepEqual(leaveEndgame(five), done);
    assert.doesNotMatch(tacticsView(five), /100%|50%/);
    const correct = resume(chooseTactic(five, option(five, "Play slot 4")));
    assert.match(tacticsView(correct), /100%/);
    assert.match(tacticsView(correct), /50%/);
    assert.deepEqual(nextTactic(correct), done);
    const retry = resume(nextTactic(chooseTactic(five, option(five, "Play slot 2"))));
    assert.equal(retry.hand, 4);
    assert.equal(retry.choice, null);
    assert.doesNotMatch(tacticsView(retry), /id="tactic-feedback"/);
    assert.equal(nextTactic(chooseTactic(retry, option(retry, "Play slot 4"))).hand, 3);
    assert.deepEqual(nextTactic(chooseTactic(retry, option(retry, "Play slot 2"))), done);
  }
});

test("only a completed, active endgame may restore the optional hands", (t) => {
  t.mock.method(Math, "random", () => 0.75);
  for (const hand of [3, 4, 5, 6]) {
    const saved = { level: 5, hand, choice: 1, flipped: true, missed: [], reviewing: false,
      endgameActive: true, endgameCompleted: true, fuseActive: false, fuseCompleted: false };
    assert.deepEqual(initialTactics(JSON.stringify(saved)), saved);
    for (const corrupt of [{ endgameCompleted: false }, { endgameActive: false }, { level: 4 }, { hand: 7 }]) {
      assert.deepEqual(initialTactics(JSON.stringify({ ...saved, ...corrupt })), initialTactics());
    }
  }
});

test("the five-player setup gives the final teammate a scoring turn in both possible worlds", async () => {
  await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));
  const board = { p: 0, h: [[16, 17, 12, 8], [14, 9, 11, 17], [13, 10, 6, 3], [4, 15, 0, 23], [19, 18, 10]],
    d: [], t: [3, 3, 2, 2, 5], k: 1, f: 3, last: 2 };
  const scores = [[], []];
  for (const [second, third] of [[17, 12], [12, 17]]) {
    const state = { ...board, h: [[16, second, third, 8], ...board.h.slice(1)] };
    assert.equal(score(state), 15);
    for (const [i, slot] of [1, 3].entries()) {
      const after = next(state, ["play", slot]);
      assert.equal(after.p, 1);
      assert.equal(after.last, 1);
      assert.equal(score(after), 16);
      const achievable = after.h[1].map((_, j) => score(next(after, ["play", j])));
      scores[i].push(Math.max(...achievable));
      if (slot === 3) assert.equal(achievable[1], 17); // Known Yellow 5.
    }
  }
  assert.deepEqual(scores[0], [16, 17]);
  assert.deepEqual(scores[1], [17, 17]);

  // In the retry the final player's only unbuilt card is a known Blue 4.
  const retry = { ...board, h: [board.h[0], [18, 1, 10, 20], ...board.h.slice(2)] };
  for (const [slot, expected] of [[1, 17], [3, 16]]) {
    const after = next(retry, ["play", slot]);
    const finishes = after.h[1].map((_, i) => score(next(after, ["play", i])));
    assert.equal(Math.max(...finishes), expected);
  }
});

test("five-player choices keep slot, possible faces and likelihood together after shuffling", () => {
  for (const hand of [3, 4]) {
    const possibilities = hand === 3 ? ["Blue 3", "Green 3"] : ["Blue 3"];
    const cards = [
      { slot: 2, faces: possibilities, correct: hand === 4 },
      { slot: 4, faces: ["Yellow 4"], correct: hand === 3 },
    ];
    for (const flipped of [false, true]) {
      const state = initialTactics(JSON.stringify({ level: 5, hand, choice: null, flipped, missed: [],
        reviewing: false, endgameActive: true, endgameCompleted: true }));
      const before = tacticsView(state);
      const facts = before.slice(0, before.indexOf('id="tactic-question"'));
      assert.doesNotMatch(facts, /slot [24]|equally likely/i);
      const choices = [...before.matchAll(/<button\b([^>]*\bdata-choice="(\d+)"[^>]*)>([\s\S]*?)<\/button>/g)];
      assert.equal(choices.length, 2);
      for (const { slot, faces, correct } of cards) {
        const label = "Play slot " + slot;
        const displayed = option(state, label);
        const [, attributes, , contents] = choices.find(([, , index]) => Number(index) === displayed);
        const description = faces.join(" or ") + (faces.length > 1 ? ", equally likely" : "");
        assert.ok(attributes.includes('aria-label="' + label + ", " + description + '"'));
        const visible = contents.replaceAll(/<[^>]+>/g, " ").replaceAll(/\s+/g, " ");
        assert.match(visible, new RegExp("slot " + slot, "i"));
        assert.deepEqual(visibleFaces(contents), faces);
        for (const face of faces) assert.ok(visible.includes(face), visible);
        assert.equal(/equally likely/i.test(visible), faces.length > 1);
        const answered = resume(chooseTactic(state, displayed));
        assert.equal(option(answered, label), displayed);
        assert.match(tacticsView(answered), correct ? />Correct</ : />Look again</);
        const next = nextTactic(answered);
        if (correct) assert.equal(next.endgameActive, false);
        else assert.equal(next.hand, hand === 3 ? 4 : 3);
      }
    }
  }
});

test("the first two skills display every possible face without assuming equal odds", () => {
  const skills = [
    [
      ["Red 1", "Blue 4"],
      ["A 3 that could be Green or Yellow", "Green 3"],
      ["A 4 that could be Red or White", "Blue 3"],
      ["Blue 2 or Yellow 1", "White 3 or White 4"],
    ],
    [
      ["Green 5", "Blue 2"],
      ["Red 2 or Red 3", "White 4 or White 5"],
      ["Blue 5", "A 2 that could be Yellow or Blue"],
      ["Green 3 or Green 4", "White 1 or White 4"],
    ],
  ];
  const unknownColour = {
    "A 3 that could be Green or Yellow": ["Green 3", "Yellow 3"],
    "A 4 that could be Red or White": ["Red 4", "White 4"],
    "A 2 that could be Yellow or Blue": ["Yellow 2", "Blue 2"],
  };
  for (const [skill, hands] of skills.entries()) {
    for (const [hand, labels] of hands.entries()) {
      for (const flipped of [true, false]) {
        const reviewing = hand === 3;
        const state = initialTactics(JSON.stringify({ level: reviewing ? 5 : skill, hand,
          choice: null, flipped, missed: reviewing ? [skill] : [], reviewing }));
        const before = tacticsView(state);
        assert.doesNotMatch(before, /equally likely|50%|one in two|1 in 2/i);
        const choices = [...before.matchAll(/<button\b([^>]*\bdata-choice="(\d+)"[^>]*)>([\s\S]*?)<\/button>/g)];
        assert.equal(choices.length, 2);
        for (const [i, [, attributes, code, contents]] of choices.entries()) {
          const label = labels[flipped ? 1 - i : i];
          const faces = unknownColour[label] ?? label.split(" or ");
          assert.equal(Number(code), i);
          assert.ok(attributes.includes('aria-label="' + label + '"'));
          assert.deepEqual(visibleFaces(contents), faces);
          assert.equal(contents.includes('>or<'), faces.length > 1);
          assert.doesNotMatch(contents, /setup-slot|setup-odds/);
          assert.equal(option(resume(chooseTactic(state, i)), label), i);
        }
      }
    }
  }
});

test("the stacks show the top ranks while the discard hands retain their clue and copy evidence", () => {
  const tops = [
    [
      [["Red", "empty"], ["Blue", "2"]],
      [["Green", "2"], ["Yellow", "3"]],
      [["Red", "3"], ["White", "3"], ["Blue", "1"]],
      [["Blue", "1"], ["Yellow", "empty"], ["White", "3"]],
    ],
    [
      [["Blue", "3"], ["Green", "4"]],
      [["Red", "3"], ["White", "4"]],
      [["Yellow", "2"], ["Blue", "4"]],
      [["White", "4"], ["Green", "3"]],
    ],
  ];
  for (const [skill, hands] of tops.entries()) {
    for (const [hand, expected] of hands.entries()) {
      const reviewing = hand === 3;
      const state = initialTactics(JSON.stringify({ level: reviewing ? 5 : skill, hand,
        flipped: false, choice: null, missed: reviewing ? [skill] : [], reviewing }));
      const html = tacticsView(state);
      const region = html.match(/<section\b[^>]*class="tactic-stacks"[^>]*>([\s\S]*?)<\/section>/);
      assert.ok(region);
      assert.ok(region[0].includes('aria-labelledby="tactic-stacks-label"'));
      assert.match(region[1], /id="tactic-stacks-label">Stacks</);
      const entries = [...region[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, item]) => [
        item.match(/class="stack-colour">([^<]+)</)[1], item.match(/class="stack-top">([^<]+)</)[1],
      ]);
      assert.deepEqual(entries, expected);
      if (skill === 1) {
        assert.match(html, /No clues remain/);
        if (hand === 0) assert.match(html, /Green can still reach 5/);
        if (hand === 3) assert.match(html.replaceAll('&nbsp;', ' '), /last Green 4 is still in play/i);
      }
    }
  }
});

test("each last-copy answer preserves the attainable score shown by its public evidence", () => {
  const hands = [
    { stacks: { Green: 2, White: 2 }, discards: { "Green 3": 1, "White 3": 0 }, choices: ["White 3", "Green 3"] },
    { stacks: { Red: 3, Blue: 4 }, discards: { "Red 4": 2 }, choices: ["Blue 5", "Red 5"] },
    { stacks: { White: 2, Green: 2 }, discards: { "Green 3": 2, "White 3": 1, "White 4": 1 }, choices: ["Green 4", "White 4"] },
    { stacks: { Red: 3, Blue: 3 }, discards: { "Red 4": 0, "Blue 4": 1 }, choices: ["Blue 4", "Red 4"] },
  ];
  function cardId(label) {
    const [colour, number] = label.split(" ");
    assert.ok(suits.includes(colour) && /^[1-5]$/.test(number));
    return 5 * suits.indexOf(colour) + Number(number) - 1;
  }

  for (const [hand, expected] of hands.entries()) {
    for (const flipped of [false, true]) {
      const reviewing = hand === 3;
      const state = initialTactics(JSON.stringify({ level: reviewing ? 5 : 2, hand, choice: null,
        flipped, missed: reviewing ? [2] : [], reviewing }));
      const html = tacticsView(state).replaceAll("&nbsp;", " ");
      const stackRegion = html.match(/<section class="tactic-stacks"[^>]*>([\s\S]*?)<\/section>/)[1];
      const tops = Object.fromEntries([...stackRegion.matchAll(/class="stack-colour">([^<]+)<\/span>\s*<b class="stack-top">(\d+)<\/b>/g)]
        .map(([, colour, top]) => [colour, Number(top)]));
      assert.deepEqual(tops, expected.stacks);
      const stacks = suits.map(colour => tops[colour] ?? 0);
      const remaining = Array.from({ length: 25 }, (_, id) =>
        counts[rank(id)] - Number(rank(id) <= stacks[Math.floor(id / 5)]));
      const pile = html.match(/<section class="tactic-discards" aria-labelledby="tactic-discards-label">([\s\S]*?)<\/section>/)[1];
      assert.match(pile, /id="tactic-discards-label">Discard pile</);
      const discarded = {};
      for (const [, item] of pile.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)) {
        const face = item.match(/class="discard-face">([^<]+)</)[1];
        const [, n, total] = item.match(/class="discard-count">(\d+) of (\d+) discarded</);
        const id = cardId(face);
        assert.equal(Number(total), counts[rank(id)]);
        assert.equal(discarded[face], undefined);
        discarded[face] = Number(n);
        remaining[id] -= Number(n);
      }
      assert.deepEqual(discarded, expected.discards);
      if (reviewing) assert.match(html, /teammate holds the other Red 4/i);
      assert.doesNotMatch(html, /id="tactic-feedback"|aria-pressed=|practice-result|data-correct=/);
      const before = material(stacks, remaining);
      const buttons = [...html.matchAll(/<button\b([^>]*\bdata-choice="(\d+)"[^>]*)>([\s\S]*?)<\/button>/g)];
      assert.equal(buttons.length, 2);
      let safe = 0;
      for (const [index, [, attrs, code, contents]] of buttons.entries()) {
        const label = expected.choices[flipped ? 1 - index : index];
        assert.equal(Number(code), index);
        assert.ok(attrs.includes('aria-label="' + label + '"'));
        assert.deepEqual(visibleFaces(contents), [label]);
        const id = cardId(label);
        assert.ok(remaining[id] > 0);
        const after = remaining.slice();
        after[id]--;
        const loss = before.ceiling - material(stacks, after).ceiling;
        assert.equal(loss, before.loss[id]);
        const feedback = tacticsView(chooseTactic(state, index));
        if (loss === 0) {
          safe++;
          assert.match(feedback, /id="tactic-feedback"[^>]*>Correct</);
        } else {
          assert.ok(loss > 0);
          assert.match(feedback, /id="tactic-feedback"[^>]*>Look again</);
        }
        const advice = feedback.match(/id="tactic-feedback"[^>]*>[^<]+<\/h3><p>([^<]+)<\/p>/)[1];
        assert.ok(!html.includes(advice), "Feedback should appear after the choice");
      }
      assert.equal(safe, 1);
    }
  }
});

test("uncertain discard risks count physical copies and exclude unreachable ranks", () => {
  const hands = [
    { tops: { Red: 4, Blue: 4 }, labels: ["Blue 3 or Blue 4", "Red 4 or Red 5"],
      copies: [["Blue 3", "Blue 4"], ["Red 4", "Red 5"]], risks: ["0/2", "1/2"] },
    { tops: { Yellow: 4, Green: 4 }, labels: ["Yellow 4 or Yellow 5", "Green 3, Green 4 or Green 5"],
      copies: [["Yellow 4", "Yellow 5"], ["Green 3", "Green 4", "Green 5"]], risks: ["1/2", "1/3"] },
    { tops: { White: 4, Blue: 3 }, gone: ["Blue 4", 2], labels: ["Blue 3 or Blue 5", "White 4 or White 5"],
      copies: [["Blue 3", "Blue 5"], ["White 4", "White 5"]], risks: ["0/2", "1/2"] },
    { tops: { Red: 4, Blue: 4 }, gone: ["Blue 1", 1], labels: ["The blue card", "The red card"],
      copies: [["Blue 1", "Blue 5"], ["Red 1", "Red 1", "Red 5"]], risks: ["1/2", "1/3"] },
  ];
  const idFor = face => {
    const [colour, value] = face.split(" ");
    return suits.indexOf(colour) * 5 + Number(value) - 1;
  };
  for (const [hand, example] of hands.entries()) {
    for (const flipped of [false, true]) {
      const reviewing = hand === 3;
      const state = initialTactics(JSON.stringify({ level: reviewing ? 5 : 4, hand, choice: null,
        flipped, missed: reviewing ? [4] : [], reviewing }));
      const html = tacticsView(state).replaceAll("&nbsp;", " ");
      assert.doesNotMatch(html, /id="tactic-feedback"|setup-odds|[01]\/[23]/);
      const tops = Object.fromEntries([...html.matchAll(/class="stack-colour">([^<]+)<\/span>\s*<b class="stack-top">(\d+)<\/b>/g)]
        .map(([, colour, top]) => [colour, Number(top)]));
      assert.deepEqual(tops, example.tops);
      const stacks = suits.map(colour => tops[colour] ?? 0);
      const remaining = Array.from({ length: 25 }, (_, id) =>
        counts[rank(id)] - Number(rank(id) <= stacks[Math.floor(id / 5)]));
      if (example.gone) {
        const [face, gone] = example.gone;
        const id = idFor(face);
        const row = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)]
          .find(([, body]) => body.includes('class="discard-face">' + face + '<'));
        assert.ok(row && row[1].includes(gone + ' of ' + counts[rank(id)] + ' discarded'));
        remaining[id] -= gone;
      }
      const { loss } = material(stacks, remaining);
      const buttons = [...html.matchAll(/<button\b([^>]*\bdata-choice="(\d+)"[^>]*)>([\s\S]*?)<\/button>/g)];
      assert.equal(buttons.length, 2);
      const risks = buttons.map(([, attrs, code, contents], index) => {
        const i = flipped ? 1 - index : index;
        const copies = visibleFaces(contents);
        assert.deepEqual(copies, example.copies[i]);
        assert.equal(Number(code), index);
        assert.ok(attrs.includes('aria-label="' + example.labels[i] + '"'));
        const description = attrs.match(/aria-describedby="([^"]+)"/)[1];
        assert.ok(contents.includes('id="' + description + '"'));
        const costly = copies.filter(face => loss[idFor(face)] > 0).length;
        assert.equal(costly + "/" + copies.length, example.risks[i]);
        return costly / copies.length;
      });
      const best = risks.indexOf(Math.min(...risks));
      const correct = tacticsView(resume(chooseTactic(state, best)));
      const wrong = tacticsView(resume(chooseTactic(state, 1 - best)));
      assert.match(correct, /id="tactic-feedback"[^>]*>Correct</);
      assert.match(wrong, /id="tactic-feedback"[^>]*>Look again</);
      for (const fraction of example.risks) {
        assert.ok(correct.includes(fraction));
        assert.ok(!wrong.includes(fraction));
      }
    }
  }
});

test("a receiver sees only the clue and its nonmatches before and after grading", () => {
  for (const flipped of [false, true]) {
    const fresh = initialTactics(JSON.stringify({ level: 3, hand: 0, choice: null, flipped }));
    const correct = chooseTactic(fresh, option(fresh, "Slot 3"));
    const incorrect = chooseTactic(fresh, option(fresh, "Slot 1"));
    for (const state of [fresh, correct, incorrect, nextTactic(incorrect)]) {
      const html = tacticsView(resume(state));
      assert.match(html, /id="tactic-hand-label">Your hand</);
      assert.doesNotMatch(html, /Yellow|Blue|Green|White|Red(?: |&nbsp;)4/i);
      const row = html.match(/<ol\b[^>]*aria-labelledby="tactic-hand-label"[^>]*>([\s\S]*?)<\/ol>/)[1];
      const slots = [...row.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(match => match[1]);
      assert.equal(slots.length, 4);
      for (const [i, card] of slots.entries()) {
        const marked = i === 0 || i === 2;
        assert.ok(card.includes('>Slot ' + (i + 1) + '<'));
        assert.match(card, />\?</);
        assert.doesNotMatch(card, />[1-5]<|rank [1-5]|Red [1-5]/i);
        assert.equal(card.match(/data-tone="([^"]+)"/)[1], shade(marked ? 0 : null, "?"));
        assert.equal(card.includes('data-click="tactic-choice"'), marked);
        assert.equal(card.includes('>Clued<'), marked);
        if (marked) {
          assert.ok(card.includes('aria-label="Slot ' + (i + 1) + ', Red, rank unknown, clued"'));
        } else {
          assert.match(card, />Not red</i);
          assert.match(card, /rank unknown/i);
          assert.doesNotMatch(card, /data-suit="[0-4]"/);
        }
      }
    }
    const feedback = tacticsView(correct).split('id="tactic-feedback"')[1];
    assert.match(feedback, /agreement/i);
    assert.match(feedback, /clue.*colour|colour.*clue/i);
    assert.equal(nextTactic(correct).hand, 1);
  }
});

test("the optional remembered-colour check unlocks after reading the guided clue", () => {
  for (const flipped of [true, false]) {
    const guided = initialTactics(JSON.stringify({ level: 3, hand: 0, choice: null, flipped }));
    const solved = chooseTactic(guided, option(guided, "Slot 3"));
    for (const locked of [guided, chooseTactic(guided, option(guided, "Slot 1")), nextTactic(solved)]) {
      assert.equal(startRememberedColour(locked), locked);
      assert.doesNotMatch(tacticsView(locked), /data-click="tactic-remember"/);
    }
    assert.match(tacticsView(solved), /data-click="tactic-remember"/);
    const afterGuide = nextTactic(solved);
    assert.deepEqual([afterGuide.level, afterGuide.hand], [3, 1]);
    let drill = resume(startRememberedColour(solved));
    for (const [i, answer] of ["Discard slot 3", "Play slot 3"].entries()) {
      assert.deepEqual([drill.level, drill.hand, drill.choice], [3, 4 + i, null]);
      assert.deepEqual(nextTactic(drill), drill);
      const html = tacticsView(drill);
      assert.match(html, /data-click="tactic-remember-back"/);
      assert.match(html, /Three players/);
      assert.ok(html.includes("Red needed a 2 when you were clued Red"));
      assert.ok(html.includes("the next player played " + (i === 0 ? "Red" : "Blue") + " 2"));
      const row = html.match(/<ol\b[^>]*>([\s\S]*?)<\/ol>/)[1];
      assert.deepEqual([...row.matchAll(/class="tactic-colour">([^<]+)</g)].map(match => match[1]),
        ["Red", "Not red", "Red", "Not red", "Not red"]);
      assert.deepEqual([...row.matchAll(/class="tactic-rank">([^<]+)</g)].map(match => match[1]),
        Array(5).fill("?"));
      assert.equal(solvedRememberedColour(drill), false);
      const exit = leaveRememberedColour(drill);
      assert.deepEqual([exit.level, exit.hand, exit.choice], [3, 1, null]);
      const correct = option(drill, answer);
      const mistake = resume(chooseTactic(drill, 1 - correct));
      assert.match(tacticsView(mistake), />Look again</);
      drill = resume(nextTactic(mistake));
      assert.equal(drill.hand, 4 + i);
      const passed = resume(chooseTactic(drill, option(drill, answer)));
      assert.match(tacticsView(passed), />Correct</);
      assert.equal(solvedRememberedColour(passed), i === 1);
      assert.equal(tacticsView(passed).includes("See a five-player example"), i === 1);
      drill = resume(nextTactic(passed));
    }
    assert.deepEqual([drill.level, drill.hand, drill.choice], [3, 1, null]);
  }
  for (const level of [0, 1, 2, 4, 5]) {
    const restored = initialTactics(JSON.stringify({ level, hand: 4, choice: null }));
    assert.equal(restored.level, 0);
    assert.equal(restored.hand, 0);
  }
});

test("the optional last-draw drill follows the engine's turn order for every table size", async () => {
  await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));
  const guide = startEndgame(finishCourse(false));
  const solved = chooseTactic(guide, option(guide, "Clue 5"));
  // Build a reachable material layout: reserve played cards, give each seat a
  // normal-size hand and leave one card in the draw pile; unused copies are discards.
  function board(players, drawer) {
    const stacks = [4, 1, 1, 4, 1];
    const pool = Array.from({ length: 25 }, (_, id) => Array(
      counts[rank(id)] - Number(rank(id) <= stacks[Math.floor(id / 5)]),
    ).fill(id)).flat();
    const take = id => pool.splice(pool.indexOf(id), 1)[0];
    const hands = Array.from({ length: players }, () => []);
    hands[players - 1].push(take(4)); // Seat N can score Red 5.
    hands[players - 2].push(take(19)); // Seat N−1 holds Blue 5.
    for (const hand of hands) {
      while (hand.length < (players < 4 ? 5 : 4)) hand.push(pool.shift());
    }
    return { p: drawer, h: hands, d: [pool.shift()], t: stacks, k: 7, f: 3, last: -1 };
  }
  function pass(s) {
    const recipient = (s.p + 1) % s.h.length;
    return next(s, ["rank", rank(s.h[recipient][0]), recipient]);
  }
  for (const n of [2, 3, 4, 5]) {
    const drill = startTurnCount(solved, n);
    assert.equal(drill.turnCountPlayers, n);
    assert.equal(drill.hand, 5);
    let round = next(board(n, n - 2), ["discard", 1]);
    const order = [];
    while (!over(round)) {
      assert.equal(round.last, n - order.length);
      order.push("Seat " + (round.p + 1));
      round = pass(round);
    }
    assert.equal(order.length, n);
    assert.equal(order[0], "Seat " + n);
    assert.equal(order.at(-1), "Seat " + (n - 1));
    const expected = order.join(" → ");
    assert.ok(tacticsView(drill).includes("Seat " + (n - 1) + " just drew the last card."));
    const correct = option(drill, expected);
    const skipsDrawer = option(drill, order.slice(0, -1).join(" → "));
    assert.notEqual(correct, skipsDrawer);
    const wrong = chooseTactic(drill, skipsDrawer);
    assert.equal(resume(nextTactic(wrong)).hand, 5);
    const check = resume(nextTactic(chooseTactic(drill, correct)));
    assert.equal(check.hand, 6);
    assert.equal(check.turnCountPlayers, n);
    assert.doesNotMatch(tacticsView(check), /id="tactic-feedback"/);
    // On the different deal, the learner drew the last card. Play every
    // intervening seat's legal turn before comparing the final two options.
    let final = next(board(n, n - 1), ["discard", 1]);
    for (let seat = 0; seat < n - 1; seat++) {
      assert.equal(final.p, seat);
      final = pass(final);
    }
    assert.deepEqual([final.last, final.p], [1, n - 1]);
    const scored = next(final, ["play", 0]);
    const clued = next(final, ["color", 3, n - 2]);
    assert.ok(over(scored) && over(clued));
    assert.equal(score(scored), score(clued) + 1);
    for (const [choice, correct] of [["Play Red 5", true], ["Clue Blue to seat " + (n - 1), false]]) {
      const graded = resume(chooseTactic(check, option(check, choice)));
      assert.match(tacticsView(graded), correct ? />Correct</ : />Look again</);
      assert.equal(nextTactic(graded).hand, correct ? 1 : 6);
    }
    for (const state of [drill, check]) {
      const restored = resume(state);
      assert.equal(startTurnCount(restored, n === 5 ? 2 : 5), restored);
      assert.equal(restored.turnCountPlayers, n);
      assert.equal(leaveTurnCount(restored).hand, 1);
    }
  }
});

test("the turn-count drill is optional and validates the saved table size", () => {
  const core = finishCourse(false);
  const guide = startEndgame(core);
  const answer = option(guide, "Clue 5");
  const solved = chooseTactic(guide, answer);
  for (const locked of [core, guide, chooseTactic(guide, 1 - answer), nextTactic(solved)]) {
    assert.equal(startTurnCount(locked, 3), locked);
    assert.doesNotMatch(tacticsView(locked), /data-click="tactic-turn-count"/);
  }
  assert.match(tacticsView(solved), /data-click="tactic-turn-count"/);
  assert.equal(nextTactic(solved).hand, 1);
  const drill = startTurnCount(solved, 3);
  for (const n of [undefined, null, "3", 1, 2.5, 6]) {
    assert.equal(startTurnCount(solved, n), solved);
    const restored = initialTactics(JSON.stringify({ ...drill, turnCountPlayers: n }));
    assert.equal(restored.level, 0);
  }
  assert.equal(initialTactics(JSON.stringify({ ...guide, hand: 1 })).hand, 1);
});

test("the final clue changes recipient when the known scorer changes", () => {
  const setup = initialTactics(JSON.stringify({level:5, hand:3, choice:null, flipped:false,
    endgameActive:true, endgameCompleted:true, missed:[]}));
  assert.equal(startRecipientHand(setup),setup);
  let hand = resume(startRecipientHand(chooseTactic(setup, option(setup,"Play slot 4"))));
  for (const [i, target] of ["Bea","Dara"].entries()) {
    const before = tacticsView(hand);
    assert.match(before,/Choose who to clue/);
    assert.doesNotMatch(before,/id="tactic-feedback"/);
    for (const flipped of [false, true]) {
      const view = tacticsView({ ...hand, flipped });
      const buttons = [...view.matchAll(/<button[^>]*aria-label="Clue 2 to (Bea|Dara)" aria-describedby="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)];
      assert.deepEqual(buttons.map(button => button[1]), ["Bea", "Dara"]);
      for (const [, player, description, body] of buttons) {
        assert.ok(body.includes('id="' + description + '"'));
        const five = player === "Bea" ? "Green 5" : "Blue 5";
        assert.deepEqual(visibleFaces(body), ["White 2", five]);
        assert.ok(body.includes(player === target ? "No known play" : "Knows " + five));
      }
      const graded = chooseTactic({ ...hand, flipped }, option({ ...hand, flipped }, "Clue 2 to " + target));
      assert.match(tacticsView(graded), />Correct</);
    }
    const answer = option(hand, "Clue 2 to " + target);
    const wrong = chooseTactic(hand,1-answer);
    assert.match(tacticsView(wrong),/Which teammate can already score/);
    hand = resume(nextTactic(wrong));
    assert.equal(hand.hand,5+i);
    const correct = chooseTactic(hand,option(hand,"Clue 2 to " + target));
    assert.match(tacticsView(correct),/>Correct</);
    hand = resume(nextTactic(correct));
  }
  assert.equal(hand.endgameActive,false);
  assert.equal(hand.endgameCompleted,true);
});
