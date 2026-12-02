// SPDX-License-Identifier: GPL-3.0-only
import { readFile } from "node:fs/promises";
import { chooseBot, clueMasks, counts, game, initEngine, rank, seatGuidelines, simulate, start } from "../dist/core.js";

const perSeat = Number(process.argv[2] ?? 2000);
const firstSeed = Number(process.argv[3] ?? 12289871);
if (!Number.isSafeInteger(perSeat) || perSeat < 1 || !Number.isSafeInteger(firstSeed)) {
  throw Error("Usage: node scripts/compare-number-clue.mjs [deals per player count] [first seed]");
}
await initEngine(await readFile(new URL("../dist/engine.wasm", import.meta.url)));
const remaining = Array.from({ length: 25 }, (_, card) => counts[rank(card)]);
game.strategyMode = "human";
for (const players of [2, 3, 4, 5]) {
  let off = 0, on = 0, better = 0, worse = 0;
  for (let i = 0; i < perSeat; i++) {
    let seed = (firstSeed + i * 8461 + players * 271) >>> 0;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    game.players = players;
    game.rules = seatGuidelines(players, "human");
    start();
    const world = { h: game.s.h, d: game.s.d.slice().reverse() };
    const knowledge = clueMasks(game.possible);
    const finish = () => simulate(world, knowledge, remaining, chooseBot(), true, -1);
    const baseline = finish();
    game.rules.numberPlay = true;
    const candidate = finish();
    off += baseline;
    on += candidate;
    better += Number(candidate > baseline);
    worse += Number(candidate < baseline);
  }
  console.log(JSON.stringify({ players, deals: perSeat, firstSeed, off: off / perSeat, on: on / perSeat, better, worse }));
}
