# Build from the project folder:  docker build -f web/Dockerfile -t safesteps-web .
FROM node:22-slim AS build
WORKDIR /srv/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY shared /srv/shared
COPY web/ ./
ARG NEXT_PUBLIC_API_URL="" BASE_PATH=""
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL BASE_PATH=$BASE_PATH
RUN npm run build

FROM node:22-slim
WORKDIR /srv
COPY --from=build /srv/web/out ./out
COPY web/scripts/serve.mjs ./serve.mjs
USER node
EXPOSE 3000
CMD ["node", "serve.mjs", "out", "3000"]
