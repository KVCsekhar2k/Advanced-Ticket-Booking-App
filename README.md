# SeatBooking V2

A real-time, assigned-seat booking platform for Telugu movies, events, and concerts. The customer app is at `/` and the administrator app is at `/admin/`. Both use a Node.js and Express API, MySQL, Redis, and Socket.IO.

## Install and run locally

1. Install Node.js 24 LTS, MySQL 8.4, Redis 7 or newer, and Nginx 1.26 or newer as native services. Start MySQL and Redis. Use an empty database for your first install.
2. Create an empty database manually in MySQL Workbench or the MySQL client. The installer uses your existing database. An example for a local instance follows.

   ```sql
   CREATE DATABASE seatbooking CHARACTER SET utf8mb4;
   CREATE USER 'seatbooking'@'127.0.0.1' IDENTIFIED BY 'replace-with-db-password';
   GRANT ALL ON seatbooking.* TO 'seatbooking'@'127.0.0.1';
   ```

3. Install dependencies, copy the settings, and enter your own MySQL and Redis connection details in `.env`.

   ```sh
   npm ci
   cp .env.example .env
   chmod 600 .env
   npm run db:migrate
   npm run db:admin
   npm run db:demo              # Optional sample listings and future showtimes
   npm run build
   ```

   To import the tables manually instead, execute [`database/seatbooking.sql`](database/seatbooking.sql) in your empty database using MySQL Workbench or `mysql -h 127.0.0.1 -u seatbooking -p seatbooking < database/seatbooking.sql`. The export includes all tables, foreign keys, indexes, and migration records. For existing databases, use `npm run db:migrate` to apply pending migrations and preserve data. Migration 004 assigns existing shows a two-hour end time. If any old shows overlap under that assumption, review their end times before opening ticket sales.

   Fill in `ADMIN_EMAIL` and `ADMIN_PASSWORD` before provisioning the administrator, then remove the bootstrap password. In the admin panel, create a venue, hall and seat rows. Create a movie, event, or concert with its title, description and poster. Under Schedules, select the listing and hall, set start and end times, enter the price in rupees and optionally set the number of seats on sale. Leaving capacity blank on creation offers the hall's configured seats (up to 10,000). Seats are assigned in row and seat number order. Use **Edit** to update the listing or an upcoming show's times, capacity and price. Existing holds and bookings restrict inventory edits. Customer reads use the current catalog, and open seat maps receive inventory updates.

4. Start the API and proxy in separate terminals from the repository root.

   ```sh
   npm start
   ```

   ```sh
   deploy/run-local-nginx.sh
   ```

   Open [the customer site](http://localhost:3000/) or [the admin panel](http://localhost:3000/admin/). To exercise all three local API instances, also run `API_PORT=4001 npm start` and `API_PORT=4002 npm start` in separate terminals. The local proxy uses `SEATBOOKING_HTTP_PORT` and `NGINX_MIME_TYPES` when specified. Update the port in `PUBLIC_ORIGIN` and the API addresses in `deploy/nginx-upstreams.conf` when you change them.

   For Vite hot reload of the customer UI, stop the local proxy and run `npm run dev:customer`. For the admin UI run `npm run dev:admin` and start the API with `PUBLIC_ORIGIN=http://localhost:3001 npm start`. Set `API_PORT` in the Vite shell if you change its API target. Use the Nginx entry point when running both apps together.

## Environment settings

| Variable | Value and purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, or `production` |
| `PUBLIC_ORIGIN` | Exact browser origin, e.g. `http://localhost:3000` or `https://tickets.example.com`. Include the port when applicable and omit the trailing slash. |
| `API_PORT` | Loopback port for one Node process. Use 4000, 4001 and 4002 with the supplied proxy. |
| `TRUST_PROXY` | Use 1 behind the supplied Nginx configuration or 0 for direct local API access. |
| `DB_URL` | MySQL URL, including database name and percent-encoded credentials. Default MySQL port is 3306. |
| `DB_TLS_CA_FILE` | Path to a trusted CA certificate for MySQL. Required when MySQL is remote. |
| `REDIS_URL` | Redis URL, default port 6379. Use `rediss://` for a remote TLS endpoint and include ACL credentials if enabled. |
| `HOLD_SECONDS` | Hold duration, 300 seconds by default. A hold ends sooner if the show starts. |
| `SESSION_HOURS` | Session duration, 168 hours by default. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | One-time administrator provisioning. Use at least 16 characters for the password. |
| `METRICS_TOKEN` | Bearer token for loopback Prometheus metrics. Generate a random value, e.g. with `openssl rand -hex 32`. |

The real `.env` is ignored by Git. Checkout and wallet top-ups use simulated demo funds and require no payment credentials. The app stores amounts as integer paise. Use this build for demos, where customers can create simulated funds and book without real payment.


## Architecture

![Load balancer diagram](deploy/loadbalancer.svg)

Nginx routes reads, writes, and WebSocket upgrades across three API processes. Each process uses the same MySQL inventory and shares rate-limit counters and Socket.IO broadcasts in Redis. Socket.IO uses WebSocket transport, so a reconnect can land on any healthy replica and fetch fresh inventory.

- **Routes and middleware** define endpoints, parse input with Zod, enforce session and admin access, check write origins, and apply Redis-based request limits.
- **Controllers** map HTTP requests to application operations and publish schedule or private account updates after successful writes.
- **Services and repositories** coordinate transaction rules and MySQL access. A schedule row serializes inventory changes for that schedule. Wallet locking and unique ledger references ensure repeat requests can't debit or refund the same transaction twice.
- **Background jobs** reclaim expired holds and remove expired sessions. MySQL time drives availability and expiry.

| Area | Main endpoints |
| --- | --- |
| Account | `/api/auth/register`, `/login`, `/refresh`, `/logout` under `/api/auth`, plus `/api/users/profile` |
| Catalog | `/api/{cities,movies,events,concerts,search}`, `/api/listings/:id/schedules`, `/api/venues/:id` |
| Seats | `/api/schedules/:id/seats`, `/api/schedules/:id/adjacent`, `/api/reservations` |
| Checkout | `/api/bookings/{demo-payment,wallet-payment}`, `/api/wallet/topups` |
| Tickets and wallet | `/api/bookings/:id/ticket`, `/api/bookings/:id/cancel`, `/api/wallet`, `/api/wallet/{topups,transactions}` |
| Admin | `/api/admin/dashboard`, catalog, venues and halls, schedules, reservations, bookings, payments, wallet ledger, customers, reports, audit log, settings, ticket validation, and health |

Admin → Settings controls the cancellation cutoff, hold duration, and maximum seats per hold. The default cancellation cutoff is 60 minutes before the show. The QR code contains the booking's ticket token. Admin → Ticket validation accepts the decoded token and returns its current cancellation status.

## Deploy without Docker

1. Provision a Linux host with Nginx, Node.js 24 and access to a MySQL 8.4 database and Redis 7+. Point a DNS name at the host and obtain its TLS certificate. Expose ports 80 and 443. Keep the Node ports on loopback and the data services on loopback or a private network. Use verified MySQL TLS and authenticated Redis over TLS when remote.
2. Install the checkout at `/srv/seatbooking`. Use a dedicated `seatbooking` system user for the backend. Ensure that user can read the checkout and `.env` and that Nginx can read `dist/`. Configure `NODE_ENV=production`, `TRUST_PROXY=1`, and the exact HTTPS `PUBLIC_ORIGIN`. Set file permissions on `.env` to 0600 and grant ownership to the app account. Build with `npm ci && npm run build`. Run `npm run db:migrate` and provision your administrator. Use a dedicated schema migration account if you separate migration and runtime privileges. The runtime account needs SELECT, INSERT, UPDATE and DELETE on the application schema.
3. Copy `deploy/nginx-upstreams.conf` to `/etc/nginx/conf.d/seatbooking-upstreams.conf` and `deploy/nginx-locations.conf` to `/etc/nginx/seatbooking-locations.conf`. Replace the example hostname and certificate paths in `deploy/nginx-site.conf`, then install it as `/etc/nginx/conf.d/seatbooking-site.conf`. On Nginx versions that lack `http2 on;`, use the `http2` parameter on the TLS listener instead. Validate with `sudo nginx -t`.
4. Install `deploy/seatbooking@.service` in `/etc/systemd/system/`. Confirm `ExecStart` uses your Node binary. Start and verify the application.

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now seatbooking@4000 seatbooking@4001 seatbooking@4002
   curl --fail http://127.0.0.1:4000/health/ready
   curl --fail http://127.0.0.1:4001/health/ready
   curl --fail http://127.0.0.1:4002/health/ready
   sudo systemctl reload nginx
   ```

5. Verify customer and admin URLs over HTTPS. Verify a demo top-up and a simulated checkout. For this upgrade, stop the API replicas before the migration and publish the updated API and frontends together. For releases, build the two frontends, take a MySQL backup, apply migrations, roll the API replicas one at a time with readiness checks, and publish the frontend assets together. Point your metrics collector at each replica's loopback `/metrics` and read structured API logs with `journalctl -u 'seatbooking@*'`.

Nginx provides replica failover for connection errors. Configure independent MySQL backups, restore drills, host monitoring, and infrastructure redundancy for your launch requirements. The included GitHub workflow validates the build against native MySQL and Redis and publishes frontend build artifacts. Deployment is host-driven.

## Verify

```sh
npm test
npm run build
# Use an isolated database. The integration suite adds fixture records.
RUN_INTEGRATION=1 TEST_API_PEERS=http://127.0.0.1:4000,http://127.0.0.1:4001 npm run test:integration
# After seeding demo data and creating an admin, set BROWSER_ADMIN_EMAIL and BROWSER_ADMIN_PASSWORD.
npx playwright install chromium
npm run test:browser
# Run against an idle staging instance with a fresh rate-limit window.
node tests/load.mjs
```

Chromium covers desktop discovery, mobile layout, registration, seat selection and release, and admin sign-in and health. The integration suite races seat holds across API instances, checks Redis Socket.IO fan-out, verifies wallet and payment settlement idempotency, prevents wallet overspend, checks refunds and QR status, and enforces admin permissions. It exercises the demo payment API and checks that uploaded posters, edited prices and show seating are visible through the customer API.

Catalog fallback photos are from Unsplash. [Cinema](https://images.unsplash.com/photo-1489599849927-2ee91cede3ba) · [Events](https://images.unsplash.com/photo-1514525253161-7a46d19cd819) · [Concerts](https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3)
