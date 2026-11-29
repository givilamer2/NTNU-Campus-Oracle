FROM oven/bun:1.4.5 AS build

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.4.5 AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile
COPY server.ts ./server.ts
COPY server ./server
COPY --from=build /app/dist ./dist

EXPOSE 3000
CMD ["bun", "run", "server.ts"]
