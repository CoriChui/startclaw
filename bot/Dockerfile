FROM ubuntu:24.04

RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates curl && \
    rm -rf /var/lib/apt/lists/*

ARG TARGETARCH
ARG ZEROCLAW_VERSION=0.1.7

RUN case "${TARGETARCH}" in \
      amd64) ARCH="x86_64-unknown-linux-gnu" ;; \
      arm64) ARCH="aarch64-unknown-linux-gnu" ;; \
      *) echo "Unsupported arch: ${TARGETARCH}" && exit 1 ;; \
    esac && \
    curl -fsSL "https://github.com/zeroclaw-labs/zeroclaw/releases/download/v${ZEROCLAW_VERSION}/zeroclaw-${ARCH}.tar.gz" \
      | tar xz -C /usr/local/bin zeroclaw && \
    chmod +x /usr/local/bin/zeroclaw

WORKDIR /zeroclaw-data

EXPOSE 42617

ENTRYPOINT ["zeroclaw"]
