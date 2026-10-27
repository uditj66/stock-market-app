FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY lib ./lib
COPY scripts ./scripts
COPY services/live-feed ./services/live-feed
USER node
CMD ["node_modules/.bin/tsx", "services/live-feed/server.ts"]
