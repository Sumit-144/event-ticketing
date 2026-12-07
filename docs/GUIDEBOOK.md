# Event Ticketing API: Hands-On Guidebook

A step-by-step walkthrough to see every feature of the app working, using Swagger. For anyone seeing the app for the first time, no prior knowledge needed.

## How to use this guide

Follow the parts in order. Each part builds on the one before it. Every step has three pieces:

- **What this does**: the plain-language meaning of the request.
- **Do**: what to click or send.
- **You should see**: the expected result.

Good to know before you start:

- Swagger UI lives at http://localhost:3000/docs. Click an endpoint, press **Try it out**, edit the body, press **Execute**.
- Swagger pre-fills an **Example Value** for every request body. It is the source of truth for exact field names. This guide tells you which values to put in.
- Events need a start date in the future. The examples use 2027 dates.
- The cast: **Admin** (sets up categories), **Organizer** (creates events), **Attendee** (buys tickets). Keep a scratch note for each person's tokens and for the ids you collect (category, event, tiers, bookings).

## Part 0: Start the app

**What this does:** starts the database and cache, then the API.

```bash
docker compose up -d postgres redis
npm run start:dev
```

**You should see:** the app boots without errors. Keep this terminal visible, because later parts ask you to read its logs.

## Part 1: Health check

**What this does:** asks the app if it can reach its database and Redis.

**Do:** open http://localhost:3000/api/health in a browser.

**You should see:** a success response showing the database and Redis as up. If either were down, you would get a 503.

## Part 2: Create three people

Everyone who registers starts as an **Attendee**. We will promote two of them directly in the database, which is also how you would bootstrap the first admin in a real system.

### 2.1 Register three users

**What this does:** creates accounts. The register body has an optional `role` field. It accepts `ATTENDEE` (the default) or `ORGANIZER`. `ADMIN` can never be chosen at registration, on purpose.

**Do:** `POST /auth/register` three times. Use any names and a password of 8 to 72 characters, such as `Passw0rd!123`.

| Email | role to send |
|---|---|
| admin@example.com | leave it out (it will be promoted in 2.2) |
| organizer@example.com | `ORGANIZER` |
| attendee@example.com | `ATTENDEE`, or leave it out |

**You should see:** 201 each time. Registration is limited to 3 per minute, so do not register a fourth account within the same minute (you would get 429).

### 2.2 Promote the admin

**What this does:** gives the first account the ADMIN role. This has to be done in the database, because the API never lets anyone make themselves an admin. It is also how you would bootstrap the first admin in a real system.

```bash
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
UPDATE "User" SET role = 'ADMIN' WHERE email = 'admin@example.com';
SQL
```

**You should see:** `UPDATE 1`.

### 2.3 Log in as each person

**What this does:** exchanges email and password for two tokens: a short-lived **access token** (15 minutes, proves who you are on every request) and a long-lived **refresh token** (7 days, only used to get new access tokens).

**Do:** `POST /auth/login` for each account and save both tokens per person. Log the admin in *after* the promotion in 2.2: the role is stored inside the access token, so a role change only shows up in a newly issued token.

**You should see:** 200 with an access token and a refresh token.

### 2.4 Tell Swagger who you are

**Do:** click **Authorize** (top right of Swagger), paste only the access token (without the word Bearer), click **Authorize**, then **Close**. To switch person, click Authorize again, press **Logout**, and paste the other token. After 15 minutes the token expires; log in again or use Part 3.

### 2.5 Check your identity

**What this does:** `GET /users/me` returns your own profile. `GET /users` lists everyone.

**You should see:** as Admin, your role shows ADMIN and the list works. As Attendee, `GET /users` gives 403 (admins only).

## Part 3: Sessions and tokens

### 3.1 Refresh

**What this does:** swaps your refresh token for a brand-new pair of tokens. Each refresh token works exactly once.

**Do:** `POST /auth/refresh` with the attendee's refresh token. Save the new pair, and also keep the old refresh token for the next step.

**You should see:** 200 with new tokens.

### 3.2 Reuse detection

**What this does:** shows the theft protection. Sending a refresh token a second time looks like someone copied it, so the app cancels that whole login session.

**Do:** send the OLD refresh token from 3.1 again. Then send the NEW one.

**You should see:** 401 for the old one, and 401 for the new one too. Log in again as the attendee afterwards.

### 3.3 Logout

**What this does:** ends your session and blocks your access token immediately, even though it has not expired yet.

**Do:** log in as the attendee, authorize in Swagger, then call `POST /auth/logout` (fill the body from Swagger's example). Now call `GET /users/me` with the same token.

**You should see:** logout succeeds, then `GET /users/me` returns 401. Optional peek at the blocklist:

```bash
docker compose exec -T redis redis-cli --scan --pattern 'auth:blacklist:*'
```

Log in as the attendee again before moving on.

## Part 4: The organizer creates an event

### 4.1 Create a category (Admin)

**What this does:** categories group events (Music, Tech, and so on). Only admins can write them.

**Do:** authorize as Admin and `POST /categories` with name `Music`. Then, as Organizer, try the same request.

**You should see:** 201 for the admin, 403 for the organizer.

### 4.2 List categories

**Do:** `GET /categories` and copy the Music category id.

**You should see:** the list. This route is public, so it works with no token at all.

### 4.3 Create the event (Organizer)

**What this does:** creates a new event in **DRAFT** state, visible only to its owner.

**Do:** authorize as Organizer and `POST /events` with: title `Rock Night 2027`, a description, venue `Phoenix Arena`, city `Mumbai`, startDate `2027-03-15T18:00:00.000Z`, endDate `2027-03-15T22:00:00.000Z`, and the Music category id (use the field name Swagger shows).

**You should see:** 201, status DRAFT. Copy the event id.

### 4.4 Add ticket tiers

**What this does:** a tier is a ticket type with its own price and number of seats.

**Do:** `POST /events/{id}/tiers` twice:

- General: price 500, totalSeats 100
- VIP: price 2000, totalSeats 5 (small on purpose, for the sold-out test later)

**You should see:** 201 each. Copy both tier ids.

### 4.5 Upload a banner

**What this does:** attaches a poster image to the event.

**Do:** `POST /events/{id}/banner` with a PNG or JPG under 5 MB. Then try a text file renamed to `.png`.

**You should see:** the real image gets a `bannerUrl` like `/uploads/events/<uuid>.png`; open `http://localhost:3000` plus that path to view it. The fake image is rejected, because the app checks the file's actual bytes, not its name.

### 4.6 Drafts are private

**Do:** as Organizer call `GET /events/mine`. Then call `GET /events` (the public list).

**You should see:** the draft appears in `mine` but not in the public list.

### 4.7 Publish

**What this does:** makes the event public and bookable.

**Do:** `POST /events/{id}/publish`, then `GET /events` again.

**You should see:** status PUBLISHED, and the event now appears in the public list.

## Part 5: Browse as the public

### 5.1 The public list

**What this does:** anyone can browse published events. The first call reads the database and saves the answer in Redis; later identical calls are served from Redis.

**Do:** click Authorize, press Logout, then call `GET /events` twice. Compare the response time (in ms) in the terminal log lines.

**You should see:** the second call is usually faster.

### 5.2 Filters

**Do:** try the filter fields Swagger shows on `GET /events`: city (`Mumbai`), search (`rock`), category, date range, page and limit.

**You should see:** the list narrows to matching events, with paging information in `meta`.

### 5.3 Event details and cache refresh

**Do:** call `GET /events/{id}` to see the event with its tiers. Then, as Organizer, `PATCH /events/{id}` to change the title, and fetch the public list again.

**You should see:** the new title appears right away. Any change clears the saved list, so nobody sees stale data.

## Part 6: The attendee books tickets

### 6.1 Book

**What this does:** reserves seats. Behind the scenes the app locks the ticket tier so two people can never buy the same last seat.

**Do:** authorize as Attendee and `POST /bookings` with the General tier id and quantity 2.

**You should see:** 201, status CONFIRMED, totalAmount 1000, and a unique `ticketCode`. Copy the booking id.

### 6.2 Seats went down

**Do:** `GET /events/{id}`.

**You should see:** the General tier now shows 2 booked seats.

### 6.3 My bookings

**Do:** `GET /bookings/me`, then `GET /bookings/{id}`.

**You should see:** your booking in the list and in detail.

### 6.4 Cancel

**What this does:** cancels the booking and gives the seats back.

**Do:** `PATCH /bookings/{id}/cancel`, then check `GET /events/{id}`. Send the same cancel request again.

**You should see:** status CANCELLED and 0 booked seats again; the second cancel returns 409, because it is already cancelled. Book 2 General seats again, since Parts 7 to 10 need a live booking.

### 6.5 Only attendees book

**Do:** authorize as Organizer (or Admin) and try `POST /bookings`.

**You should see:** 403.

## Part 7: Live updates (WebSocket)

**What this does:** the app pushes news to open browser windows the instant something happens, with no page refresh.

**Do:**

1. Open http://localhost:3000/socket-demo.html in a second window.
2. Paste the attendee's access token, connect, and join the event room using the Rock Night event id. (If the page's labels differ, follow what it shows.)
3. In Swagger, book 1 General ticket as Attendee.

**You should see:** a `seats_updated` message in the demo page, and a `booking_confirmed` message for the attendee. Open a third window with the organizer's token to see an `organizer_alert`. Connecting with a wrong token gives `auth_error` and the connection is closed.

## Part 8: Background jobs

**What this does:** after a booking the API answers immediately. Slower work (emails, ticket receipts, reminders) runs in the background through a queue.

**Do:** make a booking, then look at the terminal. Then cancel it and look again.

**You should see:** log lines for a confirmation email, a ticket receipt and a reminder scheduled for 24 hours before the event (the event is far enough away to qualify). After a cancel you see the reminder removed and a cancellation email. Emails and receipts are mocks, so they are logged instead of sent. Optional peek at the queues in Redis:

```bash
docker compose exec -T redis redis-cli --scan --pattern 'bull:*'
```

## Part 9: Safety nets (things that should fail)

Each row is a request that must be refused. Seeing the refusal is the point.

| Try | You should see | Why |
|---|---|---|
| Book 6 VIP seats (only 5 exist) | 409 | Sold out is a conflict, not a rate limit |
| Book 5 VIP, then 1 more | 409 on the last | Seats are counted exactly |
| Book quantity 0 or 11 | 400 | Allowed range is 1 to 10 |
| Any protected call with no token (Authorize, Logout) | 401 | Routes are protected by default |
| Attendee calls `POST /events` | 403 | Wrong role |
| Add an extra field like `hack: true` to a register body | 400 | Unknown fields are rejected |
| Log in with a wrong password 6 times in a minute | 429 on the 6th | Rate limit: login allows 5 per minute |

Two optional peeks:

**The audit trail** records who did what (there is no HTTP route for it, so read it from the database):

```bash
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT action, "entityType", "createdAt" FROM "AuditLog" ORDER BY "createdAt" DESC LIMIT 10;
SQL
```

**The Redis seat hint** (a fast copy of the available seats; the database always has the final say):

```bash
docker compose exec -T redis redis-cli GET seats:tier:<tierId>
```

## Part 10: Cancel a whole event

**What this does:** cancelling an event automatically cancels every confirmed booking on it, in the background, and releases the seats.

**Do:** make sure the attendee has at least one live booking. As Organizer call `POST /events/{id}/cancel`. Wait a few seconds, then as Attendee call `GET /bookings/me`.

**You should see:** the event is CANCELLED, the attendee's bookings are CANCELLED, the terminal shows cancellation emails, and the demo page receives `seats_updated`.

This ends Rock Night. To keep exploring, create a fresh event (Part 4).

## Part 11: The automated tests

```bash
npm test
npm run test:integration
```

**What this does:** the first runs 132 quick tests with fake data stores. The second runs the real proof: many bookings fired at once against a real PostgreSQL test database, checking that nothing is ever oversold. The integration run needs a database whose name contains `test`:

```bash
TEST_DATABASE_URL="postgresql://postgres:<password>@localhost:5433/event_ticketing_test" npm run test:integration
```

## Cheat sheet

**Hit 429 while testing?** Clear the rate-limit counters:

```bash
docker compose exec -T redis sh -c "redis-cli --scan --pattern 'throttle:*' | xargs -r redis-cli del"
```

**Access token expired?** Log in again, or use `POST /auth/refresh`.

**Start completely fresh?** `docker compose down -v` deletes all data, including users and events.

**Swagger missing?** It is off in production unless `SWAGGER_ENABLED=true` is set.
