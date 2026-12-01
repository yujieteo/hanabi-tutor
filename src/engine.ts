// SPDX-License-Identifier: GPL-3.0-only
import { engineMode } from "./engine-mode.js";

/** Rules shared by the practice table and rollouts, implemented in engine/src/lib.rs. */
export interface GameState {
  p: number;
  h: number[][];
  d: number[];
  t: number[];
  k: number;
  f: number;
  last: number;
}
export type Move = ["play" | "discard", number] | ["color" | "rank", number, number];
type Exports = typeof import("./hanabi_engine_fallback.js");
type EngineSource = URL | string | BufferSource | WebAssembly.Module;
let engine: Exports;
let wire: Uint8Array;
let initialization: Promise<void> | undefined;
const kinds = ["play", "discard", "color", "rank"] as const;
const noCountdown = 255;
const handOffsets = { lengths: 11, cards: 16 };
const deckOffset = 41;
const actionsOffset = 96;

async function loadWasm(source: EngineSource): Promise<Exports> {
  let instance: WebAssembly.Instance;
  if (source instanceof WebAssembly.Module) {
    instance = await WebAssembly.instantiate(source);
  } else {
    let bytes: BufferSource;
    if (typeof source === "string" || source instanceof URL) {
      const response = await fetch(source);
      if (!response.ok) throw new Error(`Rules download failed (${response.status})`);
      bytes = await response.arrayBuffer();
    } else {
      bytes = source;
    }
    instance = (await WebAssembly.instantiate(bytes)).instance;
  }
  return instance.exports as unknown as Exports;
}

async function loadEngine(source: EngineSource): Promise<void> {
  if (engineMode === "portable" || typeof WebAssembly === "undefined") {
    engine = await import("./hanabi_engine_fallback.js");
  } else {
    // Both formats come from engine/src/lib.rs. Restrictive hosts can serve the
    // portable build and avoid issuing a WASM fetch or compilation request.
    engine = await loadWasm(source).catch(() => import("./hanabi_engine_fallback.js"));
  }
  wire = new Uint8Array(engine.memory.buffer, engine.engine_buffer(), 256);
}

/** Initialize once in each JS realm. A worker may receive an already-compiled module. */
export function initEngine(source: EngineSource = new URL("./engine.wasm", import.meta.url)): Promise<void> {
  initialization ??= loadEngine(source).catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

export function playable(board: Pick<GameState, "t">, card: number): boolean {
  return Boolean(engine.engine_playable(card, board.t[Math.floor(card / 5)]));
}
export function score(board: Pick<GameState, "t" | "f">): number {
  const t = board.t;
  return engine.engine_score(board.f, t[0], t[1], t[2], t[3], t[4]);
}
export function over(board: Pick<GameState, "t" | "f" | "last">): boolean {
  const t = board.t;
  return Boolean(engine.engine_over(board.f, board.last, t[0], t[1], t[2], t[3], t[4]));
}

function write(board: GameState): void {
  if (board.h.length < 2 || board.h.length > 5 || board.d.length > 50 || board.t.length !== 5) {
    throw new RangeError("Invalid Hanabi board dimensions");
  }
  wire[0] = board.h.length;
  wire[1] = board.p;
  wire[2] = board.k;
  wire[3] = board.f;
  wire[4] = board.last === -1 ? noCountdown : board.last;
  wire[5] = board.d.length;
  wire.set(board.t, 6);
  board.h.forEach((hand, seat) => {
    if (hand.length > 5) throw new RangeError("A hand can hold at most five cards");
    wire[handOffsets.lengths + seat] = hand.length;
    wire.set(hand, handOffsets.cards + 5 * seat);
  });
  wire.set(board.d, deckOffset);
}

function read(): GameState {
  const hands: number[][] = [];
  for (let seat = 0; seat < wire[0]; seat++) {
    const start = handOffsets.cards + 5 * seat;
    hands.push(Array.from(wire.subarray(start, start + wire[handOffsets.lengths + seat])));
  }
  return {p: wire[1], h: hands, d: Array.from(wire.subarray(deckOffset, deckOffset + wire[5])),
    t: Array.from(wire.subarray(6, 11)), k: wire[2], f: wire[3], last: wire[4] === noCountdown ? -1 : wire[4]};
}

/** Card actions first, then each seat's colours and ranks in first-occurrence order. */
export function moves(board: GameState): Move[] {
  write(board);
  const count = engine.engine_moves();
  if (count < 0) throw new RangeError("Invalid Hanabi board");
  const result: Move[] = [];
  for (let i = 0; i < count; i++) {
    const offset = actionsOffset + 3 * i;
    const kind = kinds[wire[offset]];
    const value = wire[offset + 1];
    if (kind === "color" || kind === "rank") result.push([kind, value, wire[offset + 2]]);
    else result.push([kind, value]);
  }
  return result;
}

export function next(board: GameState, move: Move): GameState {
  write(board);
  const kind = kinds.indexOf(move[0]);
  const value = move[1];
  const target = move[2] ?? noCountdown;
  if (!Number.isInteger(value) || !Number.isInteger(target) || !engine.engine_next(kind, value, target)) {
    throw new RangeError("Move is illegal in this Hanabi position");
  }
  return read();
}
