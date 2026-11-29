FROM node:22-slim AS module-build

WORKDIR /src
COPY package.json ./
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install --ignore-scripts
COPY runtime.ts test.mjs tsconfig.json ./
RUN npx tsc --project tsconfig.json && node --test test.mjs

FROM heroiclabs/nakama:3.32.1

COPY --from=module-build /src/build/index.js /nakama/data/modules/campus.js
