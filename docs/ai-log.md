# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

### Prompt 2:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** Build an in-memory REST API with repository and service layers, mock payment, event search, booking, payment, cancellation, examples, and real-server tests.
- **What came back:** Added async memory storage, injected services and payment gateway, HTTP routes, curl examples, and end-to-end API coverage.
- **What was wrong (or "nothing"):** The route list omitted unpublishing even though Build 4 carries S04 through the API. Added the unpublish endpoint and verified that it removes the event from public search.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** Add the SQLite schema and connection, a SQLite repository, seed and oversell scripts, and a real-server race test with 50 concurrent booking attempts.
- **What came back:** Added the schema and prepared-statement repository, sample seed data, an oversell demonstration, and tests for the persistence layer.
- **What was wrong (or "nothing"):** A database CHECK on sold seats did not prevent a lost update: racing requests could all create bookings while writing the same final sold count. The demo therefore counts booking rows, not just the sold value. Foreign keys also required `PRAGMA foreign_keys = ON` for each connection, and tests needed a bare user row until signup was added.
- **Rules I was unsure about:** Whether to create users before authentication existed; kept the table so foreign keys could be enforced.

### Prompt 2: fix the oversell race
- **What I asked:** Reserve seats with one atomic UPDATE, check the changed-row count, and test the behavior under concurrent requests.
- **What came back:** Both repositories now reserve and release seats atomically, and the oversell test verifies that exactly one request gets the final seat.
- **What was wrong (or "nothing"):** If booking creation failed after reserving a seat, that seat could remain held; the service now releases it on failure. A later build also needed atomic state changes for refunds and cancellations.

## Build 8

### Prompt 1: Build 8 prompt (docs/build-8.md)
- **What I asked:** Add controllable time, refund tiers, once-only paid cancellation, FIFO waitlist offers, expiry maintenance, UI actions, and boundary tests.
- **What came back:** Added the refund policy, cancellable booking holds, persisted waitlist offers, attendee endpoints and UI, scheduled maintenance, and tests for the specified boundaries and expiry cases.
- **What was wrong (or "nothing"):** The first waitlist implementation used random IDs to break timestamp ties, which could violate FIFO; ordering now preserves insertion order. Expired holds also needed a persisted expiry marker so payment can return `BOOKING_EXPIRED` while the booking remains `cancelled`.

## Build 9

### Prompt 1: Build 9 prompt (docs/build-9.md)
- **What I asked:** Add signed QR tickets, staff-only check-in, atomic duplicate prevention, security headers, IP rate limits, CI, security documentation, and tests.
- **What came back:** Added separate HMAC ticket tokens, one-statement check-in updates, paid-ticket QR rendering, staff check-in UI, request protections, CI, and focused tests.
- **What was wrong (or "nothing"):** The requested `public/js/qr.js` vendor file was missing, so a dependency-free local QR encoder was added. Staff/event assignments also do not exist; following clarification, check-in requires an event ID and verifies it against the booking, but does not enforce assignments.
