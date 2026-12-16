FROM node:22-slim

WORKDIR /app

COPY functions/package.json functions/package-lock.json ./functions/
RUN npm ci --prefix functions

COPY src ./src
COPY public ./public
COPY functions/tsconfig.json ./functions/
COPY functions/src ./functions/src
RUN npm --prefix functions run build && npm prune --prefix functions --omit=dev

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["node", "functions/lib/functions/src/index.js"]
