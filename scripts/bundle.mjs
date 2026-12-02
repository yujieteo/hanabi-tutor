// SPDX-License-Identifier: GPL-3.0-only
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const dir = path.resolve(process.argv[2]);
const revision = bytes => createHash("sha256").update(bytes).digest("hex").slice(0, 16);
async function bundle(entry, output, workerURL) {
  const plugins = workerURL ? [{
    name: "worker-url",
    setup(plugin) {
      plugin.onLoad({ filter: /[/\\]ui\.js$/ }, async ({ path: file }) => ({
        contents: (await readFile(file, "utf8")).replaceAll('"./worker.js"', JSON.stringify(workerURL)),
        loader: "js",
      }));
    },
  }] : [];
  const result = await build({
    entryPoints: [path.join(dir, entry)], bundle: true, format: "iife",
    target: "es2020", minify: true, write: false, plugins,
    define: { "import.meta.url": "hanabiScriptURL" },
    banner: { js: "/* SPDX-License-Identifier: GPL-3.0-only */\nvar hanabiScriptURL = typeof document === 'undefined' ? self.location.href : document.currentScript.src;" },
  });
  const bytes = result.outputFiles[0].contents;
  await writeFile(path.join(dir, output), bytes);
  return "./" + output + "?v=" + revision(bytes);
}

const worker = await bundle("worker.js", "moves.js");
const game = await bundle("ui.js", "game.js", worker);
const start = await readFile(path.join(dir, "start.js"));
const html = await readFile(path.join(dir, "index.html"), "utf8");
const loader = "./start.js?v=" + revision(start);
const stylesheet = "./tutor.css?v=" + revision(await readFile(path.join(dir, "tutor.css")));
await writeFile(path.join(dir, "index.html"), html
  .replace("./tutor.css", stylesheet)
  .replace("./start.js", loader)
  .replace("GAME_ENTRY", game));

// A cached page shell may still request the original module entry.
await writeFile(path.join(dir, "ui.js"), `// SPDX-License-Identifier: GPL-3.0-only
const script = document.createElement("script");
script.src = new URL(${JSON.stringify(loader)}, import.meta.url).href;
script.dataset.game = ${JSON.stringify(game)};
document.head.append(script);
`);
