// SPDX-License-Identifier: GPL-3.0-only
import { groupedFaces, name, rank, suit, suits } from "./cards.js";
import type { PersonalPracticeCase } from "./personal-practice.js";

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

export const matchedFiveCases: readonly PracticeCase[] = [
  {
    seed: 9165098,
    turn: 59,
    stacks: [4, 5, 2, 4, 2],
    discards: discardCounts([
      [0, 2], [1, 1], [2, 1], [5, 1], [7, 1], [8, 1],
      [12, 1], [13, 1], [16, 1], [17, 1], [18, 1], [20, 2], [23, 2],
    ]),
    cards: [{ slot: 1, possibilities: [24] }, { slot: 3, possibilities: [13] }],
    safeSlot: 1,
  },
  {
    seed: 9165365,
    turn: 59,
    stacks: [2, 3, 4, 5, 1],
    discards: discardCounts([
      [0, 1], [1, 1], [2, 2], [3, 1], [5, 2], [8, 2],
      [10, 2], [15, 1], [16, 1], [17, 1], [18, 1], [21, 1], [22, 1],
    ]),
    cards: [{ slot: 1, possibilities: [24] }, { slot: 4, possibilities: [13] }],
    safeSlot: 4,
  },
];
export type PracticeRound = 0 | 1;
const practiceRounds = [practiceCases, matchedFiveCases] as const;

type ReviewHand = PersonalPracticeCase & { reverseChoices: boolean; source: "game" | "alternative" | "sample" };
export interface PracticeState {
  reviewHand?: ReviewHand;
  round: PracticeRound;
  index: 0 | 1;
  firstAnswer: { choice: Choice; reason: string } | null;
  choice: Choice | null;
  reason: string;
  committed: boolean;
  correctCount: number;
}
export function initialPractice(round: PracticeRound = 0): PracticeState {
  return {
    round,
    index: 0,
    firstAnswer: null,
    choice: null,
    reason: "",
    committed: false,
    correctCount: 0,
  };
}
export function initialReviewPractice(
  personal: PersonalPracticeCase | null,
  selectedIndex: number | null = null,
): PracticeState {
  const reverseChoices = Math.random() < 0.5;
  if (personal) {
    return {
      ...initialPractice(),
      reviewHand: { ...personal, reverseChoices, source: selectedIndex !== null && personal.turn !== selectedIndex + 1 ? "alternative" : "game" },
    };
  }
  const sample = practiceCases[1];
  return {
    ...initialPractice(),
    reviewHand: {
      ...sample,
      reverseChoices,
      source: "sample",
      players: 3,
      clues: 0,
      cards: sample.cards.map((card) => ({
        ...card,
        risk: card.slot === sample.safeSlot ? 0 : 0.5,
        expectedLoss: card.slot === sample.safeSlot ? 0 : 1,
        losses: card.slot === sample.safeSlot ? [0] : [2, 0],
        explanation: card.slot === sample.safeSlot
          ? "Green 1 is already on its stack. Discarding it keeps every reachable point."
          : "Slot 1 could be the last Yellow 4. Losing it would also block Yellow 5.",
      })),
    },
  };
}

export function choosePracticeCard(
  state: PracticeState,
  slot: Choice,
): PracticeState {
  if (state.committed) return state;
  const hand = state.reviewHand ?? practiceRounds[state.round][state.index];
  const valid = slot === "keep"
    ? !state.reviewHand && state.round === 0 && state.index === 0
    : hand.cards.some((card) => card.slot === slot);
  return valid ? { ...state, choice: slot } : state;
}
export function commitPractice(state: PracticeState): PracticeState {
  if (state.choice === null || state.committed) return state;
  return {
    ...state,
    committed: true,
    correctCount: state.correctCount +
      Number(
        state.choice ===
          (state.reviewHand ?? practiceRounds[state.round][state.index])
            .safeSlot,
      ),
  };
}
export function nextPractice(state: PracticeState): PracticeState {
  return !state.reviewHand && state.index === 0 && state.committed
    ? {
      ...initialPractice(state.round),
      index: 1,
      correctCount: state.correctCount,
      firstAnswer: state.choice === null
        ? null
        : { choice: state.choice, reason: state.reason },
    }
    : state;
}

function personalReason(reason: string): string {
  const text = reason.trim().replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return text ? "<p>Your reason: <span>" + text + "</span></p>" : "";
}

function matchedFacts(deal: PracticeCase): string {
  const gone = deal.discards.flatMap((count, id) =>
    count && (Math.floor(id / 5) === 2 || Math.floor(id / 5) === 4)
      ? [name(id) + " ×" + count]
      : []
  );
  return "Green is built to " + deal.stacks[2] + " and White to " +
    deal.stacks[4] +
    ". The green and white discards are " + gone.join(", ") +
    ". Each colour starts with two copies of each rank from 2 to 4, and a single 5.";
}
function matchedFeedback(state: PracticeState): string {
  if (!state.committed) return "";
  if (state.index === 0) {
    return '<div class="practice-result"><h3 id="practice-feedback" tabindex="-1">Choice recorded</h3><button class="btn primary" data-click="practice-next">Next hand</button></div>';
  }
  const explanations = [
    "Both White 4s were gone, so White 5 could never score. Losing the last Green 4 would also block Green 5, costing two reachable points.",
    "Green 4 was already on its stack. The white stack could still reach 5, so discarding its only five would cost one reachable point.",
  ];
  const answers = [state.firstAnswer, state];
  const result = matchedFiveCases.map((deal, i) => {
    const answer = answers[i];
    const chosen = deal.cards.find((card) => card.slot === answer?.choice);
    return "<p><b>Hand " + (i + 1) + " · " +
      (chosen ? "You chose " + name(chosen.possibilities[0]) : "") +
      "</b><br>" + explanations[i] + "</p>" +
      personalReason(answer?.reason ?? "");
  }).join("");
  return '<div class="practice-result"><h3 id="practice-feedback" tabindex="-1">' +
    state.correctCount +
    " of 2 safe choices</h3>" + result + "</div>";
}
function reviewBoard(hand: ReviewHand): string {
  const colours = new Set(
    hand.cards.flatMap((card) => card.possibilities.map(suit)),
  );
  const rows = suits.flatMap((colour, i) => {
    if (!colours.has(i)) return [];
    const gone = hand.discards.flatMap((count, id) =>
      count && suit(id) === i ? [rank(id) + " ×" + count] : []
    );
    return [
      "<tr><th scope='row'>" + colour + "</th><td>" + hand.stacks[i] +
      "</td><td>" + (gone.join(", ") || "None") + "</td></tr>",
    ];
  });
  const rule = hand.cards.some(card => card.clue)
    ? "<p>Your table agreed that the rightmost colour match was the next rank at the time of the clue.</p>" : "";
  return rule + "<table><caption>Public cards before the move</caption><thead><tr><th>Colour</th><th>Stack</th><th>Discarded (rank × copies)</th></tr></thead><tbody>" +
    rows.join("") +
    "</tbody></table><p>Each colour starts with three 1s, two each of 2–4, and one 5.</p>";
}

function reviewFeedback(state: PracticeState, hand: ReviewHand): string {
  if (!state.committed) return "";
  const chosen = hand.cards.find((card) => card.slot === state.choice);
  const safe = hand.cards.find((card) => card.slot === hand.safeSlot);
  if (!chosen || !safe) return "";
  const odds = hand.cards.map(card => {
    const percent = card.risk * 100;
    const display = percent > 0 && percent < 0.01 ? "&lt;0.01%" :
      percent < 100 && percent > 99.99 ? "&gt;99.99%" : Number(percent.toFixed(2)) + "%";
    const mean = card.expectedLoss > 0 && card.expectedLoss < 0.01
      ? "&lt;0.01" : Number(card.expectedLoss.toFixed(2)).toString();
    const consequence = card.slot === hand.safeSlot ? "" : "<p>" + card.explanation +
      " On average this discard costs " + mean + (mean === "1" ? " reachable point." : " reachable points.") + "</p>";
    return "<li>Slot " + card.slot + " · " + display +
      " chance of losing a needed last copy." + consequence + "</li>";
  }).join("");
  return '<div class="practice-result"><h3 id="practice-feedback" tabindex="-1">' +
    (chosen.slot === hand.safeSlot ? "Safe discard" : "Slot " + hand.safeSlot + " was safe to discard") +
    "</h3><p>" + safe.explanation + "</p>" + personalReason(state.reason) +
    "<details><summary>Discard odds</summary><ul>" + odds + "</ul></details></div>";
}

export function practiceView(state: PracticeState, backToTactics = false): string {
  const review = state.reviewHand;
  const deal = review ?? practiceRounds[state.round][state.index],
    first = state.index === 0,
    introductory = !review && state.round === 0;
  const facts = review
    ? reviewBoard(review)
    : !introductory
    ? matchedFacts(practiceRounds[state.round][state.index])
    : first
    ? "Red is built to " + deal.stacks[0] +
      ". From your clues and the visible cards, slot 1 can only be " +
      deal.cards[0].possibilities.map(name).join(" or ") + "."
    : "Yellow is built to " + deal.stacks[1] + ", Blue to " + deal.stacks[3] +
      " and Green to " + deal.stacks[2] +
      ". The discard pile includes one Yellow 4, both Blue 3s and one Blue 4.";
  const question = review ? "If you had to discard, which card could you give up without losing a reachable point?" : introductory && first
    ? "Could you discard slot 1 for a clue without losing a reachable point?"
    : "Which discard risks fewer reachable points?";
  const choices: Choice[] = introductory && first
    ? [1, "keep"]
    : deal.cards.map((card) => card.slot);
  if (review?.reverseChoices) choices.reverse();
  const cards = choices.map((slot) => {
    const card = deal.cards.find((v) => v.slot === slot);
    const title = slot === "keep" ? "Keep slot 1" : "Discard slot " + slot;
    const clue = !state.committed && review?.cards.find(v => v.slot === slot)?.clue;
    const group = card && groupedFaces(card.possibilities);
    const faces = clue
      ? "On turn " + clue.turn + ", this was the rightmost " + suits[clue.colour] +
        " match. The stack " + (clue.height ? "was at " + clue.height : "was empty") + "."
      : group ?? (card ? card.possibilities.map(name).join(" or ") : "");
    const note = introductory && first
      ? ""
      : (card && !group && card.possibilities.length > 1
        ? (review ? "Could be " : "Equally likely: ")
        : "") +
        faces;
    return '<button type="button" class="slot" data-click="practice-card" data-slot="' +
      slot +
      '" aria-pressed="' + (state.choice === slot) + '"' +
      (state.committed ? " disabled" : "") +
      '><span class="face">' + title + "</span>" +
      (note ? '<span class="knowledge">' + note + "</span>" : "") + "</button>";
  }).join("");
  let result = review
    ? reviewFeedback(state, review)
    : introductory
    ? ""
    : matchedFeedback(state);
  if (state.committed && introductory) {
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
      conclusion + "</p>" + personalReason(state.reason) +
      (first
        ? '<button class="btn primary" data-click="practice-next">Next hand</button>'
        : "<p>" + state.correctCount + " of 2 safe choices.</p>") +
      "</div>";
  }
  let heading = "Try a discard · " + (state.index + 1) + " of 2";
  if (review) {
    heading = review.source === "sample" ? "Sample hand" :
      (review.source === "alternative" ? "Another turn from your game" : "Your game") + " · Turn " + review.turn;
  }
  const subtitle = review
    ? review.players + " players · " + review.clues +
      (review.clues === 1 ? " clue token" : " clue tokens")
    : "Three players · No clue tokens";
  return '<h2 id="practice-title" tabindex="-1">' + heading + "</h2><p>" +
    subtitle + "</p>" +
    (review ? facts : "<p>" + facts + "</p>") + '<h3 id="practice-question">' +
    question + "</h3>" +
    '<div class="handrow practice-cards" role="group" aria-labelledby="practice-question">' +
    cards + "</div>" +
    (!state.committed && state.choice !== null
      ? '<label>Your reason (optional)<input class="practice-reason" id="practice-reason" type="text" maxlength="240"></label>' +
        '<button class="btn primary" data-click="practice-check">Check my choice</button>'
      : "") +
    result +
    '<button class="btn" data-click="practice-close">' +
    (backToTactics ? "Back to tactics" : review ? "Back to review" : "Back to table") + "</button>";
}
