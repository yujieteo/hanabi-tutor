// SPDX-License-Identifier: GPL-3.0-only
import { name } from "./cards.js";

type Choice = number | "keep";
interface PracticeCase {
  seed: number;
  turn: number;
  stacks: number[];
  discards: number[];
  cards: { slot: number; possibilities: number[] }[];
  safeSlot: number;
}
function discardCounts(entries: [number, number][]): number[] {
  const counts = Array<number>(25).fill(0);
  for (const [id, n] of entries) counts[id] = n;
  return counts;
}
// Public information from the two three-player classroom deals.
export const practiceCases: readonly PracticeCase[] = [
  {
    seed: 870144,
    turn: 29,
    stacks: [4, 3, 1, 0, 2],
    discards: discardCounts([[8, 1], [12, 1], [13, 1], [16, 1], [20, 1]]),
    cards: [{ slot: 1, possibilities: [1, 2, 3] }],
    safeSlot: 1,
  },
  {
    seed: 870150,
    turn: 58,
    stacks: [3, 3, 5, 2, 3],
    discards: discardCounts([
      [0, 1],
      [1, 1],
      [3, 1],
      [5, 1],
      [8, 1],
      [12, 1],
      [13, 1],
      [15, 2],
      [17, 2],
      [18, 1],
      [19, 1],
      [21, 1],
      [22, 1],
      [23, 1],
    ]),
    cards: [{ slot: 1, possibilities: [8, 18] }, {
      slot: 3,
      possibilities: [10],
    }],
    safeSlot: 3,
  },
];

export interface PracticeState {
  index: 0 | 1;
  choice: Choice | null;
  reason: string;
  committed: boolean;
  correctCount: number;
}
export function initialPractice(): PracticeState {
  return {
    index: 0,
    choice: null,
    reason: "",
    committed: false,
    correctCount: 0,
  };
}
export function choosePracticeCard(
  state: PracticeState,
  slot: Choice,
): PracticeState {
  if (state.committed) return state;
  const valid = slot === "keep"
    ? state.index === 0
    : practiceCases[state.index].cards.some((card) => card.slot === slot);
  return valid ? { ...state, choice: slot } : state;
}
export function commitPractice(state: PracticeState): PracticeState {
  if (state.choice === null || state.committed) return state;
  return {
    ...state,
    committed: true,
    correctCount: state.correctCount +
      Number(state.choice === practiceCases[state.index].safeSlot),
  };
}
export function nextPractice(state: PracticeState): PracticeState {
  return state.index === 0 && state.committed
    ? { ...initialPractice(), index: 1, correctCount: state.correctCount }
    : state;
}

export function practiceView(state: PracticeState): string {
  const deal = practiceCases[state.index], first = state.index === 0;
  const facts = first
    ? "Red is built to " + deal.stacks[0] +
      ". From your clues and the visible cards, slot 1 can only be " +
      deal.cards[0].possibilities.map(name).join(" or ") + "."
    : "Yellow is built to " + deal.stacks[1] + ", Blue to " + deal.stacks[3] +
      " and Green to " + deal.stacks[2] +
      ". The discard pile includes one Yellow 4, both Blue 3s and one Blue 4.";
  const question = first
    ? "Could you discard slot 1 for a clue without losing a reachable point?"
    : "Which discard risks fewer reachable points?";
  const choices: Choice[] = first
    ? [1, "keep"]
    : deal.cards.map((card) => card.slot);
  const cards = choices.map((slot) => {
    const card = deal.cards.find((v) => v.slot === slot);
    const title = slot === "keep" ? "Keep slot 1" : "Discard slot " + slot;
    const faces = card ? card.possibilities.map(name).join(" or ") : "";
    const note = first ? "" : (slot === 1 ? "Equally likely: " : "") + faces;
    return '<button type="button" class="slot" data-click="practice-card" data-slot="' +
      slot +
      '" aria-pressed="' + (state.choice === slot) + '"' +
      (state.committed ? " disabled" : "") +
      '><span class="face">' + title + "</span>" +
      (note ? '<span class="knowledge">' + note + "</span>" : "") + "</button>";
  }).join("");
  let result = "";
  if (state.committed) {
    const correct = state.choice === deal.safeSlot;
    const conclusion = first
      ? "Every possible rank in slot 1 is already on the red stack. Discarding earns a clue without putting a point out of reach."
      : "Green 1 is already built. Slot 1 has a one-in-two chance of being the last Yellow 4, which would also block Yellow 5. Blue 4 cannot score because both Blue 3s are gone.";
    result =
      '<div class="practice-result"><h3 id="practice-feedback" tabindex="-1">' +
      (correct
        ? "Safe discard"
        : first
        ? "Look at the stacks again"
        : "Check the remaining copies") +
      "</h3><p>" +
      conclusion + "</p>" + (state.reason.trim()
        ? "<p>Your reason: <span>" +
          state.reason.trim().replaceAll("&", "&amp;").replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;") +
          "</span></p>"
        : "") +
      (first
        ? '<button class="btn primary" data-click="practice-next">Next hand</button>'
        : "<p>" + state.correctCount + " of 2 safe choices.</p>") +
      "</div>";
  }
  return '<h2 id="practice-title" tabindex="-1">Try a discard · ' +
    (state.index + 1) + " of 2</h2>" +
    "<p>Three players · No clue tokens</p><p>" + facts +
    '</p><h3 id="practice-question">' + question + "</h3>" +
    '<div class="handrow practice-cards" role="group" aria-labelledby="practice-question">' +
    cards + "</div>" +
    (!state.committed && state.choice !== null
      ? '<label>Your reason (optional)<input class="practice-reason" id="practice-reason" type="text" maxlength="240"></label>' +
        '<button class="btn primary" data-click="practice-check">Check my choice</button>'
      : "") +
    result +
    '<button class="btn" data-click="practice-close">Back to table</button>';
}
