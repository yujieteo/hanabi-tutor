// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  act, evaluate, game, initEngine, moves, name, seatGuidelines, start,
} from "../dist/core.js";
import { recommendedTactic, scoreBreakdown, selectionHint, whatToLearn } from "../dist/review.js";

const fixture = JSON.parse(await readFile(new URL("./last-copy-deals.json", import.meta.url), "utf8"));
await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));

function resetDeal() {
  let seed = fixture.seed;
  const previousRandom = Math.random;
  try {
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    game.players = fixture.players;
    game.strategyMode = fixture.mode;
    game.rules = seatGuidelines(fixture.players);
    game.useSignal = true;
    start();
  } finally {
    Math.random = previousRandom;
  }
  assert.deepEqual(game.s.h.flat().concat(game.s.d), fixture.deck);
}

for (const position of fixture.positions) {
  test(`last-copy replay, turn ${position.turn}: ${position.scenario}`, () => {
    resetDeal();
    for (const action of fixture.actions.slice(0, position.turn - 1)) {
      assert.ok(moves(game.s).some((legal) => legal.join() === action.join()));
      act(action);
    }
    assert.equal(game.s.p, position.seat);
    assert.equal(game.s.k, position.clues);
    const decision = evaluate(true);
    const selected = decision.rows.find((row) => row.a.join() === position.move.join());
    assert.ok(selected);
    decision.risk.forEach(({ prob }, slot) => {
      assert.ok(Math.abs(prob - position.discardRisk[slot]) < 1e-9, `literal risk for slot ${slot + 1}`);
    });
    for (const [key, expectedHint] of Object.entries(position.expectedHints)) {
      const hint = selectionHint(selected, key);
      const evidence = selected[`${key}DiscardEvidence`];
      if (expectedHint === null) {
        assert.equal(evidence, undefined);
        assert.equal(hint, "");
      } else {
        assert.ok(evidence);
        const safer = decision.rows.find((row) => row.a.join() === evidence.alternative.join());
        assert.ok(safer);
        const kind = safer.a.length === 3 ? "clue" : safer.a[0];
        assert.equal(kind, expectedHint);
        assert.ok(safer[`${key}CopyRisk`] <= selected[`${key}CopyRisk`] + 1e-9);
        assert.ok(safer[`${key}CopyLoss`] <= selected[`${key}CopyLoss`] + 1e-9);
        assert.ok(safer[`${key}CopyRisk`] < selected[`${key}CopyRisk`] || safer[`${key}CopyLoss`] < selected[`${key}CopyLoss`]);
        assert.ok(evidence.gap > evidence.margin);
        assert.ok(hint.trim().length > 0);
        assert.doesNotMatch(hint, /#[0-9]|red|yellow|green|blue|white/i);
      }
    }

    const slot = position.move[1];
    assert.equal(name(game.s.h[game.s.p][slot]), position.actualCard);
    const ceiling = decision.stock.ceiling;
    act(position.move);
    const entry = game.log.at(-1);
    if (position.turn === 9 || position.turn === 13) {
      const review = whatToLearn(entry, selected, "literal");
      assert.match(review, position.turn === 9 ? /could tell this slot held a needed last copy/ :
        /Before the reveal, this slot had a 10% chance/);
      assert.match(review, /1 point out of reach/);
      assert.match(review, /No safer move showed a clear scoring advantage/);
    }
    for (const [lens, hint] of Object.entries(position.expectedHints)) {
      const skill = hint === null ? null : position.turn === 49 ? 4 : 2;
      assert.equal(recommendedTactic(entry, selected, lens), skill);
      if (skill === null) continue;
      const evidence = selected[lens + "DiscardEvidence"];
      for (const change of [
        { error: true }, { [lens + "Rated"]: false }, { [lens + "DiscardEvidence"]: undefined },
        { [lens + "DiscardEvidence"]: { ...evidence, gap: evidence.margin } },
      ]) {
        const unsupported = { ...selected, ...change };
        assert.equal(recommendedTactic(entry, unsupported, lens), null);
      }
      assert.equal(recommendedTactic({ ...entry, s: { ...entry.s, last: 1 } }, selected, lens), null);
    }
    assert.equal(ceiling - evaluate().stock.ceiling, position.pointsLost);
    // Earlier moves were never rated in this replay. Only a supported
    // pre-move comparison can make this discard the featured review lesson.
    const link = `data-turn="${position.turn - 1}">Review turn ${position.turn}</button>`;
    assert.equal(scoreBreakdown().includes(link), Boolean(selected.focusDiscardEvidence));
  });
}
