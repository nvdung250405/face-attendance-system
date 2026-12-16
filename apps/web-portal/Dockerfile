# ==============================================================================
# Multi-stage Dockerfile cho Cổng Web Portal FAS (React 19 / Vite 8 / Nginx Alpine)
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Build Frontend Assets với Node.js 24 Alpine
# ------------------------------------------------------------------------------
FROM node:24-alpine AS builder

WORKDIR /app

# Sao chép tệp định nghĩa dependencies để tận dụng Docker layer cache
COPY package.json package-lock.json ./

# Cài đặt sạch toàn bộ dependencies
RUN npm ci

# Sao chép toàn bộ mã nguồn
COPY . .

# Khai báo build-time variables chuẩn Same-Origin cho Nginx Reverse Proxy
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_WS_BASE_URL=/ws-attendance
ARG VITE_ENABLE_MOCK=false

ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_WS_BASE_URL=${VITE_WS_BASE_URL} \
    VITE_ENABLE_MOCK=${VITE_ENABLE_MOCK}

# Biên dịch ứng dụng React SPA sang thư mục dist
RUN npm run build

# ------------------------------------------------------------------------------
# Stage 2: Runtime Image tinh gọn với Nginx Alpine (< 50MB)
# ------------------------------------------------------------------------------
FROM nginx:alpine AS runner

# Xóa cấu hình mặc định của Nginx
RUN rm -rf /etc/nginx/conf.d/default.conf

# Sao chép tệp cấu hình Nginx tối ưu cho SPA routing và gzip
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Sao chép bản dựng tĩnh từ build stage
COPY --from=builder /app/dist /usr/share/nginx/html

# Cấp quyền non-root nginx (port 80) và chỉ định USER không phải root
RUN apk add --no-cache libcap \
    && setcap 'cap_net_bind_service=+ep' /usr/sbin/nginx \
    && chown -R nginx:nginx /var/cache/nginx /var/log/nginx /etc/nginx/conf.d /usr/share/nginx/html \
    && touch /var/run/nginx.pid \
    && chown nginx:nginx /var/run/nginx.pid

EXPOSE 80

# Kiểm tra sức khỏe container
HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:80/healthz || exit 1

USER nginx

CMD ["nginx", "-g", "daemon off;"]
