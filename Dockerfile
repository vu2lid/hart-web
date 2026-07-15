# hart-web Dockerfile (single-container: web + HART CLI runtime)
# Uses your existing GPU runtime image that already runs hart-txt2img correctly
FROM hart-cli:thor

# --- Add Node.js runtime by copying from official Node image (arm64-safe) ---
# This avoids installing Node via apt/nvm and works cleanly on aarch64.
COPY --from=node:20-bookworm-slim /usr/local/ /usr/local/

WORKDIR /app

# Copy only what we need for build (keeps layer cache useful)
COPY package.json package-lock.json ./
COPY nuxt.config.ts ./
COPY server/ ./server/
COPY pages/ ./pages/
# If you have public assets, keep this (harmless if folder doesn't exist)
# COPY public/ ./public/

# Install deps + build + prune dev deps
RUN npm ci && npm run build && npm prune --omit=dev

ENV NODE_ENV=production \
    NITRO_HOST=0.0.0.0 \
    PORT=3011 \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    HF_DATASETS_OFFLINE=1 \
    WANDB_MODE=offline \
    HF_HUB_ENABLE_HF_TRANSFER=0

EXPOSE 3011

CMD ["node", ".output/server/index.mjs"]

