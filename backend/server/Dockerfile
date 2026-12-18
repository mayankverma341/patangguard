# PatangGuard API + worker image. Build from the repo root:
#   docker build -f backend/server/Dockerfile -t patangguard-server .
# Run as API:    docker run ... patangguard-server            (default)
# Run as worker: docker run ... patangguard-server worker
FROM node:24-slim AS build
WORKDIR /app
COPY backend/server/package.json backend/server/package-lock.json ./
RUN npm ci
COPY backend/server/tsconfig.json backend/server/tsconfig.build.json ./
COPY backend/server/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY backend/server/package.json ./
# Files the server reads at startup (found by walking up from dist/).
COPY contracts/checklist.json ./contracts/checklist.json
COPY policies/patangguard.cedar ./policies/patangguard.cedar
COPY data/centres.geojson ./data/centres.geojson
USER node
EXPOSE 8080
ENTRYPOINT ["node", "dist/main.js"]
CMD ["api"]
