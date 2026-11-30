# The entelia app as a server pod: the UI bundle and the small Node server that proxies /api to the engine
# (ENTELIA_URL). No process management here; Kubernetes runs the engine and the workers.
# Build: docker build -f deploy/Dockerfile -t ghcr.io/adventibus/entelia-app:0.0.1 .
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
COPY ui/package.json ui/
COPY server/package.json server/
COPY desktop/package.json desktop/
# Scripts stay off: the only install script is the desktop's Electron download, which the image never needs.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.base.json ./
COPY ui ui
RUN npm run build -w ui

FROM node:24-alpine
LABEL org.opencontainers.image.source="https://github.com/adventibus/entelia-app" \
      org.opencontainers.image.description="entelia app: the UI for an entelia engine, served with an /api proxy" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY server/package.json server/package.json
COPY server/src server/src
COPY --from=build /src/ui/dist ui/dist
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8790 ENTELIA_URL=http://entelia-engine:8080
USER node
EXPOSE 8790
HEALTHCHECK --interval=15s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/src/main.js"]
