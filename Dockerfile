# Gerber Expose — static web build for Coolify / any container host.
# Desktop USB/serial stays Tauri-only; this image serves the Vite SPA + clipper WASM.

FROM rust:bookworm AS build

RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
  && apt-get install -y --no-install-recommends nodejs \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL https://rustwasm.github.io/wasm-pack/installer/init.sh | sh

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY clipper-wasm ./clipper-wasm
COPY tsconfig.json tsconfig.node.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
COPY samples ./samples

RUN npm run build

FROM nginx:1.27-alpine AS runtime

COPY installer/nginx-spa.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

# Coolify must probe the container itself (http://localhost:80/), not the public
# https://domain:80/ URL — that returns 404/hangs during rolling updates.
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -qO- http://127.0.0.1:80/ >/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
