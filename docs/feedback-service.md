# Deployment & Feedback Service

**English** · [简体中文](feedback-service.zh-CN.md)

The in-app **Feedback & Discussion** dialog lives in the top-right corner of the canvas. Users can submit a description, up to 3 images, and optionally attach their current canvas JSON (unchecked by default).

## Local development

```sh
pnpm dev
```

This starts both processes together:

- Vite frontend: `http://localhost:5173`
- Feedback & share API: `http://localhost:8787`

Vite proxies `/api/*` to the local API server. Development feedback writes to `data/feedback/` by default (ignored by Git).

## Production startup

```sh
pnpm install --frozen-lockfile
pnpm build
PORT=8080 FEEDBACK_DATA_DIR=/data/feedback pnpm start
```

The production server is a lightweight Node.js process serving both the built frontend and `/api/*` endpoints (feedback, `/s/` shares, and `/c/` showcases). Always point `FEEDBACK_DATA_DIR` to persistent storage—do not rely on the default path when deploying on ephemeral container filesystems.

### Environment variables

- `PORT` — Listening port (default `8787`)
- `HOST` — Bind address (default `0.0.0.0`)
- `FEEDBACK_DATA_DIR` — Persistent directory for feedback, shares, and showcases (default `<repo>/data/feedback`)
- `FEEDBACK_ADMIN_USERNAME`, `FEEDBACK_ADMIN_PASSWORD` — HTTP Basic credentials for `/feedback-admin/` (both must be set to enable the admin UI)
- `FEEDBACK_SMTP_HOST`, `FEEDBACK_SMTP_PORT`, `FEEDBACK_SMTP_USER`, `FEEDBACK_SMTP_PASSWORD` — Optional SMTP settings
- `FEEDBACK_NOTIFY_FROM`, `FEEDBACK_NOTIFY_TO` — Optional notification email sender and recipient
- `FEEDBACK_ADMIN_BASE_URL` — Public site origin used for links inside notification emails (for example `https://onicanvas.com`)
- `CDN_TRUST_TOKEN` — Optional shared secret for trusting CDN client-IP headers (see below)

See [`deploy/oni-canvas.env.example`](../deploy/oni-canvas.env.example) for a full template. On production hosts, store the real file at `/etc/oni-canvas.env` owned by `root:root` with mode `0600`, and never commit it to Git.

Health check endpoint: `GET /api/health`.

### Reverse proxy, systemd, and CDN

Reference single-host `systemd` and Nginx configurations live in [`deploy/`](../deploy/). The Node.js server binds only to `127.0.0.1:8787` behind Nginx; rate limiting honors `X-Forwarded-For` only from the local reverse proxy, and Nginx overwrites any visitor-supplied header to prevent spoofing.

When sitting behind Alibaba Cloud CDN, the CDN forwards the real client address in `Ali-Cdn-Real-Ip` alongside `X-Oni-Cdn-Verify`. The server trusts the CDN header only when `CDN_TRUST_TOKEN` matches; otherwise it falls back to the direct peer address seen by Nginx.

Static caching policy by asset type:

- `assets/` (hashed build bundles): 1 year immutable
- `oni-icons/`: 30 days
- `favicon.svg`: 1 day
- HTML documents: no cache
- `/api/*`, `/feedback-admin*`, `/api/admin/feedback/*`: **0s / bypass cache** on CDN and proxies so health checks, submissions, and admin views always hit origin.

## Feedback admin console

When `FEEDBACK_ADMIN_USERNAME` and `FEEDBACK_ADMIN_PASSWORD` are configured, `/feedback-admin/` exposes a read-only admin UI supporting:

- Viewing the most recent 500 submissions in reverse chronological order;
- Inspecting descriptions and basic browser metadata;
- Previewing attached images;
- Downloading user-attached canvas JSON files.

All admin pages, images, and JSON downloads return `Cache-Control: no-store` and require HTTP Basic authentication on every request. Twenty consecutive auth failures from the same source within 15 minutes trigger temporary rate limiting.

All user text is rendered as escaped plain text. Uploaded images are validated by magic bytes (PNG, JPEG, WebP, GIF only), and canvas downloads use a fixed filename so user input is never served as executable HTML.

## Email notifications

When SMTP variables are configured, each saved submission writes a persistent `notification.json` task. A background loop checks pending notifications every 30 seconds, marks successful deliveries as `sent`, and retries failures with exponential backoff up to 1 hour. Email errors never fail a user's feedback submission.

Notification emails contain only the feedback ID, description text, attachment count, and a link to the protected admin view—never raw images or canvas JSON attachments. On Alibaba Cloud ECS, DirectMail over SSL port `465` is recommended.

## Storage layout

```text
data/feedback/
  2026-07/
    20260721…-xxxxxxxx/
      feedback.json
      image-1.png
      image-2.webp
      canvas.json
      notification.json
```

`feedback.json` stores the description, submission timestamp, attachment list, and basic browser metadata. The service does not intentionally record accounts, emails, or IP addresses. Images and canvases are written only when explicitly provided by the user.

## Current limitations

- File-based storage designed for small-to-medium community scale; the admin console is read-only and does not offer search, workflow statuses, or deletion.
- Rate limiting is in-memory per process; multi-instance deployments should enforce unified rate limiting at the gateway layer.
- Operators should back up the data directory regularly and restrict filesystem access to the service account and authorized maintainers.
- At larger scale, `storeFeedback` can be swapped to object storage and a database without changing frontend APIs.
