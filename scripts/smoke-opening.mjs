// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const [url] = process.argv.slice(2);
assert(url, "Usage: node scripts/smoke-opening.mjs <url>");

const timeout = 30_000;
const browser = await chromium.launch({
  ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" }),
  timeout,
});

try {
  const page = await browser.newPage();
  page.on("pageerror", error => console.error("Browser error:", error));
  page.on("console", message => {
    if (message.type() === "error") console.error("Browser console:", message.text());
  });
  page.on("requestfailed", request => {
    console.error("Request failed:", request.url(), request.failure()?.errorText);
  });

  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout });
    assert(response?.ok(), `Opening page returned HTTP ${response?.status()}`);

    // Wait for asynchronous engine initialization and the rendered board in real time.
    await page.waitForFunction(() => {
      const card = document.querySelector("#app #hand-0-slot-0");
      const turn = document.querySelector("#app #turn-owner");
      return Boolean(card?.getClientRects().length && turn?.getClientRects().length &&
        turn.textContent?.startsWith("Your turn"));
    }, undefined, { timeout });
    console.log("The opening hand is visible and it is the player's turn.");
  } catch (error) {
    const status = await page.locator("#app").innerText({ timeout: 2_000 }).catch(() => "(unavailable)");
    console.error("Game text at failure:", status.slice(0, 1_000));
    throw error;
  }
} finally {
  await browser.close();
}
