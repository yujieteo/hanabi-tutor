# Hanabi Tutor

[Play](https://teoyujie.org/hanabi/) · [Play on GitHub Pages](https://yujieteo.github.io/hanabi-tutor/) · [Learn the table rule](https://teoyujie.org/essays/hanabi-tutor/)

Practise five-colour Hanabi with two to five players. Preview a move, play it, then review what you knew at the time. Bots run in your browser. Friends can share one device.

[Tactics mode](https://yujieteo.github.io/hanabi-tutor/?mode=tactics) teaches five skills through short hands. Try a guided decision, then apply the idea to a different hand. After the five skills, practise timing the final draw, then decide when to risk the last fuse. Your browser saves your place.

## Self-host

**With Docker**, run this from the repository root and open [localhost:8080](http://localhost:8080/).

```sh
docker compose up --build -d
```

Stop with `docker compose down`. The server binds to loopback. To share it, use a reverse proxy or change the port binding in `compose.yaml`.

**With a static server**, [download the ZIP](https://github.com/yujieteo/hanabi-tutor/releases/latest/download/hanabi-tutor-static.zip) and extract its contents into your web root. For local play, run this in the extracted directory and open [localhost:8080](http://localhost:8080/).

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

## Build from source

Install Node.js, npm and [rustup](https://rustup.rs/). The Rust toolchain and WebAssembly target are pinned in `engine/rust-toolchain.toml`.

```sh
npm ci
npm run build
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Serve the whole `dist/` directory over HTTP or HTTPS. Relative URLs also support subpaths such as `/hanabi/`. Serve JavaScript as `text/javascript` and WebAssembly as `application/wasm`.

If your content security policy blocks WebAssembly compilation, use `HANABI_ENGINE_MODE=portable npm run build`. This serves a JavaScript translation of the same Rust engine. Both builds need same-origin scripts, styles, fetches and module workers.

## Development

The TypeScript interface, coaching policies and rating worker live in `src/`. Game rules live in `engine/src/`. The page shell and stylesheet live in `public/`.

Run `npm run check` for type checking. Run `npm test` for Rust unit tests and seeded games across both policies and all table sizes.

## Credits

Hanabi was designed by Antoine Bauza. [Hanabi Live](https://github.com/Hanabi-Live/hanabi-live) informed the interface. The algorithmic clue code draws on [Cox et al.](https://doi.org/10.4169/math.mag.88.5.323). [GPLv3 license](LICENSE).
