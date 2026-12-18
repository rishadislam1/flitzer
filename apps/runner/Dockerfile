# Build from the repository root: docker build -f apps/runner/Dockerfile -t flitzer-runner .
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --ignore-scripts && npm run build -w @flitzer/cloud-runner

FROM node:24-alpine
WORKDIR /app
COPY --from=build /src/apps/runner/dist ./dist
COPY --from=build /src/apps/runner/package.json ./
USER node
CMD ["node", "dist/main.js"]
