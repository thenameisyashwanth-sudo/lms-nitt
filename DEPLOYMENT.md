# LMS-NITT deployment guide

This guide describes the checked-in [Compose configuration](docker-compose.yml) on a Linux host with Docker Compose v2, Nginx and an approved HTTPS hostname. The examples use `lms.nitt.edu` as a placeholder. Confirm DNS and certificate paths with the institute before use.

**Deployment status.** The stack starts its own PostgreSQL 16 database. Starting the containers does not connect the LMS to the institute database, MIS, the Timetable website or the Ph.D. Scholar Lifecycle website. See [integration requirements](README.md#institute-integrations). Never run LMS migrations or demo seeding against a shared institute database.

## 1. Configure the release

Run commands from the repository root. Start with `.env.example` for a new installation. Preserve existing settings on upgrades. Restrict access to the root `.env` and keep secrets out of Git and logs.

| Setting | Compose behaviour and operator action |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Choose credentials and a database name before first startup. Compose constructs the API's `DATABASE_URL` using host `postgres`, port 5432 and schema `public`. A root `DATABASE_URL` does not override this. Use URL-safe values because interpolation does not encode them. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Generate two independent secrets. Run `openssl rand -hex 32` twice, once per secret. Each output represents 32 bytes as 64 hex characters. Replace all example values. |
| `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_DAYS` | Defaults are `15m` and `7`. |
| `CORS_ORIGIN` | Set the exact browser origin, for example `https://lms.nitt.edu`, without a trailing slash. |
| `COOKIE_SECURE`, `TRUST_PROXY` | Set both to `true` for the HTTPS proxy below. The server trusts one proxy hop. Revisit this if the network layout changes. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | Configure the authorised relay and sender for real password emails. The default port is 587. Port 465 uses implicit TLS. Verify delivery before enabling password recovery. |
| `SMTP_USER`, `SMTP_PASSWORD` | Set both or omit both if the relay allows it. |
| `STUDENT_RECORDS_ENABLED` | Leave `false`. This release blocks student-record office routes and excludes Director and Registrar appointments regardless of this flag. |

Compose sets the API to `NODE_ENV=production` and `PORT=4000`. The client image builds with `VITE_API_URL=/api/v1` and `VITE_SHOW_DEV_ACCOUNTS=false`. Changes to frontend build settings require rebuilding the image. Development sample marks are unavailable in production. Students use the Student MIS link.

## 2. Prepare the database and start the services

Before upgrading an existing deployment, record the current release, check free disk space and complete the [paired backup](#5-back-up-and-restore-postgresql-and-material-files-together). Stop application writes during the upgrade. The API automatically applies pending migrations at startup.

For an existing database with the legacy workflow tables, check for duplicates before applying the workflow indexes. Resolve any returned rows with the responsible administrator while preserving audit history. Skip these queries on a fresh database.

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

Validate the configuration, build the release and start the containers. The server waits for PostgreSQL, runs `npx prisma migrate deploy`, then starts the API. The client waits for the server health check.

```bash
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
docker compose logs --tail=80 server
curl -fsS http://127.0.0.1:4000/api/v1/health
curl -fsS http://127.0.0.1:5173/ -o /dev/null
```

The API checks database connectivity and returns HTTP 503 when unavailable. Inspect migration logs, volume permissions and disk capacity if startup fails. Keep the release out of service until the cause is resolved.

Compose persists PostgreSQL in `lms_nitt_pgdata` and uploaded files in `lms_nitt_materials` at `/app/storage/materials`. A separate read-only bind mount points to `server/storage/issued-marksheets`. It is outside the paired backup below. Do not remove persistent volumes during a routine update.

## 3. Bootstrap and verify access

For a fresh deployment, export `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` from a protected operator environment. Use a unique password of 16 to 72 characters for a new account. Run this after the API starts and before opening access.

```bash
docker compose exec -T -e BOOTSTRAP_ADMIN_EMAIL -e BOOTSTRAP_ADMIN_PASSWORD server npm run prisma:bootstrap
unset BOOTSTRAP_ADMIN_EMAIL BOOTSTRAP_ADMIN_PASSWORD
```

Bootstrap initialises roles, baseline settings and the institute administrator. It preserves an existing administrator's password and rejects an existing account without an active institute administrator assignment. It does not import the demonstration catalogue, accounts or schedules. Keep `prisma:seed` and `demo:setup` in isolated development or test databases.

After configuring HTTPS, verify sign-in, session refresh, sign-out and email delivery. With approved test records, check role switching, a material upload and download, and access denial for an unrelated student. Confirm that the production results page directs students to MIS and the development account picker is absent.

## 4. Configure the host reverse proxy

The host publishes the client on loopback port 5173 and the API on loopback port 4000. Forward `/api/` directly to the API to retain a single trusted proxy hop. Install the certificate before loading this example and adapt it to the host's Nginx configuration.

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

    # Match the client proxy. The LMS also checks its own upload limit.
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
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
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

From the Compose project directory on the Linux deployment host, create the protected parent directory `/var/backups/lms-nitt` first. Run this in a dedicated shell with the server initially running. Stop application writes until both snapshots finish. Keep an encrypted off-host copy of the completed set.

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

Restore to a fresh Compose project with empty database and materials volumes, on an isolated host. Use the matching application version. Build the matching server and client images first. Keep the API stopped. Run these commands from the recovery project root after setting `backup` to the absolute path of the verified backup directory.

```bash
set -eu
(cd "$backup" && sha256sum -c SHA256SUMS)
docker compose up -d --wait postgres
docker compose exec -T postgres sh -ec 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error --single-transaction' < "$backup/database.dump"
docker compose run --rm -T --no-deps --entrypoint tar server -C /app/storage/materials -xzf - < "$backup/materials.tar.gz"
docker compose up -d
```

Check the health endpoint, sign in, and download a known material version. Compare its SHA-256 with its stored checksum before switching traffic.

Compose does not schedule backups. Assign a backup owner, configure a schedule and retention policy, and rehearse recovery on an isolated host. If a release fails after a schema change, verify compatibility before reverting the application. When necessary, recover the matching release and both snapshots together.
