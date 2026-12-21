import { describe, it, expect } from 'vitest'
import nginxConfigContent from '../../nginx.conf?raw'

describe('Nginx Reverse Proxy & CORS Mitigation Config (TASK-WEB-031, FND-WEB-006)', () => {
  it('1. Tệp nginx.conf tồn tại và không rỗng', () => {
    expect(nginxConfigContent).toBeDefined()
    expect(nginxConfigContent.length).toBeGreaterThan(100)
  })

  it('2. Khai báo map nâng cấp giao thức WebSocket và ánh xạ X-Request-Id', () => {
    expect(nginxConfigContent).toContain('map $http_upgrade $connection_upgrade')
    expect(nginxConfigContent).toContain('default upgrade;')
    expect(nginxConfigContent).toMatch(/''\s+close;/)
    expect(nginxConfigContent).toContain('map $http_x_request_id $resolved_request_id')
    expect(nginxConfigContent).toContain('default $http_x_request_id;')
    expect(nginxConfigContent).toMatch(/''\s+\$request_id;/)
  })

  it('3. Định nghĩa cụm máy chủ nội bộ upstream backend_upstream trỏ tới fas-backend:8080', () => {
    expect(nginxConfigContent).toContain('upstream backend_upstream')
    expect(nginxConfigContent).toContain('server fas-backend:8080;')
    expect(nginxConfigContent).toContain('keepalive')
  })

  it('4. Cấu hình Reverse Proxy /api/ thuần Same-Origin (không phản chiếu $http_origin) và chuyển tiếp X-Request-Id', () => {
    expect(nginxConfigContent).toContain('location /api/')
    expect(nginxConfigContent).toContain('proxy_pass http://backend_upstream;')
    expect(nginxConfigContent).not.toContain('$http_origin')
    expect(nginxConfigContent).not.toContain('Access-Control-Allow-Credentials')
    expect(nginxConfigContent).toContain('proxy_set_header X-Request-Id $resolved_request_id;')
    // nosemgrep: generic.nginx.security.request-host-used.request-host-used
    expect(nginxConfigContent).toContain('proxy_set_header Host $host;')
    expect(nginxConfigContent).toContain('proxy_set_header X-Real-IP $remote_addr;')
    expect(nginxConfigContent).toContain('proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;')
    expect(nginxConfigContent).toContain('proxy_set_header X-Forwarded-Proto $scheme;')
  })

  it('5. Cấu hình Reverse Proxy WebSocket /ws-attendance với Upgrade header, X-Request-Id và timeout bền vững', () => {
    expect(nginxConfigContent).toContain('location /ws-attendance')
    expect(nginxConfigContent).toContain('proxy_pass http://backend_upstream/ws-attendance;')
    expect(nginxConfigContent).toContain('proxy_set_header Upgrade $http_upgrade;')
    expect(nginxConfigContent).toContain('proxy_set_header Connection $connection_upgrade;')
    expect(nginxConfigContent).toContain('proxy_set_header X-Request-Id $resolved_request_id;')
    expect(nginxConfigContent).toContain('proxy_read_timeout 3600s;')
    expect(nginxConfigContent).toContain('proxy_send_timeout 3600s;')
    expect(nginxConfigContent).toContain('proxy_buffering off;')
  })

  it('6. Cấu hình Reverse Proxy WebSocket /ws dự phòng kèm X-Request-Id', () => {
    expect(nginxConfigContent).toContain('location /ws')
    expect(nginxConfigContent).toContain('proxy_pass http://backend_upstream/ws;')
    expect(nginxConfigContent).toContain('proxy_set_header Upgrade $http_upgrade;')
    expect(nginxConfigContent).toContain('proxy_set_header Connection $connection_upgrade;')
    expect(nginxConfigContent).toContain('proxy_set_header X-Request-Id $resolved_request_id;')
  })

  it('7. Bảo đảm duy trì SPA Fallback routing và Healthcheck endpoint /healthz', () => {
    expect(nginxConfigContent).toContain('try_files $uri $uri/ /index.html;')
    expect(nginxConfigContent).toContain('location /healthz')
    expect(nginxConfigContent).toContain('return 200 "healthy\\n";')
  })

  it('8. Lặp lại đầy đủ 4 HTTP security headers trong các location có add_header (/assets/, = /index.html, /healthz)', () => {
    const requiredSecurityHeaders = [
      'add_header X-Frame-Options "SAMEORIGIN" always;',
      'add_header X-Content-Type-Options "nosniff" always;',
      'add_header X-XSS-Protection "1; mode=block" always;',
      'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
    ]
    const blockPatterns = [
      /location \/assets\/\s*\{([\s\S]*?)\}/,
      /location = \/index\.html\s*\{([\s\S]*?)\}/,
      /location \/healthz\s*\{([\s\S]*?)\}/,
    ]
    for (const pattern of blockPatterns) {
      const match = nginxConfigContent.match(pattern)
      expect(match).not.toBeNull()
      const blockBody = match![1]
      for (const header of requiredSecurityHeaders) {
        expect(blockBody).toContain(header)
      }
    }
  })
})
