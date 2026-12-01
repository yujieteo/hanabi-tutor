# Hanabi Tutor

[Play Hanabi Tutor](https://teoyujie.org/hanabi/) · [Read the lesson](https://teoyujie.org/essays/hanabi-tutor/)

Practise five-colour Hanabi at a table of two to five players. Play with local bots or pass one device between friends. The human table uses a short agreement: give the next player a colour clue and they play the newest matching card. Other clues give information. New cards enter on the right.

Preview a move to see its meaning and the risks. Confirm it to take the turn. At the end of a deal, compare the move you could justify at the time with the moves that scored well on those particular cards. The computer estimates final team scores under the selected agreement.

## Download and play locally

[Download the ready-to-serve static site](https://github.com/yujieteo/hanabi-tutor/releases/latest/download/hanabi-tutor-static.zip), extract it, and open a terminal in the folder containing `index.html`. With Python 3 installed:

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [localhost:8080](http://localhost:8080/). You can also upload those files directly to a static web host. The prebuilt site does not require Rust or Node.js.

## Self-host with Docker

From the repository root:

```sh
docker compose up --build -d
```

Open [localhost:8080](http://localhost:8080/). To stop the server, run `docker compose down`. The default port is bound to loopback. To serve others, point your web-facing reverse proxy at port 8080, or change the port binding in `compose.yaml`.

The image compiles the app and serves its static files with nginx. It runs as an unprivileged user. Games, ratings and bots run in the browser. The tutor requires no accounts, database, API keys or remote game server.

## Build and serve static files

Install Node.js with npm and Rust with [rustup](https://rustup.rs/). The Rust project specifies its toolchain and WebAssembly target in `engine/rust-toolchain.toml`.

```sh
npm ci
npm run build
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open [localhost:8080](http://localhost:8080/). For an existing web server, copy the **contents** of `dist/` into any directory served over HTTP or HTTPS. Keep the generated files together, including the worker, engine and fallback. Relative URLs allow hosting at a path such as `/hanabi/`. Opening `index.html` directly from disk prevents browsers from loading its modules.

Serve JavaScript modules as `text/javascript` or `application/javascript`, and the Wasm binary as `application/wasm`. A same-origin Content Security Policy should allow scripts, module workers, styles and fetches from the host. Adding `'wasm-unsafe-eval'` to `script-src` permits native WebAssembly. If a host disallows WebAssembly compilation, the tutor can load the JavaScript translation of the same Rust engine. The Docker server supplies a policy for native WebAssembly.

For a host with a fixed policy that forbids WebAssembly compilation, build explicitly for that environment:

```sh
HANABI_ENGINE_MODE=portable npm run build
```

The portable build loads the ahead-of-time JavaScript translation directly in both the page and the rating worker. It does not attempt to compile WebAssembly, so it does not trigger a CSP violation. The ordinary build uses native WebAssembly by default.

## Development

- `src/` contains the TypeScript UI, game policy and rating worker.
- `engine/src/` contains the Rust engine. The build compiles it to `dist/engine.wasm` and translates that same binary into the compatibility module with Binaryen.
- `public/` contains the accessible HTML entry point and stylesheet. Styles, browser modules and event handlers are external.
- `npm run check` type-checks the browser code. `npm test` runs Rust unit tests and rebuilds the site before running seeded practice regressions for both policies and all four table sizes. Use `npm run test:rust` or `npm run test:practice` to run either suite separately. Rebuild after source changes, then reload the local page.

## License and credits

GNU General Public License, version 3 only. See [LICENSE](LICENSE). Hanabi was designed by Antoine Bauza. [Hanabi Live](https://github.com/Hanabi-Live/hanabi-live) was an interface reference. The algorithmic table's clue code was inspired by [Cox and colleagues](https://doi.org/10.4169/math.mag.88.5.323).
