FROM rust:1.99.1-bookworm AS rust-build
WORKDIR /build/engine
COPY engine/Cargo.toml engine/Cargo.lock engine/rust-toolchain.toml ./
COPY engine/src ./src
RUN rustup target add wasm32-unknown-unknown \
 && cargo build --locked --release --target wasm32-unknown-unknown

FROM node:24-bookworm-slim AS site-build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json LICENSE ./
COPY src ./src
COPY public ./public
COPY scripts/build.sh scripts/bundle.mjs ./scripts/
COPY --from=rust-build /build/engine/target/wasm32-unknown-unknown/release/hanabi_engine.wasm /tmp/engine.wasm
ARG HANABI_ENGINE_MODE=native
RUN HANABI_ENGINE_MODE="$HANABI_ENGINE_MODE" npm run build -- /tmp/engine.wasm

FROM nginx:stable-alpine
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=site-build /build/dist /srv/hanabi
USER nginx
EXPOSE 8080
ENTRYPOINT ["nginx", "-g", "daemon off;"]
