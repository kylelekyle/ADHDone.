FROM node:24-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/home/node SECURE_COOKIE=true

# Keep the planner code root-owned. The node user's home is the writable SQLite volume.
COPY app/*.mjs ./
COPY app/public/*.mjs app/public/*.css app/public/*.svg app/public/*.html app/public/*.webmanifest app/public/*.png ./public/

USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
