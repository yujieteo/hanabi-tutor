// SPDX-License-Identifier: GPL-3.0-only
import type { ReplayTactic } from "./tactics.js";
import type {
  GameState,
  LogEntry,
  Move,
  RatingKey,
  RatingRow,
  Snapshot,
} from "./types.js";
import {
  conventionSlot,
  counts,
  evaluate,
  memoryAdvice,
  game,
  label,
  material,
  name,
  next,
  over,
  playable,
  rank,
  relayCue,
  rememberedColour,
  score,
  suit,
  suits,
  who,
} from "./core.js";
function publicPlayOdds(row: RatingRow, key: RatingKey) {
  return (key === "literal" ? row.literalPlayOdds : row.signalPlayOdds) ?? row.playOdds;
}

function lastPlayGain(state: GameState, odds: number): number {
  const banked = score(state);
  return state.f === 1 ? odds * (banked + 1) - banked : odds;
}

function betterBankingMove(e: LogEntry, row: RatingRow, key: RatingKey) {
  const odds = publicPlayOdds(row, key);
  if (e.s.last !== 1 || e.s.f !== 1 || row.a[0] !== "play" || odds === undefined ||
    odds <= 0 || lastPlayGain(e.s, odds) >= -1e-9) return undefined;
  return e.rows.find(other => other.a[0] !== "play" && (key === "literal" || !other.focusRestriction));
}

/** A final discard banks the current score. Its opportunity cost is exact
 * before the ratings worker runs, using the acting seat's public odds. */
function finalScoringPlay(state: GameState, rows: readonly RatingRow[], key: RatingKey, includeRestricted = false) {
  if (state.last !== 1) return null;
  let best: { slot: number; odds: number; gain: number } | null = null;
  for (const row of rows) {
    if (row.a[0] !== "play" || (!includeRestricted && row[`${key}Restriction`])) continue;
    const odds = publicPlayOdds(row, key);
    if (odds === undefined) continue;
    const gain = lastPlayGain(state, odds);
    if (gain > (best?.gain ?? 0) + 1e-9) best = { slot: row.a[1], odds, gain };
  }
  return best;
}

function supportedTempo(row: RatingRow, key: RatingKey) {
  const evidence = row[`${key}TempoEvidence`];
  return row.a[0] === "discard" && row[`${key}Rated`] && !row.error &&
    row[`${key}CopyRisk`] === 0 && !row[`${key}Restriction`] && evidence && evidence.gap > evidence.margin + 1e-9
    ? evidence : undefined;
}

function followUpLesson(entry: LogEntry, chosen: RatingRow): string {
  const state = entry.s;
  if (state.last !== 2 || state.f < 2 || !entry.context.rules.human) return "";
  // With a sure first point and a spare fuse, only the final player's point varies.
  const banked = score(state) + 1;
  const eligible = (row: RatingRow) => row.a[0] === "play" && row.certainPlay &&
    row.focusRated && row.focusExact && !row.focusRestriction &&
    row.focus >= banked - 1e-9 && row.focus <= banked + 1 + 1e-9;
  if (!eligible(chosen)) return "";
  const plays = entry.rows.filter(eligible);
  const better = plays.filter(row => row.focus > chosen.focus + 1e-9);
  const candidates = better.length ? better : chosen.focusRank === 1
    ? plays.filter(row => row.focus < chosen.focus - 1e-9) : [];
  if (!candidates.length) return "";
  const alternative = candidates.reduce((best, row) => row.focus > best.focus ? row : best);
  const chanceAfter = (row: RatingRow) => percentChance(Math.max(0, Math.min(1, row.focus - banked)));
  const stronger = better.length ? alternative : chosen;
  const faces = entry.context.possible[state.p][stronger.a[1]].filter(card => playable(state, card));
  const nextSeat = (state.p + 1) % state.h.length;
  const lead = faces[0];
  const knownFollowUp = faces.length === 1 && rank(lead) < 5 &&
    entry.context.possible[nextSeat].some(cards => cards.length === 1 && cards[0] === lead + 1);
  const setup = knownFollowUp ? " Slot " + (stronger.a[1] + 1) + " sets up your teammate’s known " + name(lead + 1) + "." : "";
  return "Both plays were sure points." + setup + " With your table’s strategy, your teammate’s chance to score on the final turn was " +
    chanceAfter(chosen) + " after your play and " + chanceAfter(alternative) + " after playing slot " +
    (alternative.a[1] + 1) + ".";
}

export function whatToLearn(e: LogEntry, r: RatingRow, key: RatingKey) {
  const moveRank = key === "literal" && r.literalRated ? legalRank(r, e.rows, key) : r[`${key}Rank`],
    actual = r[`${key}DealRank`],
    [type, i, p] = e.a;
  if (type === "play" && key === "focus") {
    const followUp = followUpLesson(e, r);
    if (followUp) return followUp;
  }
  const bank = betterBankingMove(e, r, key);
  if (bank && playable(e.s, e.s.h[e.s.p][i])) {
    const odds = publicPlayOdds(r, key)!;
    const banked = score(e.s);
    const result = actual === 1 ? "The play scored and ranked first after the reveal." : "The play scored.";
    return result + " With one fuse, its " + percentChance(odds) +
      " chance of scoring meant an average finish of " + Number(((banked + 1) * odds).toFixed(2)) +
      ". " + (bank.a[0] === "discard" ? "Discarding" : "Giving a clue") + " guaranteed " + banked + ".";
  }
  if (e.s.last === 1 && type === "play" && !playable(e.s, e.s.h[e.s.p][i])) {
    const odds = publicPlayOdds(r, key);
    const outcome = e.s.f === 1 ? "The miss used the last fuse and reset the score to zero." :
      "The miss used a spare fuse. The team finished on " + score(e.s) + "/25.";
    const ranking = moveRank === 1 ? " This move ranked first with what you knew." : "";
    return (odds === undefined ? outcome : "Before the reveal, this slot had a " + percentChance(odds) +
      " chance to score. " + outcome) + ranking;
  }
  if (type === "discard" && e.s.last === 1) {
    const play = finalScoringPlay(e.s, e.rows, key, key === "literal");
    if (play) {
      const safety = r[`${key}CopyRisk`] === 0 ? " Your clues ruled out losing a needed last copy." : "";
      return "Discarding ended the game at " + score(e.s) + "." + safety +
        " Before the reveal, slot " + (play.slot + 1) + " had a " + percentChance(play.odds) +
        " chance to score. " + (Math.abs(play.gain - 1) < 1e-9
          ? "Playing it would have earned one more point."
          : "Playing it was worth " + pointAmount(play.gain) + " more points on average.");
    }
    const agreement = key === "focus" && r.focusRestriction;
    return "Every discard ends the game at " + score(e.s) + "." + (agreement ? " " + agreement : "");
  }
  if (type === "discard" && r[`${key}Rated`]) {
    const tempo = supportedTempo(r, key);
    if (tempo) {
      return "Your clues ruled out losing a needed last copy. " + label(e.s, tempo.alternative, false) +
        " scored " + pointAmount(tempo.gap) + " more points on average across " +
        (r[`${key}Exact`] ? "all " + r[`${key}Orders`] + " feasible card orders" : r[`${key}Orders`] + " paired deals") +
        " consistent with what you knew.";
    }
    const remaining = e.context.discards.map((count, card) =>
      counts[rank(card)] - count - Number(rank(card) <= e.s.t[suit(card)]));
    const card = e.s.h[e.s.p][i], lost = material(e.s.t, remaining).loss[card];
    const outcome = lost
      ? "The discarded " + name(card) + " was the last reachable copy. Losing it put " + lost +
        (lost === 1 ? " point" : " points") + " out of reach."
      : "This discard kept every reachable rank in play.";
    const evidence = r[`${key}DiscardEvidence`];
    if (lost && !evidence) {
      const risk = r[`${key}CopyRisk`];
      const before = risk === 1 ? "You could tell this slot held a needed last copy." :
        "Before the reveal, this slot had a " + percentChance(risk) + " chance of holding a needed last copy.";
      return before + " " + outcome + " No safer move showed a clear scoring advantage.";
    }
    const decision = evidence ?
      label(e.s, evidence.alternative, false) + " exposed the team to less last-copy loss and scored " +
        pointAmount(evidence.gap) + " more points on average from what you knew."
      : r[`${key}CopyRisk`] === 0 ? "Your clues and visible cards ruled out a last-copy loss." :
        "At the time, no safer move under this policy had a clear scoring advantage.";
    return decision + " " + outcome;
  }
  if (r[`${key}Rated`] && !moveRank) {
    return (e.context.rules.human && key === "focus" &&
        e.humanChoice === e.a.join()
      ? "Your move followed the human rule. The model adds this restriction: "
      : "") + r[`${key}Restriction`];
  }
  if (!moveRank) {
    return "";
  }
  if (moveRank === 1) {
    return actual === 1
      ? "Your move ranked first both before and after the reveal."
      : "Your move ranked first with what you knew. The reveal favoured another move.";
  }
  if (closeToDisplayedLeader(r, e.rows, key)) {
    return "The estimated scores are too close to call.";
  }
  if (e.context.rules.human && key === "focus" && e.humanChoice === e.a.join()) {
    return "You followed the human rule. The computer estimated a higher score for another move.";
  }
  const state = e.s;
  const c = state.h[state.p][i];
  let lesson;
  if (type === "play" && !playable(state, c)) {
    const odds = key === "literal" ? r.literalPlayOdds ?? r.playOdds : r.signalPlayOdds ?? r.playOdds;
    lesson = odds === undefined ? "The play cost a fuse."
      : "The play cost a fuse. Its chance to score before the reveal was " + percentChance(odds) + ".";
  } else if (type === "rank" || type === "color") {
    const slot = key === "focus" ? conventionSlot(e.a, state) : -1;
    if (slot >= 0 && !playable(state, state.h[p][slot])) {
      lesson =
        "The clue signalled a card that could not score. Check which match your teammate will play.";
    } else if (key === "focus" && e.codeNote) {
      lesson =
        "Which teammate gained a playable card from this signal?";
    } else if ((key === "literal" ? r.literalDetail ?? r.detail : r.detail).startsWith("0.00 bits")) {
      lesson = key === "literal" ? "The clue repeated information your teammate already had." :
        "The matches were already known. Did your agreement give the clue a new meaning?";
    } else {
      lesson =
        "Look for a clue your teammate can act on next turn.";
    }
  } else {
    lesson = "Your play scored. The model estimated a higher team finish for another move.";
  }
  return (actual === 1
    ? "Your move ranked first after the reveal. "
    : "") + lesson;
}
function usesLegalRanks(key: RatingKey, move: Move, human: boolean): boolean {
  return key === "literal" || (human && move[0] === "discard");
}
function legalRows(rows: readonly RatingRow[], key: RatingKey): readonly RatingRow[] {
  return key === "literal" ? rows : rows.filter((row) => !row.focusRated || row.focusDealRank !== null);
}
function legalRank(row: RatingRow, rows: readonly RatingRow[], key: RatingKey): number {
  let place = 1;
  for (const other of rows) if (other[key] > row[key] + 1e-9) place++;
  return place;
}
// The worker estimates sampling uncertainty against its recommendation leader.
// Use that interval in a literal ranking only if it also leads all legal moves.
function closeToDisplayedLeader(row: RatingRow, rows: readonly RatingRow[], key: RatingKey): boolean {
  if (row[`${key}Exact`] || !row[`${key}Close`]) return false;
  if (key !== "literal") return true;
  const policyMax = row.literal + row.literalGap;
  return !rows.some(other => other.literal > policyMax + 1e-9);
}

// For a full comparison, sort once and count moves with strictly higher scores.
function legalPlaces(rows: readonly RatingRow[], key: RatingKey): Map<RatingRow, number> {
  const ordered = rows.filter(row => row[`${key}Rated`]).sort((a, b) => b[key] - a[key]);
  const places = new Map<RatingRow, number>();
  let ahead = 0;
  for (const row of ordered) {
    while (ordered[ahead][key] > row[key] + 1e-9) ahead++;
    places.set(row, ahead + 1);
  }
  return places;
}
export function compareMoves(e: LogEntry, key: RatingKey): string {
  const allLegal = usesLegalRanks(key, e.a, e.context.rules.human);
  const legal = legalRows(e.rows, key);
  const places = allLegal ? legalPlaces(legal, key) : null;
  const ranked = legal.map((row) => ({
    row,
    place: !row[`${key}Rated`] ? null : places ? places.get(row) ?? null : row[`${key}Rank`],
  })).sort((left, right) => (left.place ?? Infinity) - (right.place ?? Infinity));
  return "<details><summary>Compare legal moves</summary>" +
    (allLegal ? "<p>At-time ranks compare the expected final score of every legal move. Equal scores share a rank.</p>" : "") +
    "<table><tr><th>Move</th><th>Without hindsight</th><th>With hindsight</th></tr>" +
    ranked.map(({row, place}) =>
      "<tr><td>" + label(e.s, row.a) + "</td><td>" +
      (place ?? (row[`${key}Rated`] ? "Outside policy" : "…")) + "</td><td>" +
      (row[`${key}DealRank`] ?? (row[`${key}Rated`] ? "Outside code" : "…")) +
      "</td></tr>"
    ).join("") + "</table></details>";
}
export function recommendedTactic(e: LogEntry, r: RatingRow, key: RatingKey): ReplayTactic | null {
  if (!r[`${key}Rated`] || r.error || r.a.join() !== e.a.join()) return null;
  if (betterBankingMove(e, r, key)) return "last-fuse";
  const epsilon = 1e-9;
  const eligible = (row: RatingRow) => row[`${key}Rated`] && !row.error &&
    (key === "literal" || !row.focusRestriction);
  if (r.a[0] === "play") {
    const odds = publicPlayOdds(r, key);
    if (odds === undefined || odds >= 1 - epsilon) return null;
    const leader = e.rows.find(other => other[`${key}Rank`] === 1);
    const sureWinner = e.rows.some(other => {
      if (other.a[0] !== "play" || !eligible(other) ||
          (publicPlayOdds(other, key) ?? 0) < 1 - epsilon) return false;
      const gap = other[key] - r[key];
      // The sampled confidence interval is only available for the policy leader.
      return gap > epsilon && (r[`${key}Exact`] ||
        (other === leader && !r[`${key}Close`] && Math.abs(gap - r[`${key}Gap`]) <= epsilon));
    });
    return sureWinner ? 0 : null;
  }
  if (r.a[0] !== "discard" || e.s.last === 1) return null;
  const risk = r[`${key}CopyRisk`], loss = r[`${key}CopyLoss`];
  const evidence = r[`${key}DiscardEvidence`];
  if (!(risk > epsilon && loss > epsilon && evidence && evidence.gap > evidence.margin + epsilon)) return null;
  const witness = e.rows.find(other => other.a.join() === evidence.alternative.join());
  if (!witness || !eligible(witness) || !(witness[key] > r[key] + epsilon)) return null;
  const riskSaved = risk - witness[`${key}CopyRisk`], lossSaved = loss - witness[`${key}CopyLoss`];
  if (!(riskSaved >= -epsilon && lossSaved >= -epsilon && Math.max(riskSaved, lossSaved) > epsilon)) return null;
  return risk >= 1 - epsilon ? 2 : 4;
}

export function reviewLessons(e: LogEntry, r: RatingRow, key: RatingKey) {
  if (!r[`${key}Rated`]) {
    return "";
  }
  const entries = [
    {
      title: "At the time",
      metric: key,
      rankKey: `${key}Rank`,
    },
    { title: "In hindsight", metric: `${key}Deal`, rankKey: `${key}DealRank` },
  ] as const;
  const wholePool = usesLegalRanks(key, e.a, e.context.rules.human);
  const legal = legalRows(e.rows, key);
  const places = wholePool ? legalPlaces(legal, key) : null;
  const skill = recommendedTactic(e, r, key);
  const practiceLabels = { "last-fuse": "Practise the last fuse", 0: "Practise a sure play", 2: "Practise protecting the last copy", 4: "Practise weighing a discard" };
  const practice = skill === null ? "" : '<button class="btn" id="review-tactic" data-click="review-tactic" data-skill="' +
    skill + '">' + practiceLabels[skill] + '</button>';
  return (wholePool ? "" : finalTurnGap(r, key)) + '<div class="leaders">' +
    entries.map(({ title, metric, rankKey }) => {
      const allLegal = places && metric === key;
      const place = (v: RatingRow) => allLegal ? places.get(v) ?? null : v[rankKey];
      const top = legal.filter((v) => place(v) === 1),
        gap = top[0][metric] - r[metric];
      const yourRank = place(r);
      const count = allLegal ? legal.length : metric === key ? r[`${key}Count`] : r[`${key}DealCount`];
      const yourPlace = yourRank
        ? "Your move #" + yourRank + " of " + count + (allLegal ? " legal moves" : "") +
          (gap > 0 ? " · " + gap.toFixed(metric === key ? 2 : 0) + " points behind" : "")
        : "Your move is outside the agreement";
      return "<section><h3>" + title + "</h3><p><b>" +
        label(e.s, top[0].a, metric !== key) + "</b></p><small>" +
        top[0][metric].toFixed(metric === key ? 2 : 0) +
        (metric === key ? " expected points" : " points on this deal") +
        " · " + yourPlace + "</small>" +
        (top.length > 1
          ? "<details><summary>All " + top.length + " tied moves</summary><ul>" +
            top.map((v) => "<li>" + label(e.s, v.a, metric !== key) + "</li>").join("") +
            "</ul></details>"
          : "") + "</section>";
    }).join("") + "</div><h3>What to learn</h3><p>" +
    whatToLearn(e, r, key) + "</p>" + practice;
}
export function drawBudget(b: GameState, gone: number[]) {
  const left = gone.map((n, c) =>
    counts[rank(c)] - n - Number(rank(c) <= b.t[suit(c)])
  );
  const target = material(b.t, left).ceiling;
  const turns = b.last >= 0 ? b.last : b.d.length + b.h.length;
  const slack = turns - (target - b.t.reduce((a, v) => a + v, 0));
  if (b.f === 0 || over(b)) {
    return "";
  }
  const budget = slack >= 0
    ? "For " + target + "/25, at most " + slack + " more discards or missed plays."
    : "The remaining turns cap the score at " + (target + slack) + "/25.";
  return "<p>" + budget + " Clues preserve the deck until the final round.</p>";

}
function endsWithDiscardedCard(entry: LogEntry): boolean {
  const { a, s } = entry;
  if (a[0] === "discard") return s.last === 1;
  return a[0] === "play" && (s.last === 1 || s.f === 1) && !playable(s, s.h[s.p][a[1]]);
}

export function scoreBreakdown() {
  const last = game.log.at(-1);
  const terminalDiscard = last && endsWithDiscardedCard(last);
  const discards = terminalDiscard ? last.context.discards : game.discards;
  const built = game.s.t.reduce((a, b) => a + b, 0),
    ceiling = material(
      game.s.t,
      Array.from({ length: 25 }, (_, c) =>
        counts[rank(c)] - discards[c] -
        Number(rank(c) <= game.s.t[suit(c)])),
    ).ceiling;
  const losses = [];
  let lessonTurn = -1, lesson = "", largestAvoidableLoss = 0;
  for (let i = 0; i < game.log.length; i++) {
    const e = game.log[i], [t, x] = e.a, b = e.s, c = b.h[b.p][x];
    if (endsWithDiscardedCard(e)) continue;
    if (t !== "discard" && (t !== "play" || playable(b, c))) {
      continue;
    }
    const remaining = Array.from(
      { length: 25 },
      (_, v) =>
        counts[rank(v)] - e.context.discards[v] -
        Number(rank(v) <= b.t[suit(v)]),
    );
    const loss = material(b.t, remaining).loss[c];
    if (loss) {
      const chosen = e.rows.find((row) => row.a[0] === t && row.a[1] === x);
      const key = e.context.useSignal ? "focus" : "literal";
      const evidence = chosen?.[`${key}DiscardEvidence`];
      if (evidence && loss > largestAvoidableLoss) {
        largestAvoidableLoss = loss;
        lessonTurn = i;
        lesson = label(b, evidence.alternative, false) +
          " was safer and had a higher expected score. Losing " +
          name(c) + " put " + loss + (loss === 1 ? " point" : " points") + " out of reach.";
      }
      losses.push(
        '<li><button class="reviewlink" data-click="jump-turn" data-turn="' +
          i + '">Turn ' + (i + 1) + " · " + who(b.p) + " · " + name(c) +
          "</button> Lost points: " + loss + ".</li>",
      );
    }
  }
  if (lessonTurn < 0 && last?.s.last === 1 && last.a[0] !== "play") {
    const plays = last.rows.filter((r) => r.a[0] === "play");
    const sure = plays.find((r) => r.certainPlay);
    if (sure) {
      lessonTurn = game.log.length - 1;
      lesson = "On the last turn, slot " + (sure.a[1] + 1) + " was certain to score.";
    } else if (last.s.f > 1 && plays.some((r) => (r.playOdds ?? 0) > 0)) {
      lessonTurn = game.log.length - 1;
      lesson = "A last-turn play had a chance to score. With a spare fuse, a miss would keep the same score.";
    }
  }
  const finalIndex = game.log.findIndex((e) => e.s.last >= 0);
  // Practice can stop immediately after the last card is drawn, before that
  // position appears as the start of a logged turn.
  const finalStart = finalIndex >= 0 ? game.log[finalIndex].s :
    game.s.last > 0 && !over(game.s) ? game.s : null;
  let clockNote = "";
  if (finalStart) {
    const maximum = best(finalStart);
    let detail = "";
    if (finalIndex >= 0) {
      let previous = maximum;
      for (let i = finalIndex; i < game.log.length; i++) {
        const after = game.log[i + 1]?.s ?? game.s;
        const following = best(after);
        if (following < previous) {
          detail = '<p><button class="reviewlink" data-click="jump-turn" data-turn="' +
            i + '">Turn ' + (i + 1) + '</button> was the first move that lowered ' +
            'this hindsight maximum, from ' + previous + ' to ' + following + '.</p>';
          break;
        }
        previous = following;
      }
    }
    if (!detail && over(game.s) && score(game.s) === maximum) {
      detail = "<p>The team reached that score.</p>";
    } else if (!detail && !over(game.s)) {
      detail = "<p>That finish was still possible when practice stopped.</p>";
    }
    clockNote = "<details><summary>Final draw</summary><p>" + score(finalStart) +
      " points built with " + finalStart.last + " turns left. With all hands revealed " +
      "and each player acting in seat order, the highest possible finish was " +
      maximum + "/25.</p>" + detail + "</details>";
  }
  return '<section class="panel"><h2>Team score · ' + score(game.s) +
    "/25</h2><p>" + built + " points built · " +
    (25 - ceiling) + " points lost with last copies · " + (ceiling - built) +
    (ceiling - built === 1 ? " unbuilt point still had" : " unbuilt points still had") +
    " the copies needed " +
    (terminalDiscard ? (last.a[0] === "discard" ? "before the final discard." : "before the missed play ended the game.") : over(game.s) ? "when the game ended." : "when practice stopped.") +
    (game.s.f === 0
      ? " The third blown fuse reset the score to zero."
      : "") +
    "</p>" +
    (lessonTurn >= 0 ? '<p><button class="reviewlink" data-click="jump-turn" data-turn="' +
      lessonTurn + '">Review turn ' + (lessonTurn + 1) + "</button> · " + lesson + "</p>" : "") +
    clockNote +
    (losses.length
      ? "<details><summary>Last copies lost</summary><ul>" +
        losses.join("") + "</ul></details>"
      : "") +
    "</section>";
}
function lastTurnHint(state: GameState, row: RatingRow, key: RatingKey): string | null {
  if (state.last !== 1) return null;
  const rows = evaluate().rows;
  if (!rows.some(other => other.a[0] !== "play" && !other[`${key}Restriction`])) return null;
  const isPlay = row.a[0] === "play";
  const odds = isPlay ? publicPlayOdds(row, key) : 0;
  if (odds === undefined) return null;
  const gain = isPlay ? lastPlayGain(state, odds) : 0;
  if (gain < -1e-9) {
    const banked = score(state);
    const cost = "A miss on the last fuse loses " + banked + (banked === 1 ? " point." : " points.");
    return odds === 0 ? "No possible face scores here. " + cost : cost + " Is the extra point worth the risk?";
  }
  if (row[`${key}Restriction`]) return null;
  const best = finalScoringPlay(state, rows, key);
  if (!best || gain + 1e-9 >= best.gain) return "";
  if (isPlay) return "Compare the chances of scoring with the fuses left.";
  if (best.odds >= 1 - 1e-10) return "This is the last turn. Can your clues identify a certain point?";
  return state.f > 1 ? "This is the last turn. Could a spare fuse give the team another point?" :
    "Compare the chance of gaining a point with the risk of losing the current score.";
}

/** Pre-move evidence only. Safe to show before the player commits. */
export function selectionHint(row: RatingRow, key: RatingKey, useHumanRule = true): string {
  const [action, value, seat] = row.a;
  const finalHint = lastTurnHint(game.s, row, key);
  if (finalHint !== null) return finalHint;
  const playOdds = publicPlayOdds(row, key);
  if (action === "play" && game.s.last !== 1 && game.s.f === 1 && playOdds !== undefined && playOdds < 1 - 1e-10) {
    const consequence = playOdds === 0 ? "This play will miss and end the game at zero." :
      percentChance(1 - playOdds) + " chance to miss. A miss ends the game at zero.";
    const sure = evaluate().rows.some(other => other.a[0] === "play" && other.a[1] !== value &&
      (key === "literal" || !other.focusRestriction) && (publicPlayOdds(other, key) ?? 0) >= 1 - 1e-10);
    return consequence + (sure ? " Another slot is certain to score." : "");
  }
  const human = useHumanRule && key === "focus" && game.rules.human;
  const advice = human ? memoryAdvice() : null;
  const humanMove = advice?.a;
  const finalPlan = advice?.finalPlan;
  // This is a human rule of thumb. A rated move with an equal or better
  // expected score deserves no warning for departing from it.
  if (finalPlan && row.focusRated) {
    const preferred = evaluate().rows.find(other => other.a.join() === humanMove?.join());
    if (preferred?.focusRated && !row.focusRestriction && row.focus >= preferred.focus) return "";
  }
  if (finalPlan === "finishFives" && action === "play" && playOdds !== undefined && playOdds >= 1 - 1e-10) {
    return "Your five can wait. Could a clue set up both remaining points?";
  }
  if (finalPlan === "lastDraw" && (action === "play" || action === "discard")) {
    return "One card is left to draw. Could you set up your partner and keep your own play for later?";
  }
  if (action === "discard") {
    if (game.s.last === 1) {
      const play = finalScoringPlay(game.s, evaluate().rows, key);
      if (play) return play.odds >= 1 - 1e-10
        ? "This is the last turn. Can your clues identify a certain point before you discard?"
        : game.s.f > 1
        ? "This is the last turn. Could a spare fuse give the team another point?"
        : "This is the last turn. Compare the chance of gaining a point with the risk of losing the current score.";
    }
    if (finalPlan === "finishFives") return "Could a clue set up both remaining points?";
    if (finalPlan) {
      return finalPlan === "shot"
        ? "Two turns remain with three fuses. Could you take a scoring chance before passing?"
        : "Can a clue give your final teammate a scoring play?";
    }
    if (supportedTempo(row, key)) {
      if (game.pending?.row === row && game.pending.advice?.[0] === "Human suggestion") {
        return "This discard follows your table rule. The model gives another move a higher expected score.";
      }
      return "This discard looks copy-safe. Could a play or clue use this turn better?";
    }
    const evidence = row[`${key}DiscardEvidence`];
    if (!row[`${key}Rated`] || !evidence) return "";
    const alternative = evidence.alternative[0];
    if (alternative === "play") return "Before risking a last copy, check what your clue marks say about the next stack ranks.";
    if (alternative === "discard") return "Compare the remaining copies across your slots before giving one up.";
    return "Before risking a last copy, check what your teammate can learn from the cards you see.";
  }
  // The human rule and the rollout model can prefer different moves.
  if (humanMove?.join() === row.a.join()) return "";
  if (action === "play" && playOdds === 0) {
    return "None of this card’s possible identities fits a stack yet.";
  }
  if (human && humanMove) {
    if (humanMove[0] === "play" && humanMove[1] === game.lastSignal &&
      (action !== "play" || value !== game.lastSignal)) {
      return "What did the last play clue ask you to do?";
    }
    if (action === "play") {
      if (game.s.last === 2 && row.focusRated && row.focusExact && row.certainPlay && !row.focusRestriction &&
        humanMove[0] === "play" && evaluate().rows.some(other =>
          other.a[0] === "play" && other.a[1] === humanMove[1] && other.certainPlay && !other.focusRestriction &&
          other.focusRated && other.focusExact && other.focus > row.focus + 1e-9)) {
        return "Both plays score. Which leaves your teammate a play on the final turn?";
      }
      if (playOdds === undefined || playOdds >= 1 - 1e-10) return "";
      if (finalPlan === "clue") {
        return "Could a clue set up a point for the teammate taking the last turn?";
      }
      if ((game.s.last === 1 && game.s.f > 1) || finalPlan === "shot") {
        const preferred = humanMove[0] === "play" ? evaluate().rows.find((other) =>
          other.a[0] === "play" && other.a[1] === humanMove[1]) : null;
        return (preferred?.signalPlayOdds ?? preferred?.playOdds ?? 0) > playOdds + 1e-10
          ? "Compare the chances of scoring with the fuses left." : "";
      }
      return "Could this card miss? The human rule waits for certainty or a play signal.";
    }
    if (seat !== undefined) {
      const focus = conventionSlot(row.a, game.s);
      if (focus >= 0 && !playable(game.s, game.s.h[seat][focus])) {
        if (action === "rank") return "Check the only match against the stacks. Would this number clue ask for a play?";
        return "Check the rightmost match against the stacks. That is the card this clue asks for.";
      }
      if (game.s.last >= 0 && (seat - game.s.p + game.players) % game.players >= game.s.last) {
        return "Count the turns left. Will this teammate get another turn?";
      }
      if (focus >= 0 || row.usefulClue) return "";
    }
    if (finalPlan === "shot") {
      return "Two turns remain. Would spending a spare fuse give the team a chance to score?";
    }
    if (humanMove[0] === "play") return game.s.last === 1 && game.s.f > 1
      ? "This is the last turn. Could a spare fuse give the team one more point?"
      : "Check whether your clues already guarantee a scoring play.";
    if (conventionSlot(humanMove, game.s) >= 0) {
      return humanMove[0] === "rank"
        ? "Could a single number match set up a play for the next teammate?"
        : game.rules.rememberColour && game.players >= 3
        ? "Could a colour clue give a teammate a scoring play?"
        : "Could a colour clue set up a play for the next teammate?";
    }
    return "";
  }
  if (row[`${key}Rank`] === 1) return "";
  const restriction = row[`${key}Restriction`];
  if (restriction) {
    if (restriction.includes("signalled a play")) return "What did the last clue ask you to do?";
    if (restriction.includes("relay")) return "Would both requested plays score in order?";
    if (restriction.includes("signal") || restriction.includes("teammate would play")) return "Check how the recipient will read this clue.";
    if (restriction.includes("five")) return "Check which fives still need protection.";
    if (action === "play") return "Check the chance of scoring before risking a fuse.";
    return "Check this move against the table agreement.";
  }
  if (!row[`${key}Rated`] || !row[`${key}Rank`] ||
    (!row[`${key}Exact`] && row[`${key}Close`])) return "";
  return "The model gives another move a higher expected final score.";

}

function percentChance(p: number): string {
  if (p === 0 || p === 1) return (100 * p) + "%";
  if (p < .001) return "<0.1%";
  if (p > .999) return ">99.9%";
  return Number((100 * p).toFixed(1)) + "%";
}

function pointAmount(points: number): string {
  return points > 0 && points < .01 ? "<0.01" : points.toFixed(2);
}

/** Odds from the actor's information at decision time, never from the actual draw. */
export function oddsText(
  row: RatingRow,
  key: RatingKey,
  rules = game.rules,
  alternatives: readonly RatingRow[] = [],
  state = game.s,
): string {
  if (row.a[0] === "discard" && state.last === 1) {
    return "Every discard ends the game at " + score(state) + ". No one has another turn to play the card.";
  }
  let text = key === "literal" && row.literalDetail ? row.literalDetail : row.detail;
  if (row.a[0] === "play") {
    const odds = key === "literal" ? row.literalPlayOdds ?? row.playOdds : row.playOdds;
    if (odds !== undefined) {
      text = percentChance(odds) + " chance to score from your clues and visible cards.";
    }
    if (key === "focus" && row.signalPlayOdds !== undefined) {
      text += " With a truthful play signal: " + percentChance(row.signalPlayOdds) + ".";
    }
    const activeOdds = publicPlayOdds(row, key);
    if (state.f === 1 && activeOdds !== undefined && activeOdds < 1 - 1e-10) {
      text += " " + percentChance(1 - activeOdds) + " chance this play ends the game at zero.";
    }
  }
  if (row.a[0] === "discard") {
    const probability = row[`${key}CopyRisk`], loss = row[`${key}CopyLoss`];
    if (probability !== undefined && loss !== undefined) {
      text = percentChance(probability) + " chance of discarding a needed last copy. " +
        "Average loss from the reachable score: " + pointAmount(loss) + " points.";
    }
    if (row[`${key}Rated`]) {
      const evidence = row[`${key}DiscardEvidence`];
      const policy = key === "literal" ? "literal clues" : rules.human ? "the human table rule" : "the table agreements";
      const orders = row[`${key}Orders`];
      const basis = row[`${key}Exact`] ? orders > 0 ? "all " + orders + " possible orders" : "exact final-turn odds"
        : orders + " paired sampled deals";
      text += " Compared all " + (key === "focus" && (rules.coded || rules.rememberColour) ? "truthful " : "") + "legal moves under " + policy + " using " + basis + ".";
      if (evidence) {
        const kind = evidence.alternative[0];
        const alternative = kind === "play" ? "A safer play" : kind === "discard" ? "A safer discard" : "A safer clue";
        const safer = alternatives.find((other) => other.a.join() === evidence.alternative.join());
        text += " " + alternative + " scores " + pointAmount(evidence.gap) + " more points on average" +
          (row[`${key}Exact`] ? "." : " (±" + pointAmount(evidence.margin) + " points, 4.5 standard errors).");
        if (safer) text += " Its last-copy risk is " + percentChance(safer[`${key}CopyRisk`]) +
          ", averaging " + pointAmount(safer[`${key}CopyLoss`]) + " reachable points lost.";
      } else {
        const tempo = supportedTempo(row, key);
        text += tempo
          ? " Using the turn for a play or clue gained " + pointAmount(tempo.gap) +
            " points on average" + (row[`${key}Exact`] ? "." : " (±" + pointAmount(tempo.margin) + " points, 4.5 standard errors).")
          : " No safer move under this policy had a clear scoring advantage.";
      }
    }
  }
  if (row.a[0] === "rank" && row.a[1] === 5 && key === "focus" && rules.fives && !rules.coded && state.last !== 1) {
    text += " Your table protects a clued five until you know it can score. A five blocked by a missing rank can go.";
  }
  const perfect = row[`${key}Perfect`];
  if (row[`${key}Rated`] && Number.isFinite(perfect) && (key === "literal" || row.focusRank !== null)) {
    const n = row[`${key}Orders`];
    text += row[`${key}Exact`]
      ? " Chance of 25/25 under this policy: " + percentChance(perfect) + "."
      : " Perfect finishes in sampled deals: " + Math.round(perfect * n) + " of " + n + ".";
  }
  return text;
}

export function liveReviewSeat(): number {
  return game.ended ? game.logSeat : game.s.p;
}

function recentOwnTurn(): number {
  const seat = liveReviewSeat();
  return game.log.findLastIndex((entry) => entry.s.p === seat);
}

function atTimePlace(row: RatingRow, rows: readonly RatingRow[], key: RatingKey, human = game.rules.human): string {
  rows = legalRows(rows, key);
  if (usesLegalRanks(key, row.a, human)) {
    return "#" + legalRank(row, rows, key) + " of " + rows.length + " legal moves";
  }
  const rank = row[`${key}Rank`];
  if (rank !== null) return "#" + rank + " of " + row[`${key}Count`];
  return "#" + legalRank(row, rows, key) + " of " + rows.length + " legal moves · outside policy";
}

/** The live inspector exposes the chosen move's numbers only. The winning
 * alternatives and actual card faces belong in the end-of-game review. */
function committedInspector(turn: number): string {
  const entry = game.log[turn];
  if (!entry || entry.s.p !== liveReviewSeat() || entry.s.p >= game.humanCount) return "";
  const row = entry.rows.find((candidate) => candidate.a.join() === entry.a.join());
  if (!row) return "";
  const key = entry.context.useSignal ? "focus" : "literal";
  const rated = row[`${key}Rated`];
  let ranks = '<p role="status">' + (row.error ? "Ranks unavailable for this turn." : "Calculating ranks…") + '</p>';
  if (rated) {
    const hindsight = row[`${key}DealRank`];
    ranks = '<dl class="move-ranks"><dt>At the time</dt><dd>' +
      atTimePlace(row, entry.rows, key, entry.context.rules.human) +
      '</dd><dt>In hindsight</dt><dd>' +
      (hindsight === null ? "Outside agreement" : "#" + hindsight + " of " + row[`${key}DealCount`]) +
      '</dd></dl>';
  }
  return '<details class="move-inspector" id="move-inspector-' + turn +
    '"><summary data-click="inspect-odds" data-turn="' + turn +
    '">Odds and rankings · turn ' + (turn + 1) + '</summary><p>' + oddsText(row, key, entry.context.rules, entry.rows, entry.s) +
    '</p>' + ranks + '</details>';
}

export function latestMoveInspector(): string {
  if (game.ended || game.curtain || game.s.p >= game.humanCount) return "";
  const turn = recentOwnTurn();
  if (turn < 0) return "";
  const entry = game.log[turn];
  return '<section class="panel last-own-move"><b>Your last move</b> · ' +
    label(entry.s, entry.a, false) + committedInspector(turn) + '</section>';
}

export function moveLog() {
  const seat = liveReviewSeat();
  const latest = recentOwnTurn();
  return (game.ended ? '<section class="panel"><h2>Play log</h2>' : "<div>") + '<div class="buttons">' +
    (game.ended && game.humanCount > 1
      ? '<label>Highlight <select data-change="highlight-player">' +
        Array.from(
          { length: game.humanCount },
          (_, i) =>
            '<option value="' + i + '" ' + (i === seat ? "selected" : "") +
            ">" +
            who(i) + "</option>",
        ).join("") +
        "</select></label>"
      : "") +
    '<label><input type="checkbox" ' + (game.onlyMine ? "checked" : "") +
    ' data-change="filter-history"> Only my moves</label></div><ol class="history">' +
    game.log.map((v, i) => {
      const mine = v.s.p === seat;
      if (game.onlyMine && !mine) {
        return "";
      }
      return '<li class="' + (mine ? "myturn" : "") + '"><span>Turn ' +
        (i + 1) + "</span><div>" + (mine
          ? '<b class="mine">' +
            (game.humanCount > 1 ? who(seat) + "’s move" : "Your move") + "</b>"
          : "") +
        describe(v) + eventMarker(v) + (mine && (i !== latest || game.ended) ? committedInspector(i) : "") + (game.ended
          ? ' <button class="reviewlink" data-click="jump-turn" data-turn="' +
            i + '">Review turn ' + (i + 1) + "</button>"
          : "") +
        "</div></li>";
    }).reverse().join("") + "</ol>" + (game.ended ? "</section>" : "</div>");
}
export function copyEvent(v: LogEntry) {
  const [type, i] = v.a, b = v.s, c = b.h[b.p][i];
  if (type !== "discard" && (type !== "play" || playable(b, c))) {
    return null;
  }
  if (rank(c) <= b.t[suit(c)]) {
    return null;
  }
  const remaining = v.context.discards.map((n, id) =>
    counts[rank(id)] - n - Number(rank(id) <= b.t[suit(id)])
  );
  if (remaining[c] > 2) {
    return null;
  }
  const stock = material(b.t, remaining);
  return {
    c,
    last: remaining[c] === 1,
    reachable: rank(c) <= stock.tops[suit(c)],
    loss: stock.loss[c],
    ...(rank(c) > stock.tops[suit(c)] ? { blockedBy: suit(c) * 5 + stock.tops[suit(c)] } : {}),
  };
}
function copyStatus(v: LogEntry, e: NonNullable<ReturnType<typeof copyEvent>>) {
  if (e.last && endsWithDiscardedCard(v)) {
    if (v.a[0] === "discard") return "Last copy discarded · score unchanged";
    return v.s.f === 1 ? "Last copy · last fuse used" : "Last copy · spare fuse used";
  }
  if (e.blockedBy !== undefined) return (e.last ? "Last copy" : "One copy left") + " · blocked by missing " + name(e.blockedBy);
  if (!e.last) return "One copy left";
  return "Last copy lost · −" + e.loss + " possible point" + (e.loss === 1 ? "" : "s");
}
export function eventMarker(v: LogEntry) {
  const e = copyEvent(v);
  if (!e) {
    return "";
  }
  return ' <strong class="copyflag">' + copyStatus(v, e) + "</strong>";
}
export function pileView(
  b: GameState,
  ctx: Pick<Snapshot, "discards">,
  upto: number,
) {
  const rem = ctx.discards.map((n, c) =>
      counts[rank(c)] - n - Number(rank(c) <= b.t[suit(c)])
    ),
    stock = material(b.t, rem);
  const lastCopies = new Map<number, string>();
  let pointsLost = 0;
  for (const entry of game.log.slice(0, upto)) {
    const e = copyEvent(entry);
    if (e?.last) {
      lastCopies.set(e.c, copyStatus(entry, e));
      if (!endsWithDiscardedCard(entry)) pointsLost += e.loss;
    }
  }
  const lines = ctx.discards.flatMap((n, c) => {
    if (!n) {
      return [];
    }
    const status = lastCopies.has(c)
      ? lastCopies.get(c)
      : stock.loss[c]
      ? "! One copy left"
      : rank(c) <= b.t[suit(c)]
      ? "Played"
      : rank(c) > stock.tops[suit(c)]
      ? "Blocked"
      : rem[c] + " left";
    return [
      "<tr><th>" + name(c) + "</th><td>" + n + " of " + counts[rank(c)] + "</td><td>" + status +
      "</td></tr>",
    ];
  });
  const critical = rem.flatMap((_, c) => stock.loss[c] ? [name(c)] : []);
  return '<details class="pileguide"><summary>Discard pile · ' +
    ctx.discards.reduce((a, n) => a + n, 0) + " cards" +
    (pointsLost ? " · " + pointsLost + " possible point" + (pointsLost === 1 ? "" : "s") + " lost" : "") + "</summary><small>Last copies still in play: " +
    (critical.join(", ") || "none") + "</small>" +
    (lines.length
      ? "<table><tr><th>Card</th><th>Discarded</th><th>Status</th></tr>" +
        lines.join("") + "</table>"
      : "") +
    "</details>";
}
export function describe(v: LogEntry) {
  const [type, x, p] = v.a, actor = who(v.s.p), card = v.s.h[v.s.p][x];
  if (type === "rank" || type === "color") {
    const prop = type === "rank" ? rank : suit;
    const slots = v.s.h[p].flatMap((c, i) => prop(c) === x ? [i + 1] : []);
    const recipient = who(p) === "You" ? "you" : who(p);
    const clue = type === "rank" ? "Rank " + x : suits[x];
    const line = actor + " → " + recipient + ": " + clue + " · " +
      (slots.length === 1 ? "slot " : "slots ") + slots.join(", ");
    if (v.codeNote) return line + "<details><summary>Decode clue</summary>" + v.codeNote + "</details>";
    if (!v.context.useSignal) return line;
    const marked = rememberedColour(v.a, v.s, v.context.rules);
    if (marked && marked.card >= 0) return line + "<small>Slot " + (marked.slot + 1) +
      " was marked as " + name(marked.card) + ".</small>";
    const relay = v.context.rules.relay ? relayCue(v.a, v.s) : null;
    if (relay) return line + "<small>Relay: " + who(relay.first) + " #" + (relay.lead + 1) +
      " → " + who(relay.p) + " #" + (relay.tail + 1) + "</small>";
    const slot = conventionSlot(v.a, v.s);
    return line + (slot >= 0 ? "<small>Play slot " + (slot + 1) + "</small>" : "");
  }
  const outcome = type === "discard" ? "+1 clue" : playable(v.s, card) ? "+1 point" : "−1 fuse";
  return actor + (type === "play" ? " played " : " discarded ") + name(card) +
    " (#" + (x + 1) + ") · " + outcome;

}
const memo = new Map<string, number>();
export function clearReviewSearch(): void {
  memo.clear();
}
export function best(s: GameState): number {
  if (over(s)) {
    return score(s);
  }
  let key = JSON.stringify(s);
  const cached = memo.get(key);
  if (cached !== undefined) {
    return cached;
  }
  let current = score(s),
    limit = Math.min(
      s.t.length * 5,
      current + (s.last >= 0 ? s.last : s.d.length + s.h.length),
    );
  let hand = s.h[s.p], seen = new Set<number>(), options: Move[] = [];
  hand.forEach((c, i) => {
    if (seen.has(c)) {
      return;
    }
    seen.add(c);
    if (playable(s, c)) {
      options.push(["play", i]);
    }
  });
  // After the last draw each seat acts at most once. All safe passes then have the same scoring potential.
  const recipient = (s.p + 1) % s.h.length;
  const pass: Move = ["rank", rank(s.h[recipient][0]), recipient];
  if (s.last >= 0) {
    options.push(s.k ? pass : ["discard", 0]);
  } else {
    if (s.k) {
      options.push(pass);
    }
    seen.clear();
    hand.forEach((c, i) => {
      if (seen.has(c)) {
        return;
      }
      seen.add(c);
      if (s.k < 8) {
        options.push(["discard", i]);
      }
      if (!playable(s, c)) {
        options.push(["play", i]);
      }
    });
  }
  let value = 0;
  for (let a of options) {
    value = Math.max(value, best(next(s, a)));
    if (value === limit) {
      break;
    }
  }
  memo.set(key, value);
  return value;
}
export function finalTurnGap(r: RatingRow, key: RatingKey) {
  const max = r[`${key}LegalMax`];
  if (key === "literal" || max === undefined) {
    return "";
  }
  const policyMax = r[key] + r[`${key}Gap`];
  if (max <= policyMax + 1e-9) {
    return "";
  }
  return "<p>Final-turn maximum: " +
    policyMax.toFixed(2) +
    " expected under the agreement, " +
    max.toFixed(2) +
    " across all legal moves.</p>";
}
export function rankPair(
  r: RatingRow,
  rows: readonly RatingRow[],
  replay: boolean,
  key: RatingKey,
  human = game.rules.human,
) {
  const rated = r[`${key}Rated`];
  const box = (title: string, value: string, sub: string) =>
    "<div><small>" + title + "</small><b>" + value + "</b><small>" + sub +
    "</small></div>";
  return (usesLegalRanks(key, r.a, human) ? "" : finalTurnGap(r, key)) + '<div class="ratings">' +
    box(
      "At the time",
      rated ? atTimePlace(r, rows, key, human) : "…",
      rated ? r[key].toFixed(2) + " expected points" : "Calculating",
    ) +
    box(
      "In hindsight",
      replay && rated
        ? (r[`${key}DealRank`] ? "#" + r[`${key}DealRank`] + " of " + r[`${key}DealCount`] : "Outside agreement")
        : "—",
      replay
        ? (rated ? r[`${key}Deal`] + " points on this deal" : "Calculating")
        : "After you confirm",
    ) + "</div>" +
    (r.error
      ? "<p>Ranks unavailable for this turn.</p>"
      : rated && r.a[0] !== "discard" && closeToDisplayedLeader(r, rows, key)
      ? "<small>Too close to separate from the estimated leader.</small>"
      : "");
}
