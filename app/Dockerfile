FROM node:22-alpine
WORKDIR /srv/app
COPY app/package*.json ./
RUN npm install --omit=dev
COPY --chown=node:node app/src ./src
COPY --chown=node:node app/public ./public
COPY --chown=node:node db /srv/db
USER node
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "src/server.js"]
