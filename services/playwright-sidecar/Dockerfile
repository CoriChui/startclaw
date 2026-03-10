FROM mcr.microsoft.com/playwright:v1.51.0-noble

WORKDIR /app

# Install playwright as a dependency (provides the Node.js API)
RUN npm init -y && npm install playwright@1.51.0

COPY server.js .

ENV PORT=3100
ENV CONCURRENT=5
ENV PAGE_TIMEOUT_MS=30000

EXPOSE 3100

# Create screenshots dir owned by pwuser before switching user
RUN mkdir -p /screenshots && chown pwuser:pwuser /screenshots

# Run as non-root user (pwuser is created by the Playwright base image)
USER pwuser

CMD ["node", "server.js"]
