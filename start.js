"use strict";
// SPDX-License-Identifier: GPL-3.0-only
// Keep this loader independent of the game so failed downloads can recover.
(() => {
    const script = document.currentScript;
    const entry = new URL(script.dataset.game, script.src);
    const app = document.getElementById("app");
    const message = app.querySelector('[role="status"]');
    let retry = app.querySelector("#retry-deal");
    if (!retry) {
        retry = document.createElement("a");
        retry.textContent = "Reload game";
        app.append(retry);
    }
    const retryLink = retry;
    const retryURL = new URL(location.href);
    retryURL.searchParams.set("retry", String(Date.now()));
    retry.href = retryURL.href;
    retry.hidden = true;
    const fresh = new URL(location.href).searchParams.get("retry");
    if (fresh)
        entry.searchParams.set("retry", fresh);
    function recovery() {
        if (!message?.isConnected)
            return;
        message.textContent = "The table is taking longer to load.";
        retryLink.hidden = false;
    }
    function load(retried) {
        const gameScript = document.createElement("script");
        gameScript.src = entry.href;
        gameScript.onerror = () => {
            if (!retried) {
                entry.searchParams.set("retry", String(Date.now()));
                load(true);
            }
            else {
                recovery();
                if (message?.isConnected)
                    message.textContent = "The game could not download.";
            }
        };
        document.head.append(gameScript);
    }
    setTimeout(recovery, 8000);
    load(false);
})();
