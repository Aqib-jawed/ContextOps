# syntax=docker/dockerfile:1

FROM node:24-alpine AS build
WORKDIR /app

ARG VITE_API_URL=/api/v1
ARG VITE_DEMO_MODE=true
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_DEMO_MODE=${VITE_DEMO_MODE}

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm ci --workspace=client

COPY client/ ./client/
COPY docs/CODE0_LOG.md ./docs/CODE0_LOG.md
RUN npm run build --workspace=client

FROM nginx:alpine AS runtime
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
