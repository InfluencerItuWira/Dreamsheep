FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
RUN mkdir -p /app/data
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "src/index.mjs"]
