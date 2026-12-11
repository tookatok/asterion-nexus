# Production image, built in two stages.
# Stage 1 builds the React client with Vite. Stage 2 installs the Express server and serves the built client from /app/public.
FROM node:22-slim AS client
WORKDIR /client
COPY nexus-frontend/package.json nexus-frontend/package-lock.json ./
RUN npm ci
COPY nexus-frontend/ ./
RUN npm run build

FROM node:22-slim
ENV NODE_ENV=production PORT=8080 NEXUS_DB=/data/nexus.db
WORKDIR /app
COPY nexus-backend/package.json nexus-backend/package-lock.json ./
RUN npm ci --omit=dev
COPY nexus-backend/src ./src
COPY --from=client /client/dist ./public
RUN mkdir -p /data && chown -R node:node /data /app
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server/main.ts"]
