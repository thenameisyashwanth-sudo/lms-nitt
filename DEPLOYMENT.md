# LMS-NITT — Production Deployment Guide (NIT Tiruchirappalli)

This guide covers deploying **LMS-NITT** (`https://lms.nitt.edu`) on institutional servers using Docker Compose, Nginx TLS termination, PostgreSQL migrations, and automated daily backups.

---

## 1. Pre-Deployment Production `.env` Checklist

Create a root `.env` file (copied from `.env.example`) and ensure **every** value below is configured for production:

| Variable | Production Requirement |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `PORT` | `4000` |
| `DATABASE_URL` | Strong PostgreSQL connection string (`postgresql://lms_user:<strong-pass>@postgres:5432/lms_nitt?schema=public`) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Non-default strong credentials matching `DATABASE_URL` |
| `CORS_ORIGIN` | `https://lms.nitt.edu` (exact HTTPS origin, no wildcards) |
| `TRUST_PROXY` | `true` (required behind Nginx reverse proxy for rate limiting & client IP logging) |
| `JWT_ACCESS_SECRET` | Cryptographically random 64-byte hex string (`openssl rand -hex 32`) |
| `JWT_REFRESH_SECRET` | Separate cryptographically random 64-byte hex string (`openssl rand -hex 32`) |
| `JWT_ACCESS_EXPIRES_IN` | `15m` |
| `JWT_REFRESH_EXPIRES_DAYS` | `7` |
| `COOKIE_SECURE` | `true` (enforces `Secure` flag on HTTP-only refresh cookies over HTTPS) |
| `VITE_API_URL` | `https://lms.nitt.edu/api/v1` (or `/api/v1` when proxied on same origin) |
| `VITE_SHOW_DEV_ACCOUNTS` | **`false`** (strictly disable developer quick sign-in box in production) |

> **Security Note:** Never commit `.env`, `server/.env`, or `client/.env` to version control. Ensure `server/storage/materials/` is persisted on a backed-up volume outside any public static directory.

---

## 2. Docker Compose Setup

1. Build and start PostgreSQL, API server, and web client containers:
   ```bash
   docker compose up --build -d
   ```
2. Verify container health:
   ```bash
   docker compose ps
   docker compose logs -f server
   ```
3. Persist uploaded learning materials across container rebuilds by mounting a host/Docker volume to `/app/storage/materials` on the `server` service.

---

## 3. Database Migration & Initial Seed

The `server` container runs `npx prisma migrate deploy && npm start` on boot (see `docker-compose.yml`). To run migrations manually or seed initial institutional roles/settings:

```bash
# Apply pending migrations safely in production
docker compose exec server npx prisma migrate deploy

# Optional: Initial institutional roles, permissions & baseline LMS settings
docker compose exec server npm run prisma:seed
```

> **Important:** After seeding an initial Admin account on a fresh production database, immediately rotate all seeded passwords and disable `VITE_SHOW_DEV_ACCOUNTS=false`.

---

## 4. Nginx Reverse Proxy with HTTPS / TLS

Terminate TLS 1.2/1.3 at the host Nginx reverse proxy and forward `/api/` to the Node.js API (`127.0.0.1:4000`) and `/` to the client container (`127.0.0.1:5173`):

```nginx
server {
    listen 80;
    server_name lms.nitt.edu;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name lms.nitt.edu;

    ssl_certificate     /etc/letsencrypt/live/lms.nitt.edu/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/lms.nitt.edu/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    # Match or exceed max_material_upload_mb in lms_settings
    client_max_body_size 105M;

    # Security Headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;

    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Reload Nginx after testing syntax:
```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## 5. Daily Automated PostgreSQL Backup (`pg_dump`)

Schedule a daily cron job (e.g. `02:00 IST`) to compress and retain PostgreSQL backups, alongside an archive of `server/storage/materials/`:

```bash
# /etc/cron.d/lms-nitt-backup
0 2 * * * root docker exec lms_nitt_postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > /var/backups/lms-nitt/db_$(date +\%F).dump && find /var/backups/lms-nitt -name "db_*.dump" -mtime +30 -delete
```

To restore from a backup file:
```bash
cat /var/backups/lms-nitt/db_YYYY-MM-DD.dump | docker exec -i lms_nitt_postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists
```
