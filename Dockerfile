FROM node:24-bookworm-slim AS build
WORKDIR /game
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /game
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
COPY --from=build /game /game
RUN mkdir /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
CMD ["node","server/node.mjs"]
