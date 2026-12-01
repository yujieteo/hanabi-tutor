// SPDX-License-Identifier: GPL-3.0-only
import { evaluate, game } from "./core.js";
import { initEngine } from "./engine.js";
import type { Snapshot } from "./types.js";

const ready = initEngine(new URL("./engine.wasm", import.meta.url));
self.onmessage = async (event: MessageEvent<Snapshot>) => {
  await ready;
  Object.assign(game, event.data, { cached: null });
  self.postMessage(evaluate(true).rows);
};
