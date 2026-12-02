// SPDX-License-Identifier: GPL-3.0-only
import type { GameState, Move, RatingRow, Snapshot } from "./types.js";
import {
  botSeat,
  clueMasks,
  counts,
  evaluate,
  game,
  icons,
  inks,
  material,
  name,
  playable,
  rank,
  rankedIds,
  sharedPlan,
  sharedUnseenCopies,
  suit,
  suits,
  who,
} from "./core.js";
type CardContext = Pick<
  Snapshot,
  "discards" | "possible" | "literalPossible" | "lastSignal" | "relayTail"
>;
function turnNames(first: number, count: number, players: number): string {
  return Array.from({ length: count }, (_, i) => who((first + i) % players)).join(", then ");
}

export function finalTurnOrder(b: GameState): string {
  if (b.last < 0) return b.d.length === 1 ? "One card left to draw. Whoever draws it takes the last turn." : "";
  if (b.last === 0) return "";
  if (b.last === 1) return "Last turn · " + who(b.p);
  return "Final " + b.last + " turns · " + turnNames(b.p, b.last, b.h.length);
}

export function lastDrawPreview(b: GameState, move: Move): string {
  if (b.last >= 0 || b.d.length !== 1) return "";
  if (move[0] === "rank" || move[0] === "color") {
    return "A clue leaves the last card in the deck. The final round starts when someone draws it.";
  }
  return "If the game continues after this draw, the final turn order is " +
    turnNames(b.p + 1, b.h.length, b.h.length) + ".";
}

export function clueKnowledgePreview(b: GameState, move: Move, literalPossible: Snapshot["literalPossible"]): string {
  const [type, value, seat] = move;
  if ((type !== "rank" && type !== "color") || seat === undefined || seat === b.p || b.k <= 0) return "";
  const hand = b.h[seat], known = literalPossible[seat];
  const property = type === "rank" ? rank : suit;
  if (!hand || known?.length !== hand.length || !hand.some(card => property(card) === value)) return "";
  const learns: string[] = [], rulesOut: string[] = [];
  hand.forEach((card, index) => {
    // Only the public match matters. The other attribute on the face stays private.
    const matches = property(card) === value;
    if (known[index].some(face => (property(face) === value) !== matches)) {
      (matches ? learns : rulesOut).push(String(index + 1));
    }
  });
  const attribute = type === "rank" ? "rank " + value : suits[value];
  const list = new Intl.ListFormat("en", { type: "conjunction" });
  const slots = (items: string[]) => (items.length === 1 ? "slot " : "slots ") + list.format(items);
  const changes = [
    learns.length ? "Learns " + attribute + " in " + slots(learns) + "." : "",
    rulesOut.length ? "Rules out " + attribute + " in " + slots(rulesOut) + "." : "",
  ].filter(Boolean);
  const explanation = changes.length ? changes.join(" ") :
    "These clue marks are already known. Your table agreement may still give the clue meaning.";
  return '<section class="clue-knowledge" aria-label="What the recipient learns"><p><b>Recipient’s clue marks</b> · ' + explanation + '</p></section>';
}

export function discardGuide() {
  const { risk, stock, own } = evaluate();
  const copyTable =
    "<details><summary>Remaining copies</summary><table><thead><tr><th>Colour</th>" +
    [1, 2, 3, 4, 5].map((r) => "<th>Rank " + r + "</th>").join("") +
    "</tr></thead><tbody>" +
    game.s.t.map((top, i) =>
      "<tr><th>" + suits[i] + "</th>" + [1, 2, 3, 4, 5].map((r) => {
        const c = 5 * i + r - 1,
          n = counts[r] - game.discards[c] - Number(r <= top);
        return "<td>" + n + (stock.loss[c] ? " ★" : "") + "</td>";
      }).join("") + "</tr>"
    ).join("") +
    "</tbody></table><small>Hands and deck combined. ★ = last copy of a reachable rank.</small></details>";
  return '<details class="copyguide"><summary>Discard risks</summary><p>' +
    (game.s.k === 8
      ? "Clues are full. You cannot discard this turn. "
      : "") +
    "Reachable with the remaining copies: " + stock.ceiling +
    '/25.</p><div class="slots">' +
    risk.map((v, i) =>
      "<div><small>Slot " + (i + 1) + "</small><b>" + v.text + "</b><small>" +
      (v.max ? "Up to " + v.max + " points lost" : "0 ranks lost") +
      "</small></div>"
    ).join("") +
    "</div><details><summary>Which cards are at risk?</summary><p>Losing a last copy also blocks higher ranks in its colour.</p><table><tr><th>Slot</th><th>Cards that would cost points</th></tr>" +
    risk.map((_, i) =>
      "<tr><td>" + (i + 1) + "</td><td>" + (own[i].flatMap((w, c) =>
        w && stock.loss[c] ? [name(c) + " (−" + stock.loss[c] + ")"] : []
      ).join(", ") || "None") + "</td></tr>"
    ).join("") + "</table></details>" + copyTable + "</details>";
}
export function pip(i: number) {
  return '<span class="pip" aria-hidden="true">' + icons[i] + "</span> ";
}
const scales = [
  ["#ffdadc", "#ff9ca6", "#e95468", "#a9233f", "#69132c"],
  ["#fff2b1", "#ffda61", "#e9b721", "#a17404", "#655008"],
  ["#d6f6d6", "#95dfa4", "#50b374", "#267744", "#13472c"],
  ["#dceeff", "#a6d4ff", "#559aef", "#3067b3", "#1c3c72"],
  ["#ffffff", "#e2e3e5", "#b5b7bc", "#80838b", "#50535d"],
];
export function scaleLegend() {
  return '<div class="ramp" aria-label="Rank shades from light to dark">' +
    scales[3].map((_, i) =>
      '<span data-tone="' + shade(3, i + 1) + '">' + (i + 1) + "</span>"
    ).join("") + "</div>";
}
export function shade(col: number | null, num: number | "?") {
  const known = typeof num === "number" && Number.isInteger(num) && num >= 1 &&
    num <= 5;
  const fill = known
    ? scales[col ?? 4][num - 1]
    : col === null
    ? "#ecece9"
    : inks[col];
  const rgb = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16) / 255)
    .map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  const light = .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  return fill.slice(1) + "-" + (light > .179 ? "dark" : "light");
}
function remainingCopies(b: GameState, ctx: Pick<CardContext, "discards">) {
  return ctx.discards.map((gone, id) => counts[rank(id)] - gone - Number(rank(id) <= b.t[suit(id)]));
}

export function teammateDiscardKnowledge(b: GameState, ctx: Pick<CardContext, "discards" | "possible">,
  seat: number, slot: number): string {
  const offset = (seat - b.p + b.h.length) % b.h.length;
  if (!offset || (b.last >= 0 && offset >= b.last - 1)) return "";
  const remaining = remainingCopies(b, ctx);
  const common = sharedUnseenCopies(remaining, b.h, b.p, seat);
  const faces = ctx.possible[seat][slot].filter(id => common[id] > 0);
  if (!faces.length) return "";
  const stock = material(b.t, remaining);
  if (faces.every(id => stock.loss[id] > 0)) return who(seat) + " knows this slot holds a needed last copy.";
  if (faces.some(id => stock.loss[id] > 0)) return "";
  if (faces.length === 1 && rank(faces[0]) > b.t[suit(faces[0])] && rank(faces[0]) <= stock.tops[suit(faces[0])]) {
    return who(seat) + " can tell another " + name(faces[0]) + " would survive a discard.";
  }
  return who(seat) + " knows discarding this card keeps every reachable rank in play.";
}

export function cardRow(
  b: GameState,
  p: number,
  ctx: CardContext,
  view: number,
  replay: boolean,
  selectedCard: { seat: number; slot: number } | null = null,
) {
  const hidden = p === view && !replay;
  const interactive = !replay && !game.ended && !game.curtain && !game.pending &&
    !game.autoPicking && view === b.p && !botSeat(view);
  const clue = game.pending?.a;
  const owner = who(p);
  const holder = (p === view && !replay) || owner === "You" ? "Your" : owner + "’s";
  const instruction = interactive
    ? (hidden ? ' aria-description="Select a card to play or discard."' : ' aria-description="Select a card for clue options."')
    : "";
  const rem = remainingCopies(b, ctx), stock = material(b.t, rem);
  const common = hidden ? null : sharedUnseenCopies(rem, b.h, view, p);
  const exactSets: string[] = [];
  const unmarkedHand = ctx.possible[p].every((ids) => ids.length === 25);
  const own = hidden ? evaluate() : null;
  const row = '<div class="handrow" role="group" aria-label="' + holder + ' hand' +
    '"' + instruction + '>' + b.h[p].map((c, i) => {
      const marked = ctx.possible[p][i];
      const feasible = common ? marked.filter(id => common[id] > 0) : marked;
      const deducedFace = marked.length > 1 && feasible.length === 1;
      const allowed = deducedFace ? feasible : marked,
        cols = [...new Set(allowed.map(suit))],
        nums = [...new Set(allowed.map(rank))].sort();
      const literal = ctx.literalPossible[p][i];
      const inferredRank = nums.length === 1 && marked.every(id => rank(id) === nums[0]) &&
        literal.some(id => rank(id) !== nums[0]);
      const correlated = allowed.length < cols.length * nums.length;
      if (correlated) {
        exactSets.push(
          "<li><b>Slot " + (i + 1) + "</b> · " + allowed.map(name).join(", ") +
            "</li>",
        );
      }
      const col = hidden ? (cols.length === 1 ? cols[0] : null) : suit(c),
        num = hidden ? (nums.length === 1 ? nums[0] : "?") : rank(c);
      const tag = interactive ? "button" : "div";
      const selected = !replay && selectedCard?.seat === p && selectedCard.slot === i;
      const colour = cols.length === 1
        ? suits[cols[0]]
        : cols.map((v) => suits[v][0]).join("/");
      const ranks = nums.join("/");
      const signalled = game.useSignal && p === b.p && ctx.lastSignal === i &&
        (own ? own.own[i].some((weight, card) => weight > 0 && playable(b, card)) :
          allowed.some(id => playable(b, id)));
      const discardRisk = own?.risk[i];
      const critical = hidden
        ? (discardRisk?.prob ?? 0) >= 1 - 1e-10
        : stock.loss[c] > 0;
      const ready = own
        ? own.own[i].every((weight, card) => weight === 0 || playable(b, card))
        : feasible.length > 0 && feasible.every((id) => playable(b, id));
      const spent = allowed.every((id) => rank(id) <= b.t[suit(id)]);
      const unusable = allowed.every(id => rank(id) <= b.t[suit(id)] || rank(id) > stock.tops[suit(id)]);
      const playSecond = game.useSignal && ctx.relayTail === i &&
        p === (b.p + 1) % game.players;
      const keep = b.last !== 1 && game.useSignal && game.rules.fives && nums.length === 1 && nums[0] === 5;
      const status = [
        signalled ? "Play now" : playSecond ? "Play second" : "",
        !signalled && !playSecond && ready ? (hidden || allowed.length === 1 ? "Ready" : "Knows it plays") : spent ? "Already built" : unusable ? "Blocked" : keep ? "Keep" : "",
      ].filter(Boolean);
      // A face describes the actual card; the strip describes its holder's clues.
      // On one's own cards, the face already shows every fully known attribute.
      const marks = [
        cols.length < 5 && (!hidden || cols.length > 1) ? colour : "",
        nums.length < 5 && (!hidden || nums.length > 1) ? ranks : "",
      ].filter(Boolean);
      let clueText = marks.join(" · ");
      if (correlated) clueText += (clueText ? " · " : "") + allowed.length + " possible";
      if (!clueText && !hidden && !unmarkedHand) clueText = "Unmarked";
      if (deducedFace) clueText = "Knows " + name(feasible[0]);
      else if (!hidden && marks.length) clueText = "Knows " + clueText;
      const info = [clueText, inferredRank ? "Rank from agreement" : "", ...status].filter(Boolean).join(" · "),
        preview = !hidden && !replay && clue && clue[2] === p &&
          (clue[0] === "rank" ? rank(c) : suit(c)) ===
            clue[1];
      const id = "hand-" + p + "-slot-" + i;
      const age = i === b.h[p].length - 1 ? "newest" : i === 0 ? "oldest" : "";
      const actual = hidden
        ? (col === null && num === "?"
          ? "Face hidden"
          : (col === null ? "Unknown colour" : suits[col]) + ", rank " +
            (num === "?" ? "unknown" : num))
        : name(c);
      const knowledgeText = (cols.length === 5
        ? "any colour"
        : cols.map((v) =>
          suits[v]
        ).join(" or ")) +
        ", " + (nums.length === 5 ? "any rank" : "rank " + nums.join(" or "));
      const description = [
        holder + " slot " + (i + 1) + (age ? ", " + age : ""),
        actual,
        (deducedFace ? "Clues and visible copies allow " : literal.length === marked.length ? "Clues allow " : "With the table agreement, ") + knowledgeText,
        correlated ? "See exact possibilities below this hand" : "",
        ...status,
        critical ? "Last copy" : "",
        preview ? "Touched by the selected clue" : "",
      ].filter(Boolean).join(". ");
      const control = tag === "button"
        ? 'type="button" data-click="select-card" data-seat="' + p + '" data-slot="' + i +
          '" aria-pressed="' + selected + '"'
        : 'role="group"';
      const flags = [age === "newest" ? "New" : "", critical ? "Last copy" : ""]
        .filter(Boolean).map((label) => '<span class="card-flag">' + label + "</span>").join("");
      const faceColour = col === null ? "" : "<span>" + pip(col) + suits[col] + "</span>";
      return "<" + tag + ' id="' + id + '" class="slot ' +
        (selected ? "pick " : "") + (preview ? "marked" : "") +
        '" ' + control + ' aria-label="' + description +
        '"><span class="face" data-tone="' + shade(col, num) + '"><small>#' +
        (i + 1) + "</small><b>" + num + "</b>" + faceColour + "</span>" +
        flags +
        (info ? '<span class="knowledge">' + info + "</span>" : "") +
        "</" + tag + ">";
    }).join("") + "</div>";
  const handNote = !hidden && unmarkedHand ? "No clues yet" : "";
  return row + (handNote ? '<p class="caption">' + handNote + "</p>" : "") +
    (exactSets.length
      ? "<details><summary>Exact possibilities</summary><ul>" + exactSets.join("") + "</ul></details>"
      : "");
}
export function dealGuide(b: GameState, ctx: CardContext, rows: RatingRow[]) {
  const n = b.h.length,
    size = n < 4 ? 5 : 4,
    order = b.h.map((_, i) => who(i)).join(" → "),
    next = b.t.map((v, i) => v === 5 ? null : suits[i] + " " + (v + 1)).filter(
      Boolean,
    );
  let text = "<p><strong>Turn order</strong><br>" + n +
    " players · " + size + " cards each · " + (50 - n * size) +
    " in the starting deck.<br>" + order +
    ". Each player gets one final turn after the last draw.</p><p>" +
    (next.length ? "Stacks need " + next.join(", ") : "All stacks complete") + ".</p>";
  const known = rows.filter((r) => r.a[0] === "play" && r.certainPlay)
    .map((r) => r.a[1] + 1);
  const playableHands = b.h.flatMap((h, p) =>
    p === b.p ? [] : [
      who(p) + " · " +
      (h.flatMap((c, i) =>
        playable(b, c) ? [name(c) + " (#" + (i + 1) + ")"] : []
      ).join(", ") || "no playable card"),
    ]
  );
  text += "<p><b>Playable cards in sight</b><br>" +
    playableHands.join("<br>") + "</p><p><b>" + who(b.p) +
    " · known plays</b><br>" +
    (known.length
      ? "Ready slots: " + known.join(", ") + "."
      : "None certain from the clues and visible cards.") +
    "</p>";
  if (game.rules.coded) {
    const plan = sharedPlan(b, clueMasks(ctx.possible)),
      d = (plan.recipient - b.p + n) % n;
    const explanation =
      "<p>The code targets the most uncertain slot that might be playable, breaking ties toward the oldest. It first groups cards by whether they can play now, have already scored, or are above the next rank. There are " +
      plan.base + " signals (" + Math.log2(plan.base).toFixed(2) +
      " bits per choice). Rank clues count clockwise from 0; colour clues start at " +
      (n - 1) +
      ". Add the groups for the visible hands and take the remainder after dividing by " +
      plan.base + ".</p>";
    if (b.k) {
      text += "<p><b>This turn:</b> signal " + plan.code + " means a " +
        (plan.type === "rank" ? "rank" : "colour") + " clue " + d + " seat" +
        (d === 1 ? "" : "s") + " clockwise to " + who(plan.recipient) +
        ".</p><details><summary>How the code works</summary>" + explanation +
        plan.entries.map((e) =>
          "<p>" + who(e.p) + " · slot " + (e.slot + 1) + "<br>" +
          e.groups.map((m, i) =>
            "Group " + i + (i === e.digit ? " ✓" : "") + " · " +
            rankedIds.filter((c) => m & (1 << c)).map(name).join(", ")
          ).join("<br>") + "</p>"
        ).join("") + "</details>";
    } else {
      text += "<p>No clue tokens remain. Play or discard this turn.</p>";
    }
  }
  return '<details class="panel">' +
    "<summary>This deal · " + n + " players</summary>" + text + "</details>";
}
