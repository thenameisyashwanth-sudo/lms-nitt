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
| `SMTP_HOST` / `SMTP_PORT` | Institutional SMTP relay host & TLS port (`587` or `465`) for email OTP codes |
| `SMTP_FROM` | Official sender address (required whenever `SMTP_HOST` is set, e.g., `lms-noreply@nitt.edu`) |
| `SMTP_USER` / `SMTP_PASSWORD` | Paired SMTP relay credentials (omit both if using IP-allowlisted internal campus relay) |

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

## 3. Database migration and production bootstrap

The workflow-index migration expects one version number per semester and department, and one active appointment per user, role and scope. Run these read-only checks on an existing deployment before upgrading. Resolve any returned duplicates with the academic or identity administrator while preserving their audit history.

```sql
SELECT semester_id, department_id, version_number, count(*) FROM timetable_drafts
GROUP BY semester_id, department_id, version_number HAVING count(*) > 1;
SELECT user_id, role_id, scope_type, scope_id, count(*) FROM user_role_assignments
WHERE is_active AND revoked_at IS NULL
GROUP BY user_id, role_id, scope_type, scope_id HAVING count(*) > 1;
SELECT student_mark_id, count(*) FROM mark_correction_requests
WHERE status IN ('REQUESTED', 'HOD_REVIEWED')
GROUP BY student_mark_id HAVING count(*) > 1;
```

The `server` container runs `npx prisma migrate deploy && npm start` on boot (see `docker-compose.yml`). To run migrations manually or seed initial institutional roles/settings:

```bash
# Apply pending migrations safely in production
docker compose exec server npx prisma migrate deploy

# Optional: Initial institutional roles, permissions & baseline LMS settings
docker compose exec -e BOOTSTRAP_ADMIN_EMAIL -e BOOTSTRAP_ADMIN_PASSWORD server npm run prisma:bootstrap
```

Export the administrator email and a unique initial password of at least 16 characters in the operator shell before bootstrap. Unset the password afterwards. Repeating bootstrap preserves the existing password and settings. Demo seeding is restricted to development and testing.

### Open mark-correction uniqueness migration

Both `20261210000100_security_and_constraints` and `20261210120000_open_mark_correction_unique` add equivalent partial unique indexes that allow at most one correction request per student mark while a request is `REQUESTED` or `HOD_REVIEWED`. Run this read-only preflight before applying either migration, because existing duplicates prevent unique-index creation:

```sql
SELECT student_mark_id, count(*) AS open_request_count
FROM mark_correction_requests
WHERE status IN ('REQUESTED', 'HOD_REVIEWED')
GROUP BY student_mark_id
HAVING count(*) > 1;
```

If rows are returned, do not delete, merge, or close them with ad-hoc SQL. Have the authorized academic reviewers identify the valid request and use the application's correction-review workflow to formally decide the others, preserving reviewer identity, notes, notifications, and audit history. Re-run the query and proceed only when it returns no rows. Neither migration silently remediates duplicates.

Migration `20261210130000_cleanup_duplicate_mark_correction_index` drops only the redundant `mark_correction_requests_open_unique_idx`; the canonical `mark_correction_requests_single_pending_idx` remains. It changes no records. To remove the correction-request uniqueness guarantee during an approved rollback, first roll back application behavior, then drop the canonical index `mark_correction_requests_single_pending_idx`. This permits new duplicates and does not reverse correction decisions made during preflight.

---

## 4. Nginx Reverse Proxy with HTTPS / TLS

Terminate TLS 1.2/1.3 at the host Nginx reverse proxy and forward `/api/` to the Node.js API (`127.0.0.1:4000`) and `/` to the client container (`127.0.0.1:5173`):

```nginx
server {
    listen 80;
    server_name lms.nitt.edu;

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl http2;
    server_name lms.nitt.edu;

    ssl_certificate     /etc/letsencrypt/live/lms.nitt.edu/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/lms.nitt.edu/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    # Match the client proxy: 100 MB portal upload plus multipart overhead.
    client_max_body_size 105M;

    # Security Headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self';" always;

    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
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

## 5. Back up and restore PostgreSQL and material files together

From the Compose project directory on the Linux deployment host, run the following with a protected, empty backup directory. Stop application writes until both snapshots finish. Keep an encrypted off-host copy of the completed set.

```bash
set -eu
umask 077
backup=$(mktemp -d /var/backups/lms-nitt/backup.XXXXXXXX)
docker compose stop server
trap 'docker compose start server' EXIT
docker compose exec -T postgres sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup/database.dump"
docker compose run --rm -T --no-deps --entrypoint tar server -C /app/storage/materials -czf - . > "$backup/materials.tar.gz"
(cd "$backup" && sha256sum database.dump materials.tar.gz > SHA256SUMS)
docker compose start server
trap - EXIT
```

Restore to a fresh Compose project with empty database and materials volumes, on an isolated host. Use the matching application version. With the API stopped, run the following from the backup directory with COMPOSE_FILE pointing at the recovery deployment.

```bash
set -eu
sha256sum -c SHA256SUMS
docker compose up -d --wait postgres
docker compose exec -T postgres sh -ec 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error --single-transaction' < database.dump
docker compose run --rm -T --no-deps --entrypoint tar server -C /app/storage/materials -xzf - < materials.tar.gz
docker compose up -d
```

Check the health endpoint, sign in, and download a known material version. Compare its SHA-256 with its stored checksum before switching traffic.
