# StartClaw Bot — OpenClaw container image
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends jq git openssh-client ca-certificates curl python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN npm install -g openclaw@2026.2.21 clawhub@latest

# Install gog CLI for Google Workspace integration (~7MB)
ARG TARGETARCH
RUN GOG_VERSION=$(curl -fsSL https://api.github.com/repos/steipete/gogcli/releases/latest | node -e "process.stdout.write(JSON.parse(require('fs').readFileSync('/dev/stdin','utf8')).tag_name.slice(1))") \
    && curl -fsSL "https://github.com/steipete/gogcli/releases/download/v${GOG_VERSION}/gogcli_${GOG_VERSION}_linux_${TARGETARCH}.tar.gz" \
    | tar xz -C /usr/local/bin gog \
    && chmod +x /usr/local/bin/gog

# Create non-root user and install Chromium via OpenClaw's bundled playwright-core
# (docs: "Avoid npx playwright — npm override conflicts. Use the bundled CLI instead.")
RUN useradd -m -s /bin/bash botuser
ENV PLAYWRIGHT_BROWSERS_PATH=/home/botuser/.cache/ms-playwright
RUN su botuser -c "node /usr/local/lib/node_modules/openclaw/node_modules/playwright-core/cli.js install chromium"
RUN npx -y playwright-core install-deps chromium
WORKDIR /openclaw
COPY entrypoint.sh openclaw-cron debug-patches.js ./
COPY skill-guides/ skill-guides/
RUN chmod +x entrypoint.sh openclaw-cron
RUN node debug-patches.js
USER botuser
ENV HOME=/home/botuser
ENV OPENCLAW_HOME=/home/botuser
HEALTHCHECK --interval=15s --timeout=5s --start-period=180s --retries=3 \
  CMD node -e "const s=require('net').connect(18789,'127.0.0.1');s.on('connect',()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1))"
ENTRYPOINT ["./entrypoint.sh"]
