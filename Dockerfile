# Build frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend ./
RUN npm run build

# Build backend
FROM node:20-alpine AS backend-builder
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm install
COPY backend ./
RUN npm run build

# Production image
FROM node:20-alpine
WORKDIR /app

# Copy backend
COPY --from=backend-builder /app/backend/dist ./backend/dist
COPY --from=backend-builder /app/backend/package*.json ./backend/
COPY --from=backend-builder /app/backend/node_modules ./backend/node_modules

# Copy frontend build to backend static folder (if we want to serve it from Express)
# OR we can just use Caddy/Nginx. We will serve frontend via Express to keep it simple.
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

# Express will serve static files from frontend/dist
# We need to update backend/src/index.ts to serve these files.

WORKDIR /app/backend
ENV PORT=3000
EXPOSE 3000

CMD ["npm", "start"]
