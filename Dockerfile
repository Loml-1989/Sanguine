FROM debian:trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates clang curl git lld && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY tools/install-blood.sh tools/
RUN sh tools/install-blood.sh
ENV PATH="/root/.blood/bin:${PATH}" BLOOD_CPU=generic
COPY package.* ./
COPY src src
COPY scene scene
COPY tools/build-scene.sh tools/
# Without the WebAssembly, the page runs a translation of the same source.
RUN sh tools/build-scene.sh || echo 'The scene did not compile to WebAssembly; carrying on without it.'
RUN blood pkg lock && blood build sanguine.main -o /sanguine

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --no-create-home sanguine && install -d -o sanguine /data /config
COPY --from=build /sanguine /usr/local/bin/sanguine
USER 10001
WORKDIR /
VOLUME /data
EXPOSE 8420
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["sanguine", "--config", "/config/sanguine.toml", "--healthcheck"]
ENTRYPOINT ["sanguine"]
CMD ["--config", "/config/sanguine.toml"]
