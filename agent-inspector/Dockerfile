# MCP server image. Build after `npm run build` (dist/ must exist).
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY dist ./dist
USER node
EXPOSE 8080
CMD ["node", "dist/mcp/server.js"]
