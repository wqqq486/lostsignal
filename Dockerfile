FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json server.mjs README.md ./
COPY public ./public
RUN mkdir -p /app/data && chown -R node:node /app
# The app writes call state to /app/data or the callback forgets the signal.
# Mount a host volume there (Railway Volumes, Fly volume, etc.). Railway's
# builder rejects the Dockerfile VOLUME instruction, so it is set at runtime
# by `railway volume add -m /app/data` instead. The container runs as root so
# the mount is writable on any platform.
EXPOSE 3000
CMD ["node", "server.mjs"]
