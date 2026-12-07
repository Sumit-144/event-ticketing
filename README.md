<div align="center">

# 🎟️ Event Ticketing API

**A production-style event management and ticketing backend built with NestJS, PostgreSQL, Redis and BullMQ.**

Concurrency-safe bookings · real-time seat updates · background jobs · hardened auth

[![CI](https://github.com/Sumit-144/event-ticketing/actions/workflows/ci.yml/badge.svg)](https://github.com/Sumit-144/event-ticketing/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/Node-22-339933?logo=node.js&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-E0234E?logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue)

</div>

---

## Table of Contents

- [Overview](#overview)
- [Highlights](#highlights)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Engineering Deep Dive](#engineering-deep-dive)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [API Overview](#api-overview)
- [Real-Time Demo](#real-time-demo)
- [Testing](#testing)
- [Project Structure](#project-structure)
- [Known Limitations and Roadmap](#known-limitations-and-roadmap)
- [Author](#author)

---

## Overview

Organizers publish events with ticket tiers. Attendees book seats. The hard part is doing that **correctly under load**: no overselling when many people hit the last seats at once, no lost side effects, and no unauthorised access.

This project is a backend-only system (REST API + WebSocket gateway, with Swagger docs and one small vanilla HTML page to demo live updates). It is built as a layered, modular NestJS application where each design choice has a documented reason.

## Highlights

| | |
|---|---|
| 🔒 **No oversell, proven** | Bookings lock the tier row with `FOR UPDATE`; a database `CHECK` constraint is a second line of defence. Both are verified by integration tests against real PostgreSQL. |
| 🔑 **Hardened auth** | Short-lived JWT access tokens, opaque hashed refresh tokens with rotation and **reuse detection**, Redis token blacklist, 3-role RBAC. |
| ⚡ **Redis where it helps** | Cache-aside event listings with O(1) version-counter invalidation, a seat-count hint for fast rejection, and a Redis-backed rate limiter. |
| 📬 **Reliable background jobs** | BullMQ queues with deterministic job ids, retries with exponential backoff, a dead-letter queue and scheduled maintenance jobs. |
| 📡 **Real-time** | Authenticated socket.io gateway pushes live seat counts, booking confirmations and organizer alerts. |
| 🧪 **Tested at three levels** | 132 unit tests, architecture rules that discover code automatically, and race-condition integration tests. |
| 🐳 **One-command stack** | Docker Compose runs PostgreSQL, Redis and the app (multi-stage, non-root image with a health check). |

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | NestJS, TypeScript (Node.js 22) |
| Database | PostgreSQL 16 with Prisma 7 |
| Cache and counters | Redis 7 (ioredis) |
| Background jobs | BullMQ |
| Real-time | socket.io (WebSocket gateway) |
| Auth | Passport.js, JWT, bcrypt |
| Validation | class-validator, class-transformer |
| API docs | Swagger / OpenAPI |
| Security | Helmet (strict CSP), CORS allowlist, Redis rate limiting |
| Health | `@nestjs/terminus` |
| Config | `@nestjs/config` with Joi validation (app refuses to boot if misconfigured) |
| Testing | Jest, real-PostgreSQL integration tests |
| CI and runtime | GitHub Actions, Docker, Docker Compose |

## Architecture

```mermaid
flowchart LR
    HTTP["HTTP client<br/>(Swagger / Postman)"] --> API
    WS["WebSocket client<br/>(socket-demo.html)"] --> GW

    subgraph NestJS application
        API["Controllers → Services → Repositories"]
        GW["NotificationsGateway<br/>(socket.io)"]
        Q["BullMQ workers"]
        API -- "domain events (after commit)" --> L["Listeners"]
        L --> Q
        L --> GW
        L --> AUD["Audit log"]
    end

    API --> PG[("PostgreSQL<br/>source of truth")]
    API --> R[("Redis<br/>cache · seat hint · blacklist · rate limit")]
    Q --> R
    Q --> PG
    AUD --> PG
```

**Request lifecycle:** middleware (Helmet, CORS) → guards (`ThrottlerGuard` → `JwtAuthGuard` → `RolesGuard`) → interceptors → `ValidationPipe` → controller → service → repository → response envelope.

**Layer rules:** controllers hold no business logic; only repositories touch Prisma; no `process.env` outside the config module; cross-module side effects go through `EventEmitter2`, not direct service calls.

## Engineering Deep Dive

The decisions an interviewer is most likely to ask about, and the reasoning behind them.

<details>
<summary><b>Booking without overselling</b></summary>

Each booking runs in one transaction that locks the ticket tier row (`SELECT … FOR UPDATE`), then takes a shared lock on the event row (`FOR SHARE`), always in that order to avoid deadlocks. The tier lock serialises bookings per tier; the event lock makes cancel, delete and edit wait for in-flight bookings while bookings on the same event still run in parallel.

A `CHECK ("bookedSeats" >= 0 AND "bookedSeats" <= "totalSeats")` constraint backs this up for every writer, so a future bug fails loudly instead of silently corrupting counts. Sold out returns `409 Conflict` (429 is reserved for rate limiting).
</details>

<details>
<summary><b>Redis is a hint, PostgreSQL decides</b></summary>

A Redis seat counter lets the API reject obvious sold-out requests without opening a transaction. It is updated through a Lua script that only touches existing keys (a plain `DECRBY` on a missing key would create a negative counter). Any Redis problem degrades to "no hint", never to a failed or wrong booking.
</details>

<details>
<summary><b>Refresh tokens that detect theft</b></summary>

Refresh tokens are opaque 256-bit random values; only their SHA-256 is stored, so a database leak yields nothing usable. Rotation marks the old token as used with an atomic conditional update (exactly one concurrent caller wins). Presenting an already-used token revokes the entire token family. Logout revokes the family and blacklists the access token's `jti` in Redis with a TTL equal to its remaining lifetime. If Redis cannot answer the blacklist check, the request is rejected with `503` (fail closed).
</details>

<details>
<summary><b>Cache invalidation without scanning</b></summary>

Event list cache keys embed a version number (`events:list:{version}:{hash}`). Any event write increments the counter, which invalidates every list entry in O(1); orphaned keys expire by TTL. No `KEYS` or `SCAN` calls as the keyspace grows.
</details>

<details>
<summary><b>Side effects that cannot break a booking</b></summary>

Domain events (`booking.confirmed`, `booking.cancelled`, `event.cancelled`, `audit.log`) are emitted only after the transaction commits. Listeners are async and swallow their own errors, so email, ticket, reminder, socket and audit failures never fail a committed booking. The upgrade path (a transactional outbox) is documented as a trade-off.
</details>

<details>
<summary><b>Background jobs built for at-least-once delivery</b></summary>

Job ids are deterministic (`email-{template}-{bookingId}`, `reminder-{bookingId}`), so duplicate adds are no-ops and a reminder can be removed when a booking is cancelled. The 24-hour reminder re-checks the booking and event when it fires, because a delayed job is a promise made in the past. Jobs retry 5 times with exponential backoff and land in a dead-letter queue only after the final failure. Cancelling an event enqueues a job that cancels every confirmed booking in keyset-paged batches, reusing the same locked per-booking transaction.
</details>

<details>
<summary><b>Security defaults</b></summary>

Routes are **protected by default** (`@Public()` opts out), so forgetting a decorator fails safe with 401. `RolesGuard` answers "may this kind of user call this?" while services check ownership ("is this *your* event?"). Uploads are validated by magic bytes, never by client MIME type or filename. Helmet's CSP allows no inline scripts. Rate limiting is Redis-backed so it holds across instances, and it fails open because it is a protective layer rather than a security boundary.
</details>

## Getting Started

### Prerequisites

- Node.js 22+ (see `.nvmrc`)
- Docker and Docker Compose

### Option A: local development with hot reload

```bash
git clone https://github.com/Sumit-144/event-ticketing.git
cd event-ticketing

npm install

cp .env.example .env
# Edit .env: set POSTGRES_PASSWORD, make the password inside DATABASE_URL match it,
# and replace JWT_ACCESS_SECRET (generate one with the command in .env.example)

docker compose up -d postgres redis   # start the databases

npx prisma generate                   # required after clone (client is git-ignored)
npx prisma migrate deploy             # apply migrations

npm run start:dev
```

### Option B: the full stack in Docker

```bash
cp .env.example .env                  # edit as above
docker compose up -d --build

# Apply migrations from your machine (Postgres is published on 127.0.0.1):
npx prisma migrate deploy
```

> Run either the host app or the container app, never both (they share port 3000).

Once running:

| URL | What |
|---|---|
| http://localhost:3000/docs | Swagger UI (disabled in production unless `SWAGGER_ENABLED=true`) |
| http://localhost:3000/api/health | Health check (database, Redis, uptime) |
| http://localhost:3000/socket-demo.html | Live seat-update demo page |

## Environment Variables

All variables are validated with Joi on startup. See [`.env.example`](.env.example) for the full list.

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | Secret used to sign access tokens |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | Token lifetimes (default `15m` / `7d`) |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` | Redis connection |
| `THROTTLE_TTL` / `THROTTLE_LIMIT` | Global rate limit window (ms) and request cap |
| `BCRYPT_SALT_ROUNDS` | bcrypt cost, 10 to 15 |
| `UPLOAD_DEST` / `MAX_FILE_SIZE_MB` | Banner upload folder and size cap |
| `CORS_ORIGIN` | Comma-separated allowlist of origins (`*` is rejected) |
| `SWAGGER_ENABLED` | Serve Swagger UI at `/docs` |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` / `POSTGRES_PORT` | Used by Docker Compose; must match `DATABASE_URL` |

> Refresh tokens are opaque random values, so there is no refresh secret to configure.

## API Overview

All routes are prefixed with `/api/v1` (URI versioning). Every response uses one envelope:

```json
{ "success": true, "data": {}, "message": "OK", "meta": {} }
```

Errors return `{ "success": false, "statusCode": 409, "message": "..." }`. The complete, always-current contract is in Swagger at `/docs`.

| Area | Routes | Access |
|---|---|---|
| **Auth** | `POST /auth/register` · `login` · `refresh` · `logout` | Public (logout: authenticated) |
| **Users** | `GET /users/me` · `PATCH /users/me` · `GET /users` | Authenticated · Admin for the list |
| **Events** | `GET /events` · `GET /events/:id` | Public, cached, filterable, non-draft only |
| | `GET /events/mine` · `GET /events/mine/:id` | Organizer / Admin, uncached, includes drafts |
| | `POST /events` · `PATCH /events/:id` · `DELETE /events/:id` | Organizer (own events) / Admin |
| | `POST /events/:id/publish` · `cancel` · `banner` | Organizer (own events) / Admin |
| **Ticket tiers** | `GET` · `POST` · `PATCH /events/:id/tiers` | Read public; writes Organizer / Admin |
| **Categories** | `GET /categories` · `POST` · `PATCH` · `DELETE` | Read public; writes Admin |
| **Bookings** | `POST /bookings` · `GET /bookings/me` · `GET /bookings/:id` · `PATCH /bookings/:id/cancel` | Attendee (own bookings) / Admin |
| **Health** | `GET /api/health` (version-neutral) | Public |

**Roles:** `ADMIN` (full access), `ORGANIZER` (manages only their own events), `ATTENDEE` (manages only their own bookings).

**Rate limits (per IP, per route):** 100 requests/min by default; `register` 3, `login` 5, `refresh` 10 per minute.

## Real-Time Demo

The WebSocket gateway lives on the `notifications` namespace. The JWT is validated during the handshake (global HTTP guards do not run on gateways, so the gateway authenticates itself).

| Direction | Events |
|---|---|
| Server → client | `seats_updated` · `booking_confirmed` · `organizer_alert` · `auth_error` |
| Client → server | `join_event` · `leave_event` (`{ eventId }`) |

Open `/socket-demo.html`, paste an access token from `POST /auth/login`, join an event room, then create a booking from Swagger in another tab to watch the seat count update live.

## Testing

```bash
npm test                    # 132 unit tests across 9 suites
npm run test:integration    # race-condition tests against real PostgreSQL
npm run lint
```

| Layer | What it proves |
|---|---|
| **Unit** | Service logic with mocked repositories, guards in isolation, DTO validation boundaries, Joi config validation |
| **Architecture** | Rules that *discover* controllers, listeners and processors from Nest metadata, so new code is covered by default. A route becoming public requires a reviewed snapshot change. |
| **Integration** | Against real PostgreSQL: no oversell under concurrent bookings, cancel races (one 200, one 409), event delete vs. in-flight booking, and the `CHECK` constraint backstop. Every locking test was proven to fail once by removing the lock it guards. |

Integration tests need a dedicated database (the helper refuses any database whose name does not contain `test`):

```bash
TEST_DATABASE_URL="postgresql://postgres:<password>@localhost:5433/event_ticketing_test" \
  npm run test:integration
```

CI runs build, type-check, unit tests and the integration suite on every pull request using PostgreSQL and Redis service containers.

## Project Structure

```
src/
├── config/         Typed env config with Joi validation
├── prisma/         Database connection lifecycle
├── redis/          Redis client wrapper (cache, blacklist)
├── cache/          Event list/detail cache and seat counter
├── common/         Guards, interceptors, filters, decorators, pipes, domain events
├── auth/           JWT, refresh rotation, logout blacklist
├── users/          Profile management
├── categories/     Event categories (admin managed)
├── events/         Event CRUD, tiers, publish/cancel, banner upload route
├── upload/         Storage and Multer config for banners
├── bookings/       Atomic booking and cancellation
├── queue/          BullMQ producers, processors, listeners, maintenance scheduler
├── notifications/  WebSocket gateway and socket.io adapter
├── audit/          Audit log written from domain events
├── throttler/      Redis-backed rate limiting
├── health/         Terminus health indicators
└── architecture/   Architecture rules as tests
prisma/             Schema and migrations
test/integration/   Real-PostgreSQL concurrency tests
```

**Data model:** 8 models (`User`, `RefreshToken`, `Category`, `Event`, `EventCategory`, `TicketTier`, `Booking`, `AuditLog`) and 3 enums, with soft deletes on users, events and bookings and indexes on the common query paths.

## Known Limitations and Roadmap

Deliberate trade-offs, stated openly:

- **Single instance today.** Workers run inside the API process and there is no socket.io Redis adapter; the next steps are a separate worker process and the adapter.
- **Post-commit side effects are best-effort.** A crash between commit and enqueue can lose an email or audit row. A transactional outbox is the planned upgrade.
- **Local-disk banner storage.** S3 is the natural next step. In Docker, banner uploads need a named volume for the non-root user (planned).
- **Email and ticket processors are mocks** (Nodemailer-ready).
- **Planned:** reminder rescheduling when an event's start date changes, dead-letter replay tooling, HTTP-level end-to-end tests.

## Author

**Sumit**, Software developer.
GitHub: [@Sumit-144](https://github.com/Sumit-144)

## License

MIT
