# Cosplaygram — образ для собственного сервера (например, VPS в Казахстане)
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
EXPOSE 3000
# Процесс стартует от root только чтобы передать папку с видео пользователю node, и сразу отказывается от прав root (security.js → dropRoot)
CMD ["node", "server.js"]
