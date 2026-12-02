// SPDX-License-Identifier: GPL-3.0-only

import { counts, suits } from "./cards.js";
import { shade } from "./table.js";

type TacticCard = [colour: string, rank: number];

interface Hand {
  cards?: TacticCard[];
  receivedClue?: { colour: string; matches: boolean[]; selectSlot?: boolean };
  recipients?: { cards: TacticCard[]; knowledge: string }[];
  choiceFaces?: [TacticCard[], TacticCard[]];
  slotLabels?: boolean;
  equallyLikely?: boolean;
  showUnseenCopies?: boolean;
  stacks?: [colour: string, top: number][];
  discards?: [colour: string, rank: number, discarded: number][];
  facts?: string;
  question: string;
  choices: [string, string];
  correct: 0 | 1;
  hint: string;
  reason: string;
}

interface Tactic {
  title: string;
  rule: string;
  hands: [Hand, Hand, Hand, Hand];
}

// Each skill has a guided example, two course checks, and a later review. A missed check
// changes the position, so remembering the button from the hint cannot pass it.
const tactics: Tactic[] = [
  {
    title: "Find a sure play",
    rule: "A stack takes its next rank. An empty stack needs a 1.",
    hands: [
      {
        facts: "From your clues, you know both cards.",
        stacks: [["Red", 0], ["Blue", 2]],
        choiceFaces: [[["Red", 1]], [["Blue", 4]]],
        question: "Which card can you play now?",
        choices: ["Red 1", "Blue 4"], correct: 0,
        hint: "Count one up from the top of each stack.",
        reason: "Red 1 starts its stack. Blue needs a 3 first.",
      },
      {
        stacks: [["Green", 2], ["Yellow", 3]],
        choiceFaces: [[["Green", 3], ["Yellow", 3]], [["Green", 3]]],
        question: "Which play is certain?",
        choices: ["A 3 that could be Green or Yellow", "Green 3"], correct: 1,
        hint: "Check every colour the card could be.",
        reason: "Green needs a 3. A Yellow 3 would repeat a rank.",
      },
      {
        facts: "Your 4 could be red, white or blue. A blue clue touched your 3 and missed your 4.",
        stacks: [["Red", 3], ["White", 3], ["Blue", 1]],
        choiceFaces: [[["Red", 4], ["White", 4]], [["Blue", 3]]],
        question: "Which play is certain?",
        choices: ["A 4 that could be Red or White", "Blue 3"], correct: 0,
        hint: "A card can be playable even while its colour is unknown.",
        reason: "The miss ruled out Blue for your 4. Red and White both need a 4, so either remaining colour scores.",
      },
      {
        stacks: [["Blue", 1], ["Yellow", 0], ["White", 3]],
        choiceFaces: [[["Blue", 2], ["Yellow", 1]], [["White", 3], ["White", 4]]],
        question: "Which card plays on every possible face?",
        choices: ["Blue 2 or Yellow 1", "White 3 or White 4"], correct: 0,
        hint: "Compare each possible face with its own stack.",
        reason: "Blue needs a 2 and Yellow needs a 1. Either face plays.",
      },
    ],
  },
  {
    title: "Recover a clue",
    rule: "Discarding earns a clue when there is room. A card already on its stack can go.",
    hands: [
      {
        facts: "No clues remain. Green can still reach 5.",
        stacks: [["Blue", 3], ["Green", 4]],
        choiceFaces: [[["Green", 5]], [["Blue", 2]]],
        question: "Which discard keeps all reachable points?",
        choices: ["Green 5", "Blue 2"], correct: 1,
        hint: "Look for a rank the stack has already passed.",
        reason: "Blue 2 has already scored. Discarding it earns a clue.",
      },
      {
        facts: "No clues remain.",
        stacks: [["Red", 3], ["White", 4]],
        choiceFaces: [[["Red", 2], ["Red", 3]], [["White", 4], ["White", 5]]],
        question: "Which unknown card is safe to discard?",
        choices: ["Red 2 or Red 3", "White 4 or White 5"], correct: 0,
        hint: "Test both possible ranks before you discard.",
        reason: "Both red ranks have scored. The white card could be its only 5.",
      },
      {
        facts: "No clues remain.",
        stacks: [["Yellow", 2], ["Blue", 4]],
        choiceFaces: [[["Blue", 5]], [["Yellow", 2], ["Blue", 2]]],
        question: "Which discard keeps all reachable points?",
        choices: ["Blue 5", "A 2 that could be Yellow or Blue"], correct: 1,
        hint: "Compare the known rank with both possible stacks.",
        reason: "Both stacks have scored their 2. Blue can still score its only 5.",
      },
      {
        facts: "No clues remain. The last Green 4 is still in play.",
        stacks: [["White", 4], ["Green", 3]],
        choiceFaces: [[["Green", 3], ["Green", 4]], [["White", 1], ["White", 4]]],
        question: "Which unknown card can you spend for a clue?",
        choices: ["Green 3 or Green 4", "White 1 or White 4"], correct: 1,
        hint: "One card could still be an unbuilt last copy.",
        reason: "Both white ranks have scored. Discarding the green card could lose its last 4.",
      },
    ],
  },
  {
    title: "Protect the last copy",
    rule: "A missing rank blocks every higher rank in its colour. Count the copies that still survive.",
    hands: [
      {
        stacks: [["Green", 2], ["White", 2]],
        discards: [["Green", 3, 1], ["White", 3, 0]],
        choiceFaces: [[["White", 3]], [["Green", 3]]],
        question: "If you must discard a 3, which one?",
        choices: ["White 3", "Green 3"], correct: 0,
        hint: "Which colour could still play a 3 after your discard?",
        reason: "A second White 3 survives. Green needs the copy in your hand.",
      },
      {
        stacks: [["Red", 3], ["Blue", 4]],
        discards: [["Red", 4, 2]],
        choiceFaces: [[["Blue", 5]], [["Red", 5]]],
        question: "Which five can you discard safely?",
        choices: ["Blue 5", "Red 5"], correct: 1,
        hint: "Trace the path from each stack to its 5.",
        reason: "Red can never reach 5 because its 4s are gone. Blue can still finish.",
      },
      {
        stacks: [["White", 2], ["Green", 2]],
        discards: [["Green", 3, 2], ["White", 3, 1], ["White", 4, 1]],
        choiceFaces: [[["Green", 4]], [["White", 4]]],
        question: "Which 4 can you give up?",
        choices: ["Green 4", "White 4"], correct: 0,
        hint: "A surviving 3 keeps the path to a 4 open.",
        reason: "Green has no route to its 4. White can still reach its last 4.",
      },
      {
        facts: "Your teammate holds the other Red 4.",
        stacks: [["Red", 3], ["Blue", 3]],
        discards: [["Red", 4, 0], ["Blue", 4, 1]],
        choiceFaces: [[["Blue", 4]], [["Red", 4]]],
        question: "Which 4 can you discard safely?",
        choices: ["Blue 4", "Red 4"], correct: 1,
        hint: "Count the copy in your teammate’s hand.",
        reason: "Your teammate still holds a Red 4. Discarding your Blue 4 would close the blue stack at 3.",
      },
    ],
  },
  {
    title: "Give a play clue",
    rule: "Your table agrees that a colour clue to the next player asks them to play the rightmost matching card.",
    hands: [
      {
        facts: "Your teammate clues Red. The red stack needs a 2.",
        receivedClue: { colour: "Red", matches: [true, false, true, false], selectSlot: true },
        question: "Which slot are you being asked to play?",
        choices: ["Slot 1", "Slot 3"], correct: 1,
        hint: "Read the marked slots from left to right.",
        reason: "Slot 3 is the rightmost red card. The agreement points to a playable Red 2. The clue itself only tells you the colour.",
      },
      {
        facts: "Blue and Green both need a 2.",
        cards: [["Blue", 2], ["Blue", 4], ["Green", 2], ["Yellow", 1]],
        question: "Which colour clue asks for a ready card?",
        choices: ["Green", "Blue"], correct: 0,
        hint: "Which of the clued cards would your teammate play?",
        reason: "Green points to the ready Green 2. Blue points to Blue 4.",
      },
      {
        facts: "Red needs a 3. White needs a 2.",
        cards: [["Red", 3], ["White", 4], ["Red", 5], ["White", 2]],
        question: "Which clue sets up a play?",
        choices: ["Red", "White"], correct: 1,
        hint: "Check the rank of the rightmost clued card.",
        reason: "White points to the ready 2. Red points to the 5.",
      },
      {
        facts: "Yellow needs a 3. Green needs a 2.",
        cards: [["Green", 2], ["Yellow", 5], ["Green", 4], ["Yellow", 3]],
        question: "Which colour clue sets up a play?",
        choices: ["Yellow", "Green"], correct: 0,
        hint: "Does the rightmost clued card fit its stack?",
        reason: "Yellow points to its ready 3. Green points to its 4 while the stack needs a 2.",
      },
    ],
  },
  {
    title: "Weigh an uncertain discard",
    rule: "Count the copies that would cost a point. Divide by all the copies the slot could hold.",
    hands: [
      {
        stacks: [["Red", 4], ["Blue", 4]],
        choiceFaces: [[["Blue", 3], ["Blue", 4]], [["Red", 4], ["Red", 5]]],
        showUnseenCopies: true,
        question: "Which discard has less chance of losing a point?",
        choices: ["Blue 3 or Blue 4", "Red 4 or Red 5"], correct: 0,
        hint: "Find the option where every possible rank has already scored.",
        reason: "Both blue faces are built. The chance of losing a point is 0/2 for Blue and 1/2 for Red because Red 5 still scores.",
      },
      {
        stacks: [["Yellow", 4], ["Green", 4]],
        choiceFaces: [[["Yellow", 4], ["Yellow", 5]], [["Green", 3], ["Green", 4], ["Green", 5]]],
        showUnseenCopies: true,
        question: "If you must discard, which slot risks a point less often?",
        choices: ["Yellow 4 or Yellow 5", "Green 3, Green 4 or Green 5"], correct: 1,
        hint: "Count the needed faces out of all equally likely faces in each slot.",
        reason: "Only a 5 costs a point. The chance of losing it is 1/3 for Green and 1/2 for Yellow.",
      },
      {
        stacks: [["White", 4], ["Blue", 3]],
        discards: [["Blue", 4, 2]],
        choiceFaces: [[["Blue", 3], ["Blue", 5]], [["White", 4], ["White", 5]]],
        showUnseenCopies: true,
        question: "Which discard is safer?",
        choices: ["Blue 3 or Blue 5", "White 4 or White 5"], correct: 0,
        hint: "Before counting a 5 as a loss, check whether its 4 survives.",
        reason: "Blue has zero risk (0/2). Its 3 is built and its 5 is blocked. White has a 1/2 chance of losing its 5.",
      },
      {
        stacks: [["Red", 4], ["Blue", 4]],
        discards: [["Blue", 1, 1]],
        choiceFaces: [[["Blue", 1], ["Blue", 5]], [["Red", 1], ["Red", 5]]],
        showUnseenCopies: true,
        question: "Which discard has the smaller chance of losing a point?",
        choices: ["The blue card", "The red card"], correct: 1,
        hint: "Two possible faces need not have equal chances.",
        reason: "Only a 5 costs a point. Two possible Red 1s make the red risk 1/3. One possible Blue 1 makes the blue risk 1/2.",
      },
    ],
  },
];

type Extension = Omit<Tactic, "hands"> & { hands: [Hand, Hand, Hand, Hand, Hand, Hand, Hand] };

// The two positions differ only in which teammate already knows a scoring five.
const firstRecipientHand = 5;
function recipientHand(ready: "Bea" | "Dara"): Hand {
  const beaReady = ready === "Bea";
  return {
    facts: "You go first, then Bea, then Dara. One clue remains. Cluing 2 identifies White 2.",
    recipients: [
      { cards: [["White", 2], ["Green", 5]], knowledge: beaReady ? "Knows Green 5" : "No known play" },
      { cards: [["White", 2], ["Blue", 5]], knowledge: beaReady ? "No known play" : "Knows Blue 5" },
    ],
    stacks: [["White", 1], ["Green", 4], ["Blue", 4]],
    question: "Who needs the 2 clue so both teammates can score?",
    choices: ["Clue 2 to Bea", "Clue 2 to Dara"], correct: beaReady ? 1 : 0,
    hint: "Which teammate can already score on their final turn?",
    reason: beaReady ? "Bea can play Green 5. Cluing Dara lets her finish with White 2." :
      "Cluing Bea lets her play White 2. Dara can then score her known Blue 5.",
  };
}

const endgame: Extension = {
  title: "Play the endgame",
  rule: "After the last card is drawn, everyone gets one more turn. At two players, the drawer’s partner goes first and the drawer goes last.",
  hands: [
    {
      facts: "Two players, one card left to draw, one clue. Red and Green are built to 4. The other stacks are finished. You know your Red 5. Green 5 is your partner’s only five, but they don’t know which slot holds it.",
      question: "Which move sets up both points without guessing?",
      choices: ["Play Red 5", "Clue 5"], correct: 1,
      hint: "Who would draw the last card if your partner played their 5 first?",
      reason: "Clue 5 identifies Green 5. Your partner plays it and draws the last card. You can still play Red 5 on your final turn.",
    },
    {
      facts: "Your partner just drew the last card. Only Red can still score and it needs a 4. You know your Red 4. Your partner knows their Red 5. You have a clue.",
      question: "Which move secures both remaining points?",
      choices: ["Play Red 4", "Clue 5"], correct: 0,
      hint: "Count your own remaining turns before spending one on a clue.",
      reason: "This is your last turn. Play Red 4 now and your partner, the drawer, can finish with Red 5.",
    },
    {
      facts: "Your partner just drew the last card. Blue is built to 4. The other stacks are finished. You see Blue 5 in their hand, but they cannot identify its slot. Your cards have all scored. One clue remains.",
      question: "Which move secures the remaining point?",
      choices: ["Discard", "Clue 5"], correct: 1,
      hint: "The player who drew the last card still has a turn.",
      reason: "Clue 5 marks just their Blue 5. Your partner can play Blue 5 on the final turn.",
    },
    {
      facts: "Yellow needs 4. Blue and Green need 3. The final player knows their Yellow 5. You see their Blue 3 marked as a 3. Their other cards cannot score on the final turn.",
      slotLabels: true, equallyLikely: true,
      choiceFaces: [[["Blue", 3], ["Green", 3]], [["Yellow", 4]]],
      question: "Which sure play guarantees a point on the next turn too?",
      choices: ["Play slot 2", "Play slot 4"], correct: 1,
      hint: "After each play, check what the final player will be able to score.",
      reason: "Yellow 4 opens their known Yellow 5 every time (100%). After slot 2, their Blue 3 can score only if you played Green 3 (50%).",
    },
    {
      facts: "Two turns left. Blue needs a 3 and Yellow needs a 4. The final player knows their Blue 4. Their other cards are already built.",
      slotLabels: true,
      choiceFaces: [[["Blue", 3]], [["Yellow", 4]]],
      question: "Which play sets up the last point?",
      choices: ["Play slot 2", "Play slot 4"], correct: 0,
      hint: "Which stack must advance before their known card will fit?",
      reason: "Your Blue 3 opens their Blue 4. Playing Yellow 4 leaves their Blue 4 waiting for a turn that will never come.",
    },
    recipientHand("Dara"),
    recipientHand("Bea"),
  ],
};

const lastFuse: Tactic = {
  title: "The last fuse",
  rule: "On the final turn, a miss with your last fuse scores zero. Compare the two moves by their average final score.",
  hands: [
    {
      facts: "Final turn, 23 points, one fuse. Yellow needs a 4. You know slot 1 is Yellow 2. Slot 2 is equally likely to be Yellow 1 or Yellow 4.",
      question: "Which move has the higher average final score?",
      choices: ["Play slot 2", "Discard slot 1"], correct: 1,
      hint: "Count the whole score you would lose if slot 2 were Yellow 1.",
      reason: "Discarding banks 23. Playing has equal chances of 24 and zero, averaging 12 points.",
    },
    {
      facts: "Final turn, 23 points, two fuses. Yellow needs a 4. Slot 1 is Yellow 2. Slot 2 is equally likely to be Yellow 1 or Yellow 4.",
      question: "Which move has the higher average final score?",
      choices: ["Discard slot 1", "Play slot 2"], correct: 1,
      hint: "Count how many fuses would remain after a miss.",
      reason: "A miss leaves one fuse and 23 points. A hit scores 24. Playing averages 23.5 points. Discarding banks 23.",
    },
    {
      facts: "Final turn, 16 points, one fuse. Blue is built to 3. Your clues tell you that slot 3 is Blue 4.",
      question: "Which move earns the higher final score?",
      choices: ["Play Blue 4", "Discard"], correct: 0,
      hint: "Compare the card’s known rank with the top of its stack.",
      reason: "Blue 4 is a sure play for 17. Discarding ends the game at 16.",
    },
    {
      facts: "Final turn, 20 points, two fuses. Red and Green are finished. Blue is built to 3. Slot 2 is Red 1. Slot 5 is equally likely to be Green 4, Blue 2 or Blue 4.",
      question: "Which move has the higher average final score?",
      choices: ["Play slot 5", "Discard slot 2"], correct: 0,
      hint: "Check which face scores, then count the points you keep on a miss.",
      reason: "Only Blue 4 scores. Playing finishes at 21 one time in three and at 20 otherwise, averaging 20⅓. Discarding banks 20.",
    },
  ],
};

// These optional hands use indices 4–5 in the clue skill, beyond its ordinary review hand.
const firstRememberedHand = 4;
const rememberedColourHands: Hand[] = [
  {
    facts: "Red needed a 2 when you were clued Red. Before your turn, the next player played Red 2. You have room for a clue token.",
    receivedClue: { colour: "Red", matches: [true, false, true, false, false] },
    question: "What do you do with slot 3 now?",
    choices: ["Play slot 3", "Discard slot 3"], correct: 1,
    hint: "Remember which rank Red needed when the clue was given.",
    reason: "The clue pointed to Red 2. The other player built that rank, so discarding yours safely recovers a clue.",
  },
  {
    facts: "Red needed a 2 when you were clued Red. Before your turn, the next player played Blue 2. You have room for a clue token.",
    receivedClue: { colour: "Red", matches: [true, false, true, false, false] },
    question: "What do you do with slot 3 now?",
    choices: ["Play slot 3", "Discard slot 3"], correct: 0,
    hint: "Check which stack changed after your clue.",
    reason: "Only Blue advanced. The agreement pointed to Red 2, and Red still needs that card.",
  },
];
const rememberedColourRule = "With this three-player agreement, you can clue anyone. The rightmost card touched by a colour clue is the rank that colour needs when clued.";

const firstTurnCountHand = 5;
function turnCountHand(players: number, hand: number): Hand {
  const previous = players - 1;
  if (hand === firstTurnCountHand) {
    const order = Array.from({ length: players }, (_, offset) => "Seat " + ((players - 1 + offset) % players + 1));
    return {
      facts: "Seats take turns in number order, wrapping back to seat 1. Seat " + previous +
        " just drew the last card. You’re in seat " + players + " and it’s your turn.",
      question: "Who still has a turn, including you?",
      choices: [order.join(" → "), order.slice(0, -1).join(" → ")], correct: 0,
      hint: "The player who drew the last card also gets a final turn.",
      reason: "Seat " + previous + " drew the last card and goes last. Each seat acts once after that draw.",
    };
  }
  return {
    facts: "This time you drew the last card, in seat " + players + ". Seat " + previous +
      " just gave you a clue. You know your Red 5 is ready. You see a ready Blue 5 in their hand and have a clue token.",
    question: "Which move earns more points by game end?",
    choices: ["Clue Blue to seat " + previous, "Play Red 5"], correct: 1,
    hint: "Count how many turns seat " + previous + " has left.",
    reason: "You drew the last card, so your turn ends the game. Playing Red 5 scores now. Seat " + previous +
      " has no turn left to use a clue.",
  };
}

export interface TacticsState {
  level: number;
  hand: number;
  choice: number | null;
  flipped: boolean;
  missed: number[];
  reviewing: boolean;
  endgameActive: boolean;
  endgameCompleted: boolean;
  fuseActive: boolean;
  fuseCompleted: boolean;
  turnCountPlayers?: number;
}

type CourseProgress = Omit<TacticsState, "hand" | "choice" | "flipped">;

function inExtension(state: CourseProgress): boolean {
  return state.endgameActive || state.fuseActive;
}

function freshHand(progress: CourseProgress, hand: number): TacticsState {
  const hasChoices = progress.level < tactics.length || progress.reviewing || inExtension(progress);
  return { ...progress, hand, choice: null, flipped: hasChoices && Math.random() < 0.5 };
}

function skillIndex(state: TacticsState): number {
  return state.reviewing ? state.missed[0] : state.level;
}

function currentSkill(state: TacticsState) {
  if (state.fuseActive) return lastFuse;
  return state.endgameActive ? endgame : tactics[skillIndex(state)];
}

function inRememberedColour(state: TacticsState): boolean {
  return state.level === 3 && !state.reviewing && !inExtension(state) &&
    state.hand >= firstRememberedHand && state.hand < firstRememberedHand + rememberedColourHands.length;
}

function currentHand(state: TacticsState): Hand {
  if (state.turnCountPlayers !== undefined) return turnCountHand(state.turnCountPlayers, state.hand);
  return inRememberedColour(state) ? rememberedColourHands[state.hand - firstRememberedHand] : currentSkill(state).hands[state.hand];
}

function canTryRememberedColour(state: TacticsState): boolean {
  return state.level === 3 && !state.reviewing && !inExtension(state) && state.hand === 0 &&
    isCorrect(state, tactics[3].hands[0]);
}

export function startRememberedColour(state: TacticsState): TacticsState {
  return canTryRememberedColour(state) ? freshHand(state, firstRememberedHand) : state;
}

export function solvedRememberedColour(state: TacticsState): boolean {
  return inRememberedColour(state) && state.hand === firstRememberedHand + 1 && isCorrect(state, currentHand(state));
}

export function leaveRememberedColour(state: TacticsState): TacticsState {
  return inRememberedColour(state) ? freshHand(state, 1) : state;
}

function isCorrect(state: TacticsState, hand: Hand): boolean {
  return state.choice === (state.flipped ? 1 - hand.correct : hand.correct);
}

export function initialTactics(saved?: string | null): TacticsState {
  if (saved) {
    try {
      const s = JSON.parse(saved);
      const missed = s.missed === undefined ? [] : s.missed;
      const reviewing = s.reviewing === undefined ? false : s.reviewing;
      const endgameActive = s.endgameActive === undefined ? false : s.endgameActive;
      const endgameCompleted = s.endgameCompleted === undefined ? false : s.endgameCompleted;
      const fuseActive = s.fuseActive === undefined ? false : s.fuseActive;
      const fuseCompleted = s.fuseCompleted === undefined ? false : s.fuseCompleted;
      const validFuse = typeof fuseActive === "boolean" && typeof fuseCompleted === "boolean" &&
        (!(fuseActive || fuseCompleted) || endgameCompleted) && !(fuseActive && (reviewing || endgameActive));
      const validEndgame = typeof endgameActive === "boolean" && typeof endgameCompleted === "boolean" &&
        (!(endgameActive || endgameCompleted) || s.level === tactics.length) && !(endgameActive && reviewing);
      const validMisses = Array.isArray(missed) && missed.every((id, i) =>
        Number.isInteger(id) && id >= 0 && id < tactics.length && id <= s.level &&
        (i === 0 || id > missed[i - 1]));
      const extension = fuseActive ? lastFuse : endgameActive ? endgame : null;
      const counting = s.turnCountPlayers !== undefined;
      const validHand = counting ? endgameActive && Number.isInteger(s.turnCountPlayers) &&
        s.turnCountPlayers >= 2 && s.turnCountPlayers <= 5 && (s.hand === firstTurnCountHand || s.hand === firstTurnCountHand + 1) : extension ? s.hand >= 0 && s.hand < extension.hands.length &&
        (!endgameActive || s.hand < 3 || endgameCompleted) : reviewing
        ? s.level === tactics.length && validMisses && missed.length > 0 && s.hand >= 1 && s.hand <= 3
        : s.level === tactics.length ? s.hand === 0 && s.choice === null : (s.hand >= 0 && s.hand < 3) || inRememberedColour(s);
      if (Number.isInteger(s.level) && s.level >= 0 && s.level <= tactics.length &&
          Number.isInteger(s.hand) && validHand && validEndgame && validFuse && validMisses && typeof reviewing === "boolean" &&
          (s.choice === null || s.choice === 0 || s.choice === 1) &&
          (s.flipped === undefined || typeof s.flipped === "boolean")) {
        return { ...(counting ? { turnCountPlayers: s.turnCountPlayers } : {}), level: s.level, hand: s.hand, choice: s.choice, flipped: s.flipped ?? false, missed, reviewing, endgameActive, endgameCompleted, fuseActive, fuseCompleted };
      }
    } catch { /* A damaged save starts a new course. */ }
  }
  return freshHand({ level: 0, missed: [], reviewing: false, endgameActive: false, endgameCompleted: false, fuseActive: false, fuseCompleted: false }, 0);
}

export type ReplayTactic = 0 | 2 | 4 | "last-fuse";

export function startReplayTactic(skill: ReplayTactic): TacticsState {
  if (skill === "last-fuse") return freshHand({
    level: tactics.length, reviewing: false, missed: [], endgameActive: false,
    endgameCompleted: true, fuseActive: true, fuseCompleted: false,
  }, 0);
  return freshHand({
    level: tactics.length, reviewing: true, missed: [skill], endgameActive: false,
    endgameCompleted: false, fuseActive: false, fuseCompleted: false,
  }, 1);
}

export function reviewTactic(state: TacticsState): TacticsState {
  if (!tacticsComplete(state) || !state.missed.length) return state;
  return freshHand({ ...state, reviewing: true }, 3);
}

export function startEndgame(state: TacticsState): TacticsState {
  if (!tacticsComplete(state)) return state;
  return freshHand({ ...state, endgameActive: true }, 0);
}

function canTryTurnCount(state: TacticsState): boolean {
  return state.endgameActive && state.hand === 0 && isCorrect(state, endgame.hands[0]);
}

export function startTurnCount(state: TacticsState, players: number): TacticsState {
  if (!canTryTurnCount(state) || !Number.isInteger(players) || players < 2 || players > 5) return state;
  return freshHand({ ...state, turnCountPlayers: players }, firstTurnCountHand);
}

export function leaveTurnCount(state: TacticsState): TacticsState {
  if (state.turnCountPlayers === undefined) return state;
  const { turnCountPlayers, ...progress } = state;
  return freshHand(progress, 1);
}

function canTrySetup(state: TacticsState): boolean {
  return state.endgameActive && (state.hand === 1 || state.hand === 2) &&
    isCorrect(state, endgame.hands[state.hand]);
}

export function startSetupHand(state: TacticsState): TacticsState {
  if (!canTrySetup(state)) return state;
  return freshHand({ ...state, endgameCompleted: true }, 3);
}

function canTryRecipient(state: TacticsState): boolean {
  return state.endgameActive && state.turnCountPlayers === undefined &&
    (state.hand === 3 || state.hand === 4) && isCorrect(state, currentHand(state));
}

export function standaloneRecipientHand(): TacticsState {
  return freshHand({
    level: tactics.length, reviewing: false, missed: [], endgameActive: true,
    endgameCompleted: true, fuseActive: false, fuseCompleted: false,
  }, firstRecipientHand);
}

export function startRecipientHand(state: TacticsState): TacticsState {
  return canTryRecipient(state) ? freshHand(state, firstRecipientHand) : state;
}

export function startLastFuse(state: TacticsState): TacticsState {
  if (!tacticsComplete(state) || !state.endgameCompleted) return state;
  return freshHand({ ...state, fuseActive: true }, 0);
}

export function leaveEndgame(state: TacticsState): TacticsState {
  if (!inExtension(state)) return state;
  if (state.turnCountPlayers !== undefined) return leaveTurnCount(state);
  return freshHand({ ...state, endgameActive: false, fuseActive: false }, 0);
}

export function chooseTactic(state: TacticsState, choice: number): TacticsState {
  const level = skillIndex(state), skill = currentSkill(state);
  if (!skill || state.choice !== null || (choice !== 0 && choice !== 1)) return state;
  const answered = { ...state, choice };
  if (!inExtension(state) && !inRememberedColour(state) && !isCorrect(answered, currentHand(state)) && !state.missed.includes(level)) {
    answered.missed = [...state.missed, level];
  }
  return answered;
}

export function nextTactic(state: TacticsState): TacticsState {
  const skill = currentSkill(state);
  if (!skill || state.choice === null) return state;
  const correct = isCorrect(state, currentHand(state));
  if (state.turnCountPlayers !== undefined) {
    if (!correct) return { ...state, choice: null };
    return state.hand === firstTurnCountHand ? freshHand(state, state.hand + 1) : leaveTurnCount(state);
  }
  if (state.endgameActive && state.hand >= firstRecipientHand) {
    if (!correct) return { ...state, choice: null };
    return state.hand === firstRecipientHand ? freshHand(state, state.hand + 1) : leaveEndgame(state);
  }
  if (inRememberedColour(state)) {
    if (!correct) return { ...state, choice: null };
    return state.hand === firstRememberedHand ? freshHand(state, state.hand + 1) : leaveRememberedColour(state);
  }
  if (state.reviewing && correct) return freshHand({ ...state, reviewing: false, missed: state.missed.slice(1) }, 0);
  if (state.hand === 0) return correct ? freshHand(state, 1) : { ...state, choice: null };
  if (correct && state.fuseActive) {
    if (state.hand === 2) return freshHand(state, 3);
    return leaveEndgame({ ...state, fuseCompleted: true });
  }
  if (correct && state.endgameActive) return leaveEndgame({ ...state, endgameCompleted: true });
  if (state.endgameActive && state.hand >= 3) return freshHand(state, state.hand === 3 ? 4 : 3);
  if (correct) return freshHand({ ...state, level: state.level + 1 }, 0);
  return freshHand(state, state.hand === 1 ? 2 : 1);
}

function choiceAttributes(state: TacticsState, index: number): string {
  const selection = state.choice === null ? "" : ' disabled aria-pressed="' + (state.choice === index) + '"';
  return ' data-click="tactic-choice" data-choice="' + index + '"' + selection;
}

function tacticFace([colour, value]: TacticCard): string {
  return '<span class="tactic-face" data-tone="' + shade(suits.indexOf(colour), value) +
    '"><span class="tactic-colour">' + colour + '</span> <span class="tactic-rank">' + value + '</span></span>';
}

function stackView(hand: Hand): string {
  if (!hand.stacks) return "";
  const items = hand.stacks.map(([colour, top]) => {
    const suit = suits.indexOf(colour);
    return '<li data-suit="' + suit + '" data-tone="' + shade(suit, top === 0 ? "?" : top) +
      '"><span class="stack-colour">' + colour + '</span> <b class="stack-top">' + (top || "empty") + '</b></li>';
  }).join("");
  return '<section class="tactic-stacks" aria-labelledby="tactic-stacks-label"><h3 id="tactic-stacks-label">Stacks</h3>' +
    '<ul role="list">' + items + '</ul></section>';
}

function discardView(hand: Hand): string {
  if (!hand.discards) return "";
  const items = hand.discards.map(([colour, value, gone]) => {
    const suit = suits.indexOf(colour);
    return '<li data-suit="' + suit + '" data-tone="' + shade(suit, value) +
      '"><span class="discard-face">' + colour + ' ' + value + '</span> · <span class="discard-count">' +
      gone + ' of ' + counts[value] + ' discarded</span></li>';
  }).join("");
  return '<section class="tactic-discards" aria-labelledby="tactic-discards-label"><h3 id="tactic-discards-label">Discard pile</h3>' +
    '<ul role="list" aria-label="Relevant cards">' + items + '</ul></section>';
}

// In these teaching hands the candidate sets are disjoint, all other own slots
// are known, and no visible hand contains any of the listed candidate faces.
function possibleCopies(hand: Hand, faces: TacticCard[]): TacticCard[] {
  return faces.flatMap(card => {
    const [colour, rank] = card;
    const top = hand.stacks?.find(stack => stack[0] === colour)?.[1] ?? 0;
    const gone = hand.discards?.find(discard => discard[0] === colour && discard[1] === rank)?.[2] ?? 0;
    return Array<TacticCard>(counts[rank] - Number(rank <= top) - gone).fill(card);
  });
}

function clueHandView(state: TacticsState, hand: Hand): string {
  if (!hand.cards && !hand.receivedClue) return "";
  const received = hand.receivedClue;
  const colourChoice = state.choice === null ? null : hand.choices[state.flipped ? 1 - state.choice : state.choice];
  const row = received ? received.matches.map((marked, index) => {
    const slot = "Slot " + (index + 1);
    const suit = marked ? suits.indexOf(received.colour) : null;
    const mark = marked ? received.colour : 'Not ' + received.colour.toLowerCase();
    const label = slot + ', ' + mark + ', rank unknown' + (marked ? ', clued' : '');
    const card = ' class="tactic-hand-card" aria-label="' + label + '"';
    const face = '<span class="tactic-slot">' + slot + '</span><span class="tactic-face" data-tone="' +
      shade(suit, "?") + '"><span class="tactic-colour">' + mark + '</span> <span class="tactic-rank">?</span></span>';
    if (!marked || !received.selectSlot) return '<li><span role="img"' + card + (marked ? ' data-marked="true"' : '') + '>' +
      face + (marked ? '<span class="tactic-mark">Clued</span>' : '') + '</span></li>';
    const answer = hand.choices.indexOf(slot);
    return '<li><button type="button"' + card + ' data-marked="true"' + choiceAttributes(state, state.flipped ? 1 - answer : answer) +
      '>' + face + '<span class="tactic-mark">Clued</span></button></li>';
  }) : hand.cards!.map(([colour, value], index) => {
    const marked = colour === colourChoice;
    return '<li><span class="tactic-hand-card" data-suit="' + suits.indexOf(colour) + '"' +
      (marked ? ' data-marked="true"' : '') + '><span class="tactic-slot">Slot ' + (index + 1) + '</span>' +
      tacticFace([colour, value]) + (marked ? '<span class="tactic-mark">Clued</span>' : '') + '</span></li>';
  });
  return '<p id="tactic-hand-label">' + (received ? 'Your hand' : 'Next player’s hand') +
    '</p><ol class="tactic-hand" role="list" aria-labelledby="tactic-hand-label">' + row.join("") + '</ol>';
}

export function tacticsComplete(state: TacticsState): boolean {
  return state.level === tactics.length && !state.reviewing && !inExtension(state);
}

export function tacticsView(state: TacticsState, personalTurn?: number, exhausted = false, replayTurn?: number, standaloneRecipient = false): string {
  const returnLabel = replayTurn === undefined ? "Back to table" : "Back to turn " + replayTurn;
  const close = '<button class="btn" data-click="tactic-close">' + returnLabel + '</button>';
  const level = skillIndex(state), skill = currentSkill(state);
  if (!skill) {
    const nextReview = tactics[state.missed[0]];
    const review = nextReview ? '<button class="btn primary" data-click="tactic-review">Review: ' + nextReview.title + '</button>' : "";
    const personal = personalTurn === undefined
      ? '<button class="btn" id="tactic-risk-example" data-click="tactic-risk-example">Compare two risky discards</button>' : '<button class="btn" id="tactic-personal" data-click="tactic-personal">Try a discard from turn ' + personalTurn + '</button>';
    const extension = '<button class="btn" id="tactic-endgame" data-click="tactic-endgame">' +
      (state.endgameCompleted ? 'Replay the endgame' : 'Play the endgame') + '</button>';
    const fuse = state.endgameCompleted ? '<button class="btn" id="tactic-fuse" data-click="tactic-fuse">' +
      (state.fuseCompleted ? 'Replay the last fuse' : 'Practise the last fuse') + '</button>' : '';
    return '<h2 id="tactic-title" tabindex="-1">Five tactics complete</h2>' +
      (exhausted ? '<p>You’ve checked the available discards from this game.</p>' : '<p>You solved a check for each skill.</p>') + review + personal + fuse + extension + close +
      '<button class="btn" data-click="tactic-restart">Practise again</button>';
  }
  const hand = currentHand(state), answered = state.choice !== null;
  const remembering = inRememberedColour(state);
  const counting = state.turnCountPlayers !== undefined;
  const choosingRecipient = state.endgameActive && !counting && state.hand >= firstRecipientHand;
  const title = '<h2 id="tactic-title" tabindex="-1">' + (choosingRecipient ? 'Choose who to clue' : counting ? 'Count the final turns' : remembering ? 'Remember a colour clue' : skill.title) + '</h2>';
  const table = counting ? state.turnCountPlayers + " players" :
    state.endgameActive && state.hand >= 3 ? "Five players" : "Two players";
  const progress = replayTurn !== undefined ? '<p>Practice hand for turn ' + replayTurn + '</p>' : remembering ? '<p>Three players · ' + (state.hand === firstRememberedHand ? 'Guided hand' : 'Your check') + '</p>' : inExtension(state) ? '<p>' + table + ' · ' + (state.hand === 0 || (counting && state.hand === firstTurnCountHand) ? 'Guided hand' : 'Your check') + '</p>' :
    state.reviewing ? '<p>Review hand</p>' : '<p>Tactic ' + (state.level + 1) + ' of ' + tactics.length + ' · ' +
    (state.hand === 0 ? 'Guided hand' : 'Your check') + '</p>';
  const rule = remembering ? (state.hand === firstRememberedHand ? '<p>' + rememberedColourRule + '</p>' : '<details><summary>Table agreement</summary><p>' + rememberedColourRule + '</p></details>') : state.hand === 0 ? '<p>' + skill.rule + '</p>' : level === 3
    ? '<details><summary>Table agreement</summary><p>' + skill.rule + '</p></details>' : '';
  const choices = state.flipped && !hand.recipients ? [...hand.choices].reverse() : hand.choices;
  const buttons = choices.map((label, i) => {
    // Keep teammate choices in turn order, including when restoring a flipped hand.
    const attributes = choiceAttributes(state, hand.recipients && state.flipped ? 1 - i : i);
    const recipient = hand.recipients?.[i];
    if (recipient) {
      const id = "tactic-recipient-" + i;
      return '<button type="button" class="btn setup-choice" aria-label="' + label + '" aria-describedby="' + id + '"' +
        attributes + '><span class="setup-slot">' + label + '</span><span id="' + id + '">' +
        '<span class="setup-faces">' + recipient.cards.map(tacticFace).join(" ") + '</span>' +
        '<span class="recipient-knowledge">' + recipient.knowledge + '</span></span></button>';
    }
    const faces = hand.choiceFaces?.[state.flipped ? 1 - i : i];
    if (!faces) return '<button type="button" class="btn"' + attributes + '>' +
      (hand.cards && state.hand > 0 ? 'Clue ' : '') + label + '</button>';
    const showOdds = hand.equallyLikely && faces.length > 1;
    const names = faces.map(([colour, value]) => colour + ' ' + value).join(' or ');
    const accessible = hand.slotLabels ? label + ', ' + names + (showOdds ? ', equally likely' : '') : label;
    const slot = hand.slotLabels ? '<span class="setup-slot">' + label + '</span>' : '';
    const copies = hand.showUnseenCopies ? possibleCopies(hand, faces) : faces;
    const description = 'tactic-copies-' + i;
    return '<button type="button" class="btn setup-choice" aria-label="' + accessible + '"' +
      (hand.showUnseenCopies ? ' aria-describedby="' + description + '"' : '') + attributes + '>' +
      slot + '<span class="setup-faces"' + (hand.showUnseenCopies ? ' id="' + description + '"' : '') + '>' +
      copies.map(tacticFace).join('<span class="setup-or">or</span>') +
      '</span>' + (showOdds ? '<small class="setup-odds">Equally likely</small>' : '') + '</button>';
  }).join('');
  const actions = hand.receivedClue?.selectSlot ? '' :
    '<div class="handrow practice-cards" role="group" aria-labelledby="tactic-question">' + buttons + '</div>';
  let feedback = '';
  if (answered) {
    const correct = isCorrect(state, hand);
    const playedExample = solvedRememberedColour(state)
      ? '<details><summary>See a five-player example</summary><p>With five turns left, seat 1 knew they held White 5. Seat 2 clued White to seat 4, who played White 4. Seat 1 then scored White 5. Cluing Blue to the next player scored only Blue 3 on the same deal.</p></details>' : correct && state.endgameActive && state.hand === 0
      ? '<details><summary>See a played example</summary><p>With 23 points, one player knew their Red 5 and could see their partner’s Yellow 5. Cluing 5 let the partner score first, then Red 5 finished the game. Playing Red 5 first left the partner guessing. On this deal they discarded Yellow 5 and finished at 24.</p></details>' : canTrySetup(state)
      ? '<details><summary>See a played example</summary><p>At 22 points, a Blue clue let the partner play Blue 4 and draw the last card. Red 5 and Blue 5 finished the game at 25. On the same deal, playing Red 5 first left the same bots at 24.</p></details>' : '';
    const next = choosingRecipient ? (!correct ? 'Try again' : state.hand === firstRecipientHand ? 'Try a new hand' : 'Finish endgame') : counting ? (!correct ? 'Try again' : state.hand === firstTurnCountHand ? 'Try a new hand' : 'Continue endgame check') : remembering ? (!correct ? 'Try again' : state.hand === firstRememberedHand ? 'Try a new hand' : 'Continue clue practice') : correct && state.reviewing ? 'Finish review' : correct ? (state.hand === 0 || (state.fuseActive && state.hand === 2) ? 'Try a new hand' :
      state.fuseActive ? 'Finish last fuse' : state.endgameActive ? 'Finish endgame' : state.level === tactics.length - 1 ? 'Finish tactics' : 'Next tactic') :
      state.hand === 0 ? 'Try again' : 'Try another hand';
    const setup = canTryRecipient(state) ? '<button class="btn" data-click="tactic-recipient">Choose who to clue</button>' : canTryTurnCount(state) ? '<button class="btn" data-click="tactic-turn-count">Count the final turns</button>' : canTryRememberedColour(state) ? '<button class="btn" data-click="tactic-remember">Try a three-player clue</button>' : canTrySetup(state) ? '<button class="btn" data-click="tactic-setup">Try a five-player hand</button>' : '';
    feedback = '<div class="practice-result"><h3 id="tactic-feedback" tabindex="-1">' +
      (correct ? 'Correct' : 'Look again') + '</h3><p>' + (correct ? hand.reason : hand.hint) +
      '</p>' + playedExample + (correct && (replayTurn !== undefined || (standaloneRecipient && state.hand === firstRecipientHand + 1)) ? '' :
        '<button class="btn primary" data-click="tactic-next">' + next + '</button>') + setup + '</div>';
  }
  const back = replayTurn !== undefined || standaloneRecipient ? '' : counting ? (state.hand === firstTurnCountHand || !isCorrect(state, hand) ?
    '<button class="btn" data-click="tactic-turn-count-back">Back to endgame check</button>' : '') : remembering && !(state.hand > firstRememberedHand && isCorrect(state, hand)) ? '<button class="btn" data-click="tactic-remember-back">Back to clue practice</button>' : inExtension(state) ? '<button class="btn" data-click="tactic-endgame-back">Back to tactics</button>' : '';
  const facts = hand.facts && hand.choiceFaces ? hand.facts.replace(/(Red|Yellow|Green|Blue|White) ([1-5])\b/g, "$1&nbsp;$2") : hand.facts;
  const copyFacts = hand.showUnseenCopies
    ? '<p>Your other slots are known. Your clues and visible cards leave the unseen copies shown, equally likely within each slot.</p>' : '';
  return title + progress + rule + copyFacts + (facts ? '<p>' + facts + '</p>' : '') + stackView(hand) + discardView(hand) +
    '<h3 id="tactic-question">' + hand.question +
    '</h3>' + clueHandView(state, hand) + actions + feedback + '<div class="buttons">' + back + close + '</div>';
}
