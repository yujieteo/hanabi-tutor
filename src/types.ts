// SPDX-License-Identifier: GPL-3.0-only
import type { GameState, Move } from "./engine.js";
export type { GameState, Move };
export type Knowledge = number[][][];
export type RatingKey = "literal" | "focus";
export type Advice = [string, string];
export type Rules = Record<string, boolean>;
export interface Stock {
  tops: number[];
  loss: number[];
  ceiling: number;
}
export interface Risk {
  prob: number;
  max: number;
  mean: number;
  five: number;
  text: string;
}
export interface Simulation extends GameState, Stock {
  know: number[][];
  remaining: number[];
  signal: number;
  tail?: number;
}
export interface SharedPlan {
  entries: { p: number; slot: number; groups: number[]; digit: number }[];
  code: number;
  base: number;
  ready: number;
  spent: number;
  recipient: number;
  type: "rank" | "color";
}
export interface Relay {
  first: number;
  p: number;
  lead: number;
  tail: number;
}
export interface Distribution {
  total: number;
  prob: number[][];
  sample(random: () => number): { hand: number[]; deck: number[] };
}
type Metric<S extends string, T> = { [K in `${RatingKey}${S}`]: T };
interface MoveEvidence { alternative: Move; gap: number; margin: number }
export type RatingRow =
  & {
    a: Move;
    detail: string;
    comparison: string;
    usefulClue: boolean;
    playSignal: boolean;
    certainPlay: boolean;
    playOdds?: number;
    signalPlayOdds?: number;
    literalPlayOdds?: number;
    expectedLoss: number;
    literalDetail?: string;
    error?: boolean;
  }
  & Metric<
    | ""
    | "Deal"
    | "DealCount"
    | "Count"
    | "Gap"
    | "Perfect"
    | "Contenders"
    | "Orders",
    number
  >
  & Metric<"CopyRisk" | "CopyLoss", number>
  & Partial<Metric<"CheckTempo", boolean>>
  & Partial<Metric<"DiscardEvidence" | "TempoEvidence", MoveEvidence>>
  & Partial<Metric<"LegalMax", number>>
  & Metric<"Rank" | "DealRank", number | null>
  & Metric<"Rated" | "Exact" | "Close" | "LegalBest", boolean>
  & Metric<"Restriction", string>;
export interface Evaluation {
  rows: RatingRow[];
  own: number[][];
  risk: Risk[];
  stock: Stock;
}
export interface Snapshot {
  s: GameState;
  possible: Knowledge;
  literalPossible: Knowledge;
  discards: number[];
  lastSignal: number | null;
  relayTail: number;
  players: number;
  useSignal: boolean;
  rules: Rules;
}
export interface LogEntry {
  s: GameState;
  a: Move;
  advice: Advice | null;
  rows: RatingRow[];
  humanChoice: string | null;
  context: Snapshot;
  codeNote: string | null;
}
