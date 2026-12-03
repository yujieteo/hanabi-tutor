// SPDX-License-Identifier: GPL-3.0-only
import {
  allMask,
  counts,
  material,
  name,
  rank,
  suit,
  updateKnowledge,
} from "./cards.js";
import {
  clueMasks,
  completesRelay,
  conventionSlot,
  falseRememberedColour,
  rememberedColour,
  remembersColour,
  livePlan,
  matchesCode,
  mergeShared,
  relayCue,
  sharedExplanation,
  sharedPlan,
  signalsAfter,
  validRelay,
} from "./conventions.js";
import { moves, next, over, playable, score } from "./engine.js";
import { chance, distribution, visitOrders } from "./probability.js";
import { game } from "./state.js";
import { continuation, fiveSaveSeat, isSaveAction } from "./strategy.js";
import type {
  Distribution,
  Evaluation,
  GameState,
  Move,
  RatingKey,
  RatingRow,
  Risk,
  Simulation,
} from "./types.js";

export function policyReason(
  a: Move,
  signal: boolean,
  own: number[][],
  loss: number[],
  saveSeat = -1,
  risks: Risk[] | null = null,
) {
  const [t, i, p] = a,
    odds = t === "play" ? chance(own[i], (c) => playable(game.s, c)) : 0;
  if (signal && falseRememberedColour(a, game.s)) {
    return "The newest touched card does not match the rank this colour clue promises.";
  }
  const tailCard = game.relayTail >= 0
    ? game.s.h[(game.s.p + 1) % game.players][game.relayTail]
    : null;
  const signalFits = (c: number) =>
    tailCard === null ? playable(game.s, c) : completesRelay(game.s, c, tailCard);
  const requested = signal && game.lastSignal !== null &&
    chance(own[game.lastSignal], signalFits) > 0;
  if (requested) {
    return t === "play" && i === game.lastSignal
      ? ""
      : "Your teammate signalled a play. Follow it this turn.";
  }
  if (t === "discard" && game.s.last === 1) return "";
  if (signal && game.rules.coded && a.length === 3) {
    return matchesCode(a, livePlan())
      ? ""
      : "This recipient and clue type send the wrong signal.";
  }
  if (signal) {
    const cue = relayCue(a, game.s);
    if (cue) {
      if (!validRelay(cue, game.s)) {
        return "The two relay cards cannot both score in that order.";
      }
      if (
        game.rules.fives && saveSeat >= 0 && saveSeat !== cue.first &&
        saveSeat !== cue.p
      ) return "Keep the last clue for the teammate holding a five.";
      return "";
    }
  }
  if (signal && !game.rules.coded && game.rules.fives) {
    const safeFivePlay = t === "play" && odds >= 1 - 1e-10 &&
      chance(own[i], (c) => rank(c) === 5) >= 1 - 1e-10;
    if (
      saveSeat >= 0 && !safeFivePlay &&
      !(t === "play" && odds >= 1 - 1e-10 &&
        (game.s.k === 8 || saveSeat !== (game.s.p + 1) % game.players)) &&
      !isSaveAction(a, game.s, saveSeat)
    ) {
      return "A teammate holds an unmarked five that can still score. Give a save clue.";
    }
    if (
      t === "discard" && risks &&
      risks.some((r) =>
        r.five + 1e-10 < risks[i].five && r.mean <= risks[i].mean + 1e-10
      )
    ) {
      return "Another slot is less likely to lose a five and costs at most as many points on average.";
    }
    if (
      t === "discard" && chance(own[i], (c) => rank(c) === 5) >= 1 - 1e-10 &&
      own[i].some((w, c) => w && loss[c])
    ) return "Keep this known five. It could still score.";
  }
  if (t === "play") {
    if (odds >= 1 - 1e-10) return "";
    if (game.s.last === 1 && game.s.f > 1 && odds > 0) return "";
    if (signal && game.rules.human && game.s.last === 2 && game.s.f > 2 && odds > 0) return "";
    if (signal && game.rules.risk && game.s.f >= 2 && odds >= .8) return "";
    return "This card might miss. The table agreement requires better odds.";
  }
  if (t === "discard") {
    return signal && game.rules.fives && game.possible[game.s.p][i].every((c) =>
        rank(c) === 5
      ) &&
        own[i].some((w, c) => w > 0 && loss[c] > 0)
      ? "This slot holds a protected five."
      : "";
  }
  const target = signal ? conventionSlot(a, game.s) : -1;
  return p !== undefined && target >= 0 &&
      !playable(game.s, game.s.h[p][target])
    ? "Your teammate would play a card that misses."
    : "";
}
export function applyDiscardRules(
  rows: RatingRow[],
  key: RatingKey,
  risks: Risk[],
) {
  const reason = `${key}Restriction` as const;
  const permitted = rows.filter((r) => !r[reason]);
  const alternatives = permitted.some((r) =>
    r.a[0] === "play" && r.certainPlay ||
    game.s.k >= 2 && r.a.length === 3 &&
      (r.usefulClue || key === "focus" && r.playSignal)
  );
  const candidates = permitted.filter((r) => r.a[0] === "discard");
  for (const r of candidates) {
    const risk = risks[r.a[1]];
    if (risk.prob >= 1 - 1e-10) {
      r[reason] = "Every possible card here is the last copy of a rank the team can still build.";
    } else if (risk.prob > 0 && alternatives) {
      r[reason] =
        "A scoring play or useful clue avoids risking a last copy.";
    } else if (
      candidates.some((other) => {
        const v = risks[other.a[1]];
        return v.prob <= risk.prob + 1e-10 && v.mean <= risk.mean + 1e-10 &&
          (v.prob < risk.prob - 1e-10 || v.mean < risk.mean - 1e-10);
      })
    ) {
      r[reason] =
        "Another discard has a lower last-copy risk or a smaller average loss, with both risks at least as good.";
    }
  }
}
export function selectable(rows: RatingRow[], key: RatingKey) {
  const allowed = rows.filter((r) => !r[`${key}Restriction`]);
  if (allowed.length) return allowed;
  // If every action breaks an agreement, prefer a legal non-play over an unsupported guess.
  const clues = rows.filter((r) => r.a.length === 3);
  if (clues.length) return clues;
  const discards = rows.filter((r) => r.a[0] === "discard");
  if (!discards.length) return rows;
  const min = Math.min(...discards.map((r) => r.expectedLoss));
  return discards.filter((r) => r.expectedLoss <= min + 1e-10);
}
export function recommendedRow(rows: RatingRow[]) {
  const key = game.useSignal ? "focus" : "literal",
    pool = selectable(rows, key);
  return pool.reduce((top, r) => r[key] > top[key] ? r : top);
}
export function simulate(
  world: Pick<GameState, "h" | "d">,
  knowledge: number[][],
  remaining: number[],
  first: Move,
  agreement: boolean,
  initialSignal: number,
) {
  // Samplers produce a stack (last card drawn first). Rust stores the next draw first.
  const w: Simulation = {
    ...game.s,
    h: world.h.map((cards) => cards.slice()),
    d: world.d.slice().reverse(),
    t: game.s.t.slice(),
    ...material(game.s.t, remaining),
    know: knowledge.map((hand) => hand.slice()),
    remaining: remaining.slice(),
    signal: initialSignal,
    tail: agreement ? game.relayTail : -1,
  };
  let action = first;
  while (!over(w)) {
    const [signal, tail] = signalsAfter(
      w,
      action,
      w.signal,
      w.tail ?? -1,
      agreement,
    );
    const [type, slot] = action;
    if (action.length === 3) {
      if (agreement && game.rules.coded) {
        const plan = sharedPlan(w, w.know);
        if (matchesCode(action, plan)) mergeShared(plan, w.know);
      }
      const seat = action[2];
      updateKnowledge(w.know[seat], w.h[seat], type, slot);
      const mark = agreement ? rememberedColour(action, w) : null;
      if (mark && !falseRememberedColour(action, w)) w.know[seat][mark.slot] = 1 << mark.card;
    } else {
      w.know[w.p].splice(slot, 1);
      if (w.d.length) w.know[w.p].push(allMask);
      w.remaining[w.h[w.p][slot]]--;
    }
    Object.assign(w, next(w, action), { signal, tail });
    if (action.length === 2) Object.assign(w, material(w.t, w.remaining));
    if (!over(w)) action = continuation(w, agreement);
  }
  return score(w);
}
function compareDiscards(
  rows: RatingRow[],
  permitted: ReadonlySet<RatingRow>,
  results: number[][],
  key: RatingKey,
  exact: boolean,
  tempoMoves: ReadonlySet<Move>,
) {
  const epsilon = 1e-9;
  rows.forEach((picked, i) => {
    if (picked.a[0] !== "discard") return;
    const copySafe = picked[`${key}CopyRisk`] === 0;
    if (copySafe) {
      if (!picked[`${key}CheckTempo`]) return;
    } else if (picked[`${key}CopyRisk`] <= epsilon) return;
    let largestLowerGap = epsilon;
    rows.forEach((other, j) => {
      if (!permitted.has(other)) return;
      if (copySafe) {
        if (other[`${key}Restriction`] || !tempoMoves.has(other.a)) return;
      } else {
        const riskSaved = picked[`${key}CopyRisk`] - other[`${key}CopyRisk`];
        const lossSaved = picked[`${key}CopyLoss`] - other[`${key}CopyLoss`];
        if (Math.min(riskSaved, lossSaved) < -epsilon || Math.max(riskSaved, lossSaved) <= epsilon) return;
      }
      const gap = other[key] - picked[key];
      if (gap <= largestLowerGap) return;
      // Each pair plays out on identical worlds. Use a conservative sampling
      // margin because several alternatives are inspected for each discard.
      const n = results[i].length;
      const squared = exact ? 0 : results[i].reduce((sum, v, k) =>
        sum + (results[j][k] - v - gap) ** 2, 0);
      const margin = exact ? 0 : 4.5 * Math.sqrt(squared / (n * (n - 1)));
      if (gap - margin > largestLowerGap) {
        largestLowerGap = gap - margin;
        const evidence = { alternative: other.a, gap, margin };
        if (copySafe) picked[`${key}TempoEvidence`] = evidence;
        else picked[`${key}DiscardEvidence`] = evidence;
      }
    });
  });
}

export function pairedRatings(
  rows: RatingRow[],
  model: Distribution,
  signalModel: Distribution | null,
  remaining: number[],
  own: number[][],
  conditional: number[][] | undefined,
  unseenCounts: number[],
  only: RatingKey | null,
  tempoMoves: Record<RatingKey, ReadonlySet<Move>> = { focus: new Set(), literal: new Set() },
) {
  const knowledge = game.possible.map((h) =>
    h.map((list) => list.reduce((mask, c) => mask | (1 << c), 0))
  );
  let seed = 136917;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const samples = 96;
  for (const key of (only ? [only] : ["literal", "focus"] as const)) {
    const results = rows.map((): number[] => []), signal = key === "focus";
    // Reuse a fixed random stream for the alternative interpretation and all candidate moves.
    seed = game.possible[game.s.p].reduce(
      (v, slot) =>
        Math.imul(v, 31) + slot.reduce((m, c) => m + (1 << c), 0) >>> 0,
      136917 + game.s.k + 31 * game.s.f + 127 * game.s.d.length,
    );
    const deckSize = game.s.d.length;
    let exactEnd = deckSize === 0;
    if (deckSize <= 2 && game.s.last !== 1) {
      const masks = knowledge[game.s.p].slice();
      if (signal && signalModel?.total) {
        const ready = game.s.t.reduce(
          (mask, top, i) => top === 5 ? mask : mask | (1 << (5 * i + top)),
          0,
        );
        masks[game.lastSignal!] &= ready;
        if (game.relayTail >= 0) {
          const second =
            game.s.h[(game.s.p + 1) % game.players][game.relayTail];
          masks[game.lastSignal!] &= Array.from(
            { length: 25 },
            (_, c) => completesRelay(game.s, c, second) ? 1 << c : 0,
          ).reduce((a, b) => a | b, 0);
        }
      }
      // Each complete order of the unseen multiset has equal weight, including
      // the order of draws. Enumerating hands alone would bias duplicate cards.
      const handSize = masks.length;
      masks.push(...Array<number>(deckSize).fill(allMask));
      const orders: number[][] = [];
      const exactLimit = 192;
      visitOrders(unseenCounts.slice(), masks, (order) => {
        if (orders.length <= exactLimit) orders.push(order.slice());
      });
      exactEnd = orders.length <= exactLimit;
      if (exactEnd) {
        for (const order of orders) {
          const hands = game.s.h.slice();
          hands[game.s.p] = order.slice(0, handSize);
          const world = { h: hands, d: order.slice(handSize).reverse() };
          rows.forEach((r, i) => results[i].push(
            simulate(world, knowledge, remaining, r.a, signal, game.lastSignal ?? -1),
          ));
        }
      }
    }
    for (let n = 0; n < samples && !exactEnd; n++) {
      const sampler = signal && signalModel?.total ? signalModel : model;
      const draw = sampler.sample(random), hands = game.s.h.slice();
      hands[game.s.p] = draw.hand;
      const world = { h: hands, d: draw.deck };
      rows.forEach((r, i) =>
        results[i].push(
          simulate(
            world,
            knowledge,
            remaining,
            r.a,
            signal,
            game.lastSignal ?? -1,
          ),
        )
      );
    }
    if (game.s.last === 1) {
      const posterior = signal && signalModel?.total ? conditional! : own;
      for (const r of rows) {
        const [t, i] = r.a,
          ok = t === "play"
            ? chance(posterior[i], (c) => playable(game.s, c))
            : 0;
        r[key] = t === "play"
          ? ok * (score(game.s) + 1) +
            (1 - ok) * (game.s.f === 1 ? 0 : score(game.s))
          : score(game.s);
        r[`${key}Exact`] = true;
        r[`${key}Perfect`] = score(game.s) === 24 && t === "play" ? ok : 0;
      }
    } else {
      rows.forEach((r, i) => {
        const n = results[i].length;
        r[key] = results[i].reduce((a, b) => a + b, 0) / n;
        r[`${key}Perfect`] = results[i].filter((v) => v === 25).length / n;
        r[`${key}Orders`] = n;
        if (exactEnd) r[`${key}Exact`] = true;
      });
    }
    const actual = { h: game.s.h, d: game.s.d.slice().reverse() };
    const code = signal && game.rules.coded ? livePlan() : null;
    const truthful = code
      ? rows.filter((r) => r.a.length !== 3 || matchesCode(r.a, code))
      : signal && remembersColour(game.rules, game.players)
      ? rows.filter((r) => !falseRememberedColour(r.a, game.s))
      : rows;
    for (const r of rows) {
      r[`${key}Deal`] = simulate(
        actual,
        knowledge,
        remaining,
        r.a,
        signal,
        game.lastSignal ?? -1,
      );
    }
    for (const r of rows) {
      r[`${key}DealRank`] = truthful.includes(r)
        ? 1 +
          truthful.filter((other) => other[`${key}Deal`] > r[`${key}Deal`])
            .length
        : null;
      r[`${key}DealCount`] = truthful.length;
    }
    // Rank every legal first move, but never coach the player to issue a false
    // play signal or ignore a viable request that their table agreed to follow.
    const coachingAlternatives = truthful.filter(({ a }) => {
      if (!signal) return true;
      if (signalModel?.total) return a[0] === "play" && a[1] === game.lastSignal;
      if (a[2] === undefined) return true;
      const relay = relayCue(a, game.s);
      if (relay) return validRelay(relay, game.s);
      const slot = conventionSlot(a, game.s);
      return slot < 0 || playable(game.s, game.s.h[a[2]][slot]);
    });
    if (game.s.last !== 1) compareDiscards(rows, new Set(coachingAlternatives), results, key, exactEnd, tempoMoves[key]);
    const pool = selectable(rows, key), eligible = new Set(pool);
    const top = rows.indexOf(
      pool.reduce((best, r) => r[key] > best[key] ? r : best),
    );
    if (game.s.last === 1) {
      const legalMax = Math.max(...truthful.map((r) => r[key]));
      for (const r of rows) {
        r[`${key}LegalMax`] = legalMax;
        r[`${key}LegalBest`] = truthful.includes(r) && Math.abs(r[key] - legalMax) < 1e-10;
      }
    }
    rows.forEach((r, i) => {
      const gap = rows[top][key] - r[key];
      r[`${key}Gap`] = gap;
      const variance = exactEnd ? 0 : results[i].reduce(
        (sum, v, n) => sum + (results[top][n] - v - gap) ** 2,
        0,
      ) / (samples - 1);
      r[`${key}Close`] =
        gap <= Math.max(1e-9, 2 * Math.sqrt(variance / samples));
      r[`${key}Rank`] = eligible.has(r)
        ? 1 + pool.filter((v) => v[key] > r[key] + 1e-9).length
        : null;
      r[`${key}Rated`] = true;
      r[`${key}Count`] = pool.length;
    });
    if (!exactEnd) {
      const contenders = pool.filter((r) => r[`${key}Close`]).length;
      rows.forEach((r) => r[`${key}Contenders`] = contenders);
    }
  }
}
export function evaluate(run = false): Evaluation {
  if (!game.rules.coded && !remembersColour(game.rules, game.players)) return evaluateView(run);
  if (game.cached && (!run || game.cached.rows[0].focusRated)) {
    return game.cached;
  }
  const decoded = game.possible;
  game.cached = null;
  const agreed = evaluateView(run, "focus");
  try {
    game.cached = null;
    game.possible = game.literalPossible;
    const literal = evaluateView(run, "literal");
    agreed.rows.forEach((r, i) => {
      r.literalPlayOdds = literal.rows[i].playOdds;
      r.literalDetail = literal.rows[i].detail;
      Object.assign(
        r,
        Object.fromEntries(
          Object.entries(literal.rows[i]).filter(([key]) =>
            key.startsWith("literal")
          ),
        ),
      );
    });
  } finally {
    game.possible = decoded;
    game.cached = agreed;
  }
  return agreed;
}
// A preview can be rendered before its worker finishes comparing moves.
const unrated = {
  literalDeal: NaN,
  focusDeal: NaN,
  literalDealCount: 0,
  focusDealCount: 0,
  literalCount: 0,
  focusCount: 0,
  literalGap: NaN,
  focusGap: NaN,
  literalPerfect: NaN,
  focusPerfect: NaN,
  literalContenders: 0,
  focusContenders: 0,
  literalOrders: 0,
  focusOrders: 0,
  literalRank: null,
  focusRank: null,
  literalDealRank: null,
  focusDealRank: null,
  literalRated: false,
  focusRated: false,
  literalExact: false,
  focusExact: false,
  literalClose: false,
  focusClose: false,
  literalLegalBest: false,
  focusLegalBest: false,
};

export function evaluateView(
  run = false,
  only: RatingKey | null = null,
): Evaluation {
  if (
    game.cached &&
    (!run ||
      game.cached.rows.every((row) => row.focusRated && row.literalRated))
  ) return game.cached;
  const publicPool = Array.from(
    { length: 25 },
    (_, c) =>
      counts[rank(c)] - Number(rank(c) <= game.s.t[suit(c)]) - game.discards[c],
  );
  const pool = publicPool.slice();
  game.s.h.forEach((hand, p) => {
    if (p !== game.s.p) hand.forEach((c) => pool[c]--);
  });
  // A clue giver and recipient can both see the other hands. Neither can
  // use the giver's hidden cards to explain what the recipient should know.
  const commonPools = game.s.h.map((hand, seat) => {
    if (seat === game.s.p) return pool;
    const common = pool.slice();
    for (const card of hand) common[card]++;
    return common;
  });
  const model = distribution(game.possible[game.s.p], pool),
    own = model.prob,
    priors = new Map<number, Distribution>();
  const fits = (c: number) => playable(game.s, c);
  const stock = material(game.s.t, publicPool);
  const percent = (n: number) =>
    n === 0 ? "0%" : n > 0.999999999 ? "100%" : (100 * n).toFixed(1) + "%";
  const signal = game.lastSignal;
  const tailCard = game.relayTail >= 0
    ? game.s.h[(game.s.p + 1) % game.players][game.relayTail]
    : null;
  const signalFits = (c: number) =>
    tailCard === null ? fits(c) : completesRelay(game.s, c, tailCard);
  const focused = game.possible[game.s.p].map((list, i) =>
    i === signal ? list.filter(signalFits) : list
  );
  const conditional = signal === null ? null : distribution(focused, pool);
  const risk = own.map((row) => {
    const prob = chance(row, (c) => stock.loss[c] > 0);
    const max = Math.max(...row.map((w, c) => w ? stock.loss[c] : 0));
    const mean = row.reduce((n, w, c) => n + w * stock.loss[c], 0);
    return {
      prob,
      max,
      mean,
      five: chance(row, (c) => rank(c) === 5 && stock.loss[c] > 0),
      text: prob < 1e-12
        ? "Copy-safe"
        : prob >= 1 - 1e-12
        ? "Always costs points"
        : percent(prob) + " risk",
    };
  });
  const knowledge = clueMasks(game.possible);
  const saveSeat = fiveSaveSeat(game.s, knowledge, stock.loss);
  // Countdown turns have their own guidance. An outstanding play request
  // already determines the human table's response.
  const checkTempo = game.rules.human && game.lastSignal === null && game.s.last < 0;
  const tempoMoves = { focus: new Set<Move>(), literal: new Set<Move>() };
  const rows = moves(game.s).map((a): RatingRow => {
    const [type, x, p] = a;
    let literal = NaN,
      focus = NaN,
      detail: string,
      comparison: string | undefined,
      usefulClue = false,
      playSignal = false;
    if (p === undefined) {
      const row = own[x];
      detail = type === "play"
        ? percent(chance(row, fits)) +
          " chance to score, given your clues and the visible cards."
        : game.s.last === 1 ? "Every discard ends the game at " + score(game.s) + "."
        : percent(risk[x].prob) + " chance of losing a needed last copy, including " +
          percent(risk[x].five) + " for a five. Up to " + risk[x].max +
          (risk[x].max === 1 ? " point" : " points") + " at risk (" +
          risk[x].mean.toFixed(2) + " on average).";
      if (conditional) {
        comparison = conditional.total
          ? "This estimate assumes the last play signal was accurate."
          : "The visible cards rule out the signalled play. This estimate uses literal clues.";
      }
    } else {
      if (!priors.has(p)) {
        priors.set(p, distribution(game.possible[p], commonPools[p]));
      }
      const prior = priors.get(p)!, property = type === "rank" ? rank : suit;
      const allowed = game.possible[p].map((list, i) =>
        list.filter((c) =>
          (property(c) === x) === (property(game.s.h[p][i]) === x)
        )
      );
      const after = distribution(allowed, commonPools[p]);
      const bits = Math.log2(prior.total / after.total);
      const certainty = (d: Distribution) =>
        d.prob.filter((row) => chance(row, fits) > 1 - 1e-10).length;
      const newPlays = Math.max(0, certainty(after) - certainty(prior));
      const distance = (p - game.s.p + game.players) % game.players,
        canAct = game.s.last < 0 || distance < game.s.last;
      usefulClue = canAct &&
        (newPlays > 0 ||
          after.prob.some((row, i) =>
            chance(row, (c) => stock.loss[c] > 0) >= 1 - 1e-10 &&
            chance(prior.prob[i], (c) => stock.loss[c] > 0) < 1 - 1e-10
          ));

      detail = bits.toFixed(2) +
        " bits from the clue’s matches and misses. " + newPlays +
        " newly identified scoring card" + (newPlays === 1 ? "" : "s") +
        " from the clue alone.";
      focus = literal;
      if (game.rules.coded) {
        const plan = livePlan();
        comparison = matchesCode(a, plan)
          ? sharedExplanation(plan)
          : "The clue encodes the wrong group.";
      }
      const cue = relayCue(a, game.s);
      if (cue) {
        playSignal = Boolean(validRelay(cue, game.s));
        comparison = playSignal
          ? "Both relay plays score in order."
          : "At least one relay play would miss.";
      }
      const mark = rememberedColour(a, game.s);
      const slot = mark?.slot ?? conventionSlot(a, game.s);
      if (slot >= 0 && canAct) {
        const ready = fits(game.s.h[p][slot]),
          odds = chance(after.prob[slot], fits);
        playSignal = ready;
        if (checkTempo && ready && !usefulClue) {
          const teachesPlay = chance(prior.prob[slot], fits) < 1 - 1e-10;
          // An already-established play signal can still change what the
          // recipient knows about a reachable card elsewhere in their hand.
          const teachesIdentity = prior.prob.some((before, i) => before.some((weight, c) =>
            rank(c) > game.s.t[suit(c)] && rank(c) <= stock.tops[suit(c)] &&
            Math.abs(after.prob[i][c] - weight) > 1e-10
          ));
          if (teachesPlay || teachesIdentity) tempoMoves.focus.add(a);
        }
        const extra = ready ? Math.max(0, -Math.log2(Math.min(1, odds))) : 0;

        comparison = ready
          ? "This play signal adds " + extra.toFixed(2) +
            " bits about whether the card can score."
          : "Following this signal would cost a fuse.";
        if (mark) comparison = ready
          ? "The newest touched card is " + name(mark.card) + ". Its rank stays the same if the stack advances."
          : "The newest touched card does not match the promised rank.";
      }
    }
    function copyExposure(probabilities: number[][]): [number, number] {
      if (p !== undefined) return [0, 0];
      let probability = 0, expected = 0;
      probabilities[x].forEach((weight, card) => {
        const loss = stock.loss[card];
        if (!loss || (type === "play" && fits(card))) return;
        probability += weight;
        expected += weight * loss;
      });
      return [probability, expected];
    }
    const certainPlay = type === "play" && chance(own[x], fits) >= 1 - 1e-10;
    if (checkTempo && (certainPlay || usefulClue)) {
      tempoMoves.literal.add(a);
      tempoMoves.focus.add(a);
    }
    const [literalCopyRisk, literalCopyLoss] = copyExposure(own);
    const [focusCopyRisk, focusCopyLoss] = conditional?.total
      ? copyExposure(conditional.prob)
      : [literalCopyRisk, literalCopyLoss];
    return {
      a,
      literal,
      focus,
      ...unrated,
      literalCopyRisk, literalCopyLoss, focusCopyRisk, focusCopyLoss,
      usefulClue,
      playSignal,
      playOdds: type === "play" ? chance(own[x], fits) : undefined,
      signalPlayOdds: type === "play" && conditional?.total
        ? chance(conditional.prob[x], fits)
        : undefined,
      certainPlay,
      expectedLoss: type === "discard" ? risk[x].mean : 0,
      literalRestriction: policyReason(a, false, own, stock.loss),
      focusRestriction: policyReason(a, true, own, stock.loss, saveSeat, risk),
      detail,
      comparison: comparison ||
        "This move carries no extra signal.",
    };
  });
  for (const key of ["literal", "focus"] as const) {
    if (game.s.last !== 1) applyDiscardRules(rows, key, risk);
    if (rows.some((r) => tempoMoves[key].has(r.a) && !r[`${key}Restriction`])) {
      for (const row of rows) {
        if (row.a[0] === "discard" && row[`${key}CopyRisk`] === 0 && !row[`${key}Restriction`]) {
          row[`${key}CheckTempo`] = true;
        }
      }
    }
  }
  if (run) {
    pairedRatings(
      rows,
      model,
      conditional,
      publicPool,
      own,
      conditional?.prob,
      pool,
      only,
      tempoMoves,
    );
  }
  game.cached = { rows, own, risk, stock };
  return game.cached;
}
