FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json server.mjs README.md ./
COPY public ./public
RUN mkdir -p /app/data && chown -R node:node /app
# Hosted volumes are usually mounted as root, and this app must write call state
# to /app/data or the callback forgets the signal. Run as root so the mount works
# on any platform; drop this line only if your volume is owned by uid 1000.
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["node", "server.mjs"]
