FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends jq git openssh-client ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g openclaw@latest
WORKDIR /openclaw
COPY entrypoint.sh ./
RUN chmod +x entrypoint.sh
ENTRYPOINT ["./entrypoint.sh"]
