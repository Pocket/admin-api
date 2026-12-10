FROM node:24@sha256:9a870218441ce75f25e49dff2ab2a8eefd47004b77da810b4b51986adf4cffcc AS coprocessor

WORKDIR /coprocessor
COPY coprocessor/package.json coprocessor/package-lock.json ./
RUN npm ci --omit=dev
COPY coprocessor/index.js coprocessor/handler.js ./

FROM ghcr.io/apollographql/router:v2.16.7@sha256:80fc6b0b6bb47f4272c43f49cb6ae7c5c7bc808711687ea3026db166a883fddf

ARG GIT_SHA

# curl is for the ECS container health check.
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
USER router

COPY --from=coprocessor /usr/local/bin/node /usr/local/bin/node
COPY --from=coprocessor /coprocessor /coprocessor
COPY router/router.yaml /config/router.yaml
COPY router/jwks /config/jwks
COPY router/rhai /rhai
COPY entrypoint.sh /entrypoint.sh

ENV NODE_ENV=production
ENV PORT=4027
ENV GIT_SHA=${GIT_SHA}
EXPOSE ${PORT}

ENTRYPOINT ["/entrypoint.sh"]
CMD ["--config", "/config/router.yaml"]
