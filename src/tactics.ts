// SPDX-License-Identifier: GPL-3.0-only

interface Hand {
  facts: string;
  question: string;
  choices: [string, string];
  correct: 0 | 1;
  hint: string;
  reason: string;
}

interface Tactic {
  title: string;
  rule: string;
  hands: [Hand, Hand, Hand];
}

// Each skill has a guided example and two independent checks. A missed check
// changes the position, so remembering the button from the hint cannot pass it.
const tactics: Tactic[] = [
  {
    title: "Find a sure play",
    rule: "A stack takes its next rank. An empty stack needs a 1.",
    hands: [
      {
        facts: "Red is empty. Blue is built to 2. From your clues, you know both cards.",
        question: "Which card can you play now?",
        choices: ["Red 1", "Blue 4"], correct: 0,
        hint: "Count one up from the top of each stack.",
        reason: "Red 1 starts its stack. Blue needs a 3 first.",
      },
      {
        facts: "Green is built to 2. Yellow is built to 3.",
        question: "Which play is certain?",
        choices: ["A 3 that could be Green or Yellow", "Green 3"], correct: 1,
        hint: "Check every colour the card could be.",
        reason: "Green needs a 3. A Yellow 3 would repeat a rank.",
      },
      {
        facts: "Red and White are both built to 3. Blue is built to 1.",
        question: "Which play is certain?",
        choices: ["A 4 that could be Red or White", "Blue 3"], correct: 0,
        hint: "A card can be playable even while its colour is unknown.",
        reason: "Both possible colours need a 4. Blue still needs a 2.",
      },
    ],
  },
  {
    title: "Recover a clue",
    rule: "Discarding earns a clue when there is room. A card already on its stack can go.",
    hands: [
      {
        facts: "No clues remain. Blue is built to 3. Green is built to 4 and can still reach 5.",
        question: "Which discard keeps all reachable points?",
        choices: ["Green 5", "Blue 2"], correct: 1,
        hint: "Look for a rank the stack has already passed.",
        reason: "Blue 2 has already scored. Discarding it earns a clue.",
      },
      {
        facts: "No clues remain. Red is built to 3. White is built to 4.",
        question: "Which unknown card is safe to discard?",
        choices: ["Red 2 or Red 3", "White 4 or White 5"], correct: 0,
        hint: "Test both possible ranks before you discard.",
        reason: "Both red ranks have scored. The white card could be its only 5.",
      },
      {
        facts: "No clues remain. Yellow is built to 2. Blue is built to 4.",
        question: "Which discard keeps all reachable points?",
        choices: ["Blue 5", "A 2 that could be Yellow or Blue"], correct: 1,
        hint: "Compare the known rank with both possible stacks.",
        reason: "Both stacks have scored their 2. Blue can still score its only 5.",
      },
    ],
  },
  {
    title: "Protect the last copy",
    rule: "A missing rank blocks every higher rank in its colour. Count the copies that still survive.",
    hands: [
      {
        facts: "Green and White are built to 2. Each colour started with two 3s. One Green 3 has been discarded. Both White 3s survive.",
        question: "If you must discard a 3, which one?",
        choices: ["White 3", "Green 3"], correct: 0,
        hint: "Which colour could still play a 3 after your discard?",
        reason: "A second White 3 survives. Green needs the copy in your hand.",
      },
      {
        facts: "Red is built to 3 and both Red 4s are discarded. Blue is built to 4. You hold both fives.",
        question: "Which five can you discard safely?",
        choices: ["Blue 5", "Red 5"], correct: 1,
        hint: "Trace the path from each stack to its 5.",
        reason: "Red can never reach 5 because its 4s are gone. Blue can still finish.",
      },
      {
        facts: "White and Green are built to 2. Both Green 3s were discarded. One White 3 survives, and the only surviving White 4 is in your hand.",
        question: "Which 4 can you give up?",
        choices: ["Green 4", "White 4"], correct: 0,
        hint: "A surviving 3 keeps the path to a 4 open.",
        reason: "Green has no route to its 4. White can still reach its last 4.",
      },
    ],
  },
  {
    title: "Give a play clue",
    rule: "Your table agrees that a colour clue to the next player asks them to play the rightmost matching card.",
    hands: [
      {
        facts: "Red needs a 2. Your Red clue marks exactly two cards in the next hand, Red 4 in slot 1 and Red 2 in slot 3.",
        question: "Which slot does the clue ask them to play?",
        choices: ["Slot 1", "Slot 3"], correct: 1,
        hint: "Read the marked slots from left to right.",
        reason: "Slot 3 is the rightmost red match and its Red 2 is ready.",
      },
      {
        facts: "Same table agreement. Blue and Green both need a 2. The next hand, left to right, is Blue 2, Blue 4, Green 2.",
        question: "Which colour clue asks for a ready card?",
        choices: ["Clue Green", "Clue Blue"], correct: 0,
        hint: "Imagine the rightmost card each clue would mark.",
        reason: "Green points to the ready Green 2. Blue points to Blue 4.",
      },
      {
        facts: "Same table agreement. Red needs a 3 and White needs a 2. The next hand, left to right, is Red 3, White 4, Red 5, White 2.",
        question: "Which clue sets up a play?",
        choices: ["Clue Red", "Clue White"], correct: 1,
        hint: "A ready card on the left can share its colour with a later card.",
        reason: "White points to the ready 2. Red points to the 5.",
      },
    ],
  },
  {
    title: "Weigh an uncertain discard",
    rule: "For each possible face, ask whether losing it costs a reachable point. Add the chances of the faces that do.",
    hands: [
      {
        facts: "Red and Blue are built to 4. Each card below has two equally likely faces. There is only one 5 per colour.",
        question: "Which discard has less chance of losing a point?",
        choices: ["Blue 3 or Blue 4", "Red 4 or Red 5"], correct: 0,
        hint: "Find the option where every possible rank has already scored.",
        reason: "Both blue ranks are built. The red card has a one-in-two chance of being the needed 5.",
      },
      {
        facts: "Yellow and Green are built to 4. Within each slot, its listed faces are equally likely.",
        question: "If you must discard, which slot risks a point less often?",
        choices: ["Yellow 4 or Yellow 5", "Green 3, Green 4 or Green 5"], correct: 1,
        hint: "Count the needed faces out of all equally likely faces in each slot.",
        reason: "Only the 5 costs a point. Its chance is one in three for Green and one in two for Yellow.",
      },
      {
        facts: "White is built to 4. Blue is built to 3, but both Blue 4s are gone. Each pair of faces is equally likely.",
        question: "Which discard is safer?",
        choices: ["Blue 3 or Blue 5", "White 4 or White 5"], correct: 0,
        hint: "Before counting a 5 as a loss, check whether its 4 survives.",
        reason: "Blue 3 is built and Blue 5 is blocked. White 5 still scores, so the white card risks a point half the time.",
      },
    ],
  },
];

export interface TacticsState {
  level: number;
  hand: number;
  choice: number | null;
  flipped: boolean;
}

function freshHand(level: number, hand: number): TacticsState {
  return { level, hand, choice: null, flipped: level < tactics.length && Math.random() < 0.5 };
}

function isCorrect(state: TacticsState, hand: Hand): boolean {
  return state.choice === (state.flipped ? 1 - hand.correct : hand.correct);
}

export function initialTactics(saved?: string | null): TacticsState {
  if (saved) {
    try {
      const s = JSON.parse(saved);
      if (s && Number.isInteger(s.level) && s.level >= 0 && s.level <= tactics.length &&
          Number.isInteger(s.hand) && s.hand >= 0 && s.hand < 3 &&
          (s.choice === null || s.choice === 0 || s.choice === 1) &&
          (s.flipped === undefined || typeof s.flipped === "boolean") &&
          (s.level < tactics.length || (s.hand === 0 && s.choice === null))) {
        return { level: s.level, hand: s.hand, choice: s.choice, flipped: s.flipped ?? false };
      }
    } catch { /* A damaged save starts a new course. */ }
  }
  return freshHand(0, 0);
}

export function chooseTactic(state: TacticsState, choice: number): TacticsState {
  if (state.level >= tactics.length || state.choice !== null || (choice !== 0 && choice !== 1)) return state;
  return { ...state, choice };
}

export function nextTactic(state: TacticsState): TacticsState {
  const skill = tactics[state.level];
  if (!skill || state.choice === null) return state;
  const correct = isCorrect(state, skill.hands[state.hand]);
  if (state.hand === 0) return correct ? freshHand(state.level, 1) : { ...state, choice: null };
  if (correct) return freshHand(state.level + 1, 0);
  return freshHand(state.level, state.hand === 1 ? 2 : 1);
}

export function tacticsView(state: TacticsState): string {
  const close = '<button class="btn" data-click="tactic-close">Back to table</button>';
  const skill = tactics[state.level];
  if (!skill) {
    return '<h2 id="tactic-title" tabindex="-1">Five tactics complete</h2>' +
      '<p>You solved a check for each skill.</p>' + close +
      '<button class="btn" data-click="tactic-restart">Practise again</button>';
  }
  const hand = skill.hands[state.hand], answered = state.choice !== null;
  const title = '<h2 id="tactic-title" tabindex="-1">' + skill.title + '</h2>';
  const progress = '<p>Tactic ' + (state.level + 1) + ' of ' + tactics.length + ' · ' +
    (state.hand === 0 ? 'Guided hand' : 'Your check') + '</p>';
  const rule = state.hand === 0 ? '<p>' + skill.rule + '</p>' : state.level === 3
    ? '<details><summary>Table agreement</summary><p>' + skill.rule + '</p></details>' : '';
  const choices = state.flipped ? [...hand.choices].reverse() : hand.choices;
  const buttons = choices.map((label, i) =>
    '<button type="button" class="btn" data-click="tactic-choice" data-choice="' + i + '"' +
    (answered ? ' disabled aria-pressed="' + (state.choice === i) + '"' : '') + '>' + label + '</button>').join('');
  let feedback = '';
  if (answered) {
    const correct = isCorrect(state, hand);
    const next = correct ? (state.hand === 0 ? 'Try a new hand' :
      state.level === tactics.length - 1 ? 'Finish tactics' : 'Next tactic') :
      state.hand === 0 ? 'Try again' : 'Try another hand';
    feedback = '<div class="practice-result"><h3 id="tactic-feedback" tabindex="-1">' +
      (correct ? 'Correct' : 'Look again') + '</h3><p>' + (correct ? hand.reason : hand.hint) +
      '</p><button class="btn primary" data-click="tactic-next">' + next + '</button></div>';
  }
  return title + progress + rule + '<p>' + hand.facts + '</p><h3 id="tactic-question">' + hand.question +
    '</h3><div class="handrow practice-cards" role="group" aria-labelledby="tactic-question">' +
    buttons + '</div>' + feedback + close;
}
