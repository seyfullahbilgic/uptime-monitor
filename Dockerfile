FROM node:26-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY api ./api
COPY lib ./lib
COPY public ./public
COPY server.js ./
USER node
CMD ["node", "server.js"]
