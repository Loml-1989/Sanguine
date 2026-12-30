FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates clang curl git lld && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY tools/install-blood.sh tools/
RUN sh tools/install-blood.sh
ENV PATH="/root/.blood/bin:${PATH}" BLOOD_CPU=generic
COPY package.* ./
# The packages must be those in package.lock.
RUN cp package.lock /tmp/lock && blood pkg fetch && cmp package.lock /tmp/lock
COPY src src
COPY scene scene
COPY tools/build-scene.sh tools/
RUN sh tools/build-scene.sh
RUN blood build --release --frozen sanguine.main -o /sanguine

FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 10001 sanguine \
 && useradd --system --uid 10001 --gid 10001 --no-create-home sanguine \
 && install -d -o sanguine -g sanguine -m 0750 /data \
 && install -d -o root -g root -m 0755 /config
COPY --from=build /sanguine /usr/local/bin/sanguine
COPY --chown=root:root --chmod=0644 deploy/docker.toml /config/sanguine.toml
USER 10001:10001
WORKDIR /
VOLUME /data
EXPOSE 8420
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["sanguine", "--config", "/config/sanguine.toml", "--healthcheck"]
ENTRYPOINT ["sanguine"]
CMD ["--config", "/config/sanguine.toml"]
