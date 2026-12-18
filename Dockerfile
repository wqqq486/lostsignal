FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json server.mjs README.md ./
COPY public ./public
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["node", "server.mjs"]
