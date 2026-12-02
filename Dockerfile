# Production image. The application has no npm dependencies: it uses only Node.js built-ins
# (node:http, node:sqlite, node:crypto) and runs TypeScript directly (type stripping, Node >= 22.18).
FROM node:22-slim
ENV NODE_ENV=production PORT=3000 NEXUS_DB=/data/nexus.db
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY ui ./ui
RUN mkdir -p /data && chown -R node:node /data /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server/main.ts"]
