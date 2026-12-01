// SPDX-License-Identifier: GPL-3.0-only
import type { GameState, Snapshot } from "./types.js";
import {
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
  suit,
  suits,
  who,
} from "./core.js";
type CardContext = Pick<
  Snapshot,
  "discards" | "possible" | "lastSignal" | "relayTail"
>;
export function discardGuide() {
  const { risk, stock } = evaluate();
  const copyTable =
    "<details><summary>Remaining copies by colour and rank</summary><table><thead><tr><th>Colour</th>" +
    [1, 2, 3, 4, 5].map((r) => "<th>Rank " + r + "</th>").join("") +
    "</tr></thead><tbody>" +
    game.s.t.map((top, i) =>
      "<tr><th>" + suits[i] + "</th>" + [1, 2, 3, 4, 5].map((r) => {
        const c = 5 * i + r - 1,
          n = counts[r] - game.discards[c] - Number(r <= top);
        return "<td>" + n + (stock.loss[c] ? " ★" : "") + "</td>";
      }).join("") + "</tr>"
    ).join("") +
    "</tbody></table><small>Counts include hands and draw pile. ★ marks a last copy that still holds up a reachable rank.</small></details>";
  return '<details class="copyguide"><summary>Which slots are safe to discard?</summary><p>Protect known critical cards. Prefer a certain play or a useful clue (with at least two tokens) over risking a last copy. If discarding, compare both loss probability and expected points lost.</p><p>' +
    (game.s.k === 8
      ? "Clue tokens are full, so discarding is unavailable this turn. "
      : "") +
    "Using the table’s recorded information. Copy ceiling: " + stock.ceiling +
    '/25. A copy-safe discard leaves every currently reachable rank available. Turn order and the draw can still matter.</p><div class="slots">' +
    risk.map((v, i) =>
      "<div><small>Slot " + (i + 1) + "</small><b>" + v.text + "</b><small>" +
      (v.max ? "Up to " + v.max + " points lost" : "0 ranks lost") +
      "</small></div>"
    ).join("") +
    "</div><details><summary>Why these slots?</summary><p>Already played ranks, spare copies and cards above a missing rank are copy-safe. Losing the last reachable copy cuts off that rank and every reachable rank above it.</p><table><tr><th>Slot</th><th>Possible identities that would lower the ceiling</th></tr>" +
    risk.map((_, i) =>
      "<tr><td>" + (i + 1) + "</td><td>" + (evaluate().own[i].flatMap((w, c) =>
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
export function cardRow(
  b: GameState,
  p: number,
  ctx: CardContext,
  view: number,
  replay: boolean,
) {
  const hidden = p === view && !replay;
  const rem = ctx.discards.map((n, id) =>
      counts[rank(id)] - n - Number(rank(id) <= b.t[suit(id)])
    ),
    stock = material(b.t, rem);
  const exactSets: string[] = [];
  const row = '<div class="handrow" role="group" aria-label="Cards held by ' +
    who(p) + '">' + b.h[p].map((c, i) => {
      const allowed = ctx.possible[p][i],
        cols = [...new Set(allowed.map(suit))],
        nums = [...new Set(allowed.map(rank))].sort();
      const correlated = allowed.length < cols.length * nums.length;
      if (correlated) {
        exactSets.push(
          "<li><b>Slot " + (i + 1) + "</b> · " + allowed.map(name).join(", ") +
            "</li>",
        );
      }
      const col = hidden ? (cols.length === 1 ? cols[0] : null) : suit(c),
        num = hidden ? (nums.length === 1 ? nums[0] : "?") : rank(c);
      const tag = hidden && !game.pending ? "button" : "div";
      const colour = cols.length === 5
        ? "Any colour"
        : cols.length === 1
        ? suits[cols[0]]
        : cols.map((v) => suits[v][0]).join("/");
      const ranks = nums.length === 5 ? "1–5" : nums.join("/");
      const signalled = game.useSignal && p === b.p && ctx.lastSignal === i;
      const discardRisk = hidden ? evaluate().risk[i] : null;
      const critical = discardRisk
        ? discardRisk.prob >= 1 - 1e-10
        : stock.loss[c] > 0;
      const deduction = game.rules.coded
        ? (allowed.every((id) => playable(b, id))
          ? " · Ready"
          : allowed.every((id) => rank(id) <= b.t[suit(id)])
          ? " · Spent"
          : allowed.length < 25
          ? " · " + allowed.length + " possible"
          : "")
        : "";
      const info = colour + " · " + ranks + deduction +
          (signalled ? " · Play now" : game.useSignal && ctx.relayTail === i &&
              p === (b.p + 1) % game.players
            ? " · Play second"
            : game.useSignal && game.rules.fives && nums.length === 1 &&
                nums[0] === 5
            ? " · Keep"
            : ""),
        preview = !replay && game.clueChoice && game.clueChoice[2] === p &&
          (game.clueChoice[0] === "rank" ? rank(c) : suit(c)) ===
            game.clueChoice[1];
      const id = "hand-" + p + "-slot-" + i;
      const age = i === b.h[p].length - 1 ? "newest" : i === 0 ? "oldest" : "";
      const actual = hidden
        ? (col === null && num === "?"
          ? "Face hidden"
          : (col === null ? "Unknown colour" : suits[col]) + ", rank " +
            (num === "?" ? "unknown" : num))
        : name(c);
      const riskText = discardRisk
        ? (discardRisk.prob === 0
          ? "Copy-safe"
          : (discardRisk.prob * 100).toFixed(1) + "% last-copy risk")
        : "";
      const knowledgeText = (cols.length === 5
        ? "any colour"
        : cols.map((v) =>
          suits[v]
        ).join(" or ")) +
        ", " + (nums.length === 5 ? "any rank" : "rank " + nums.join(" or "));
      const status = info.slice((colour + " · " + ranks).length).split(" · ")
        .filter(Boolean);
      const description = [
        "Slot " + (i + 1) + (age ? ", " + age : ""),
        actual,
        "Clues allow " + knowledgeText,
        correlated ? "See exact possibilities below this hand" : "",
        ...status,
        critical ? "Last copy" : "",
        riskText,
        preview ? "Touched by the selected clue" : "",
      ].filter(Boolean).join(". ");
      const control = tag === "button"
        ? 'type="button" data-click="select-card" data-slot="' + i +
          '" aria-pressed="' + (game.sel === i) + '"'
        : 'role="group"';
      return "<" + tag + ' id="' + id + '" class="slot ' +
        (hidden && game.sel === i ? "pick " : "") + (preview ? "marked" : "") +
        '" ' + control + ' aria-label="' + description +
        '"><span class="face" data-tone="' + shade(col, num) + '"><small>#' +
        (i + 1) + (age === "newest" ? " · Newest" : "") +
        (critical ? " · ! Last copy" : "") + "</small><b>" + num +
        "</b><span>" + (col === null ? "Unknown" : pip(col) + suits[col]) +
        '</span></span><span class="knowledge" title="Possible identities: ' +
        allowed.map(name).join(", ") + ". Possible colours: " +
        cols.map((v) => suits[v]).join(", ") + ". Possible ranks: " +
        nums.join(", ") + '.">' + info +
        "</span>" +
        (hidden ? '<small class="slotrisk">' + riskText + "</small>" : "") +
        "</" + tag + ">";
    }).join("") + "</div>";
  return row +
    (exactSets.length
      ? "<details><summary>Exact card possibilities for " + who(p) +
        "</summary><ul>" + exactSets.join("") + "</ul></details>"
      : "");
}
export function dealGuide(b: GameState, ctx: CardContext) {
  const n = b.h.length,
    size = n < 4 ? 5 : 4,
    order = b.h.map((_, i) => who(i)).join(" → "),
    next = b.t.map((v, i) => v === 5 ? null : suits[i] + " " + (v + 1)).filter(
      Boolean,
    );
  let text = "<p><strong>Playing order and draw pile</strong><br>" + n +
    " seats · " + size + " cards dealt to each · " + (50 - n * size) +
    " cards in the starting deck. Play passes in this order: " + order +
    ". Each player gets one more turn after the last card is drawn.</p><p>Next scoring cards: " +
    (next.join(", ") || "all five stacks complete") + ".</p>";
  const known = ctx.possible[b.p].flatMap((list, i) =>
    list.every((c) => playable(b, c)) ? [i + 1] : []
  );
  const playableHands = b.h.flatMap((h, p) =>
    p === b.p ? [] : [
      who(p) + " · " +
      (h.flatMap((c, i) =>
        playable(b, c) ? [name(c) + " (#" + (i + 1) + ")"] : []
      ).join(", ") || "no playable card"),
    ]
  );
  text += "<p><b>Teammates’ cards that could score now</b><br>" +
    playableHands.join("<br>") + "</p><p><b>" + who(b.p) +
    " · current hand</b><br>" +
    (known.length
      ? "Clues establish a scoring play in slot " + known.join(", ") + "."
      : "No slot is proven playable by its clue marks alone.") +
    "</p>";
  if (game.rules.coded) {
    const plan = sharedPlan(b, clueMasks(ctx.possible)),
      d = (plan.recipient - b.p + n) % n;
    text +=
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
        ".</p><details><summary>See the groups for this deal</summary>" +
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
  return '<details class="panel" ' +
    (!game.log.length && !game.rules.human ? "open" : "") +
    "><summary>This deal · " + n + " players</summary>" + text + "</details>";
}
