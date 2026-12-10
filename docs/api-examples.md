# API examples

The server listens on port `3000` by default. Set `JWT_SECRET` to a private,
random value of at least 32 characters before starting the server. These
examples use Bash and `curl`; copy each returned token into the matching shell
variable before making authenticated requests.

## Create an organizer account

```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"name":"Demo Organizer","email":"organizer@example.test","password":"change-this-password","role":"organizer"}'
```

Copy the response `token`:

```bash
ORGANIZER_TOKEN='paste-organizer-token-here'
```

To obtain a new token later, log in with the same credentials:

```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"organizer@example.test","password":"change-this-password"}'
```

## Check the signed-in account

```bash
curl http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

## Create an event

```bash
curl -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"title":"Lagos Concert","city":"Lagos","venue":"Civic Hall","startsAt":"2027-12-05T17:00:00Z"}'
```

Set `EVENT_ID` to the returned event `id`.

## Add a ticket tier

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":12500,"capacity":100}'
```

Set `TIER_ID` to the returned tier `id`.

## Publish an event

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

## Search published events

```bash
curl 'http://localhost:3000/api/events?q=concert&city=lagos&from=2027-12-01&to=2027-12-05&maxPriceCents=15000&onlyAvailable=true&sort=price'
```

Sort options are `date`, `price` and `availability`.
Add `limit=20&offset=0` to receive a paginated `{ events, total, limit, offset }` response.

## Create an attendee account

```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"name":"Demo Attendee","email":"attendee@example.test","password":"change-this-password","role":"attendee"}'
```

Copy the response `token`:

```bash
ATTENDEE_TOKEN='paste-attendee-token-here'
```

## Book tickets

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Set `BOOKING_REFERENCE` to the returned booking `reference`.

## List your bookings

```bash
curl http://localhost:3000/api/bookings \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

The response contains a `bookings` array. Each paid booking includes a signed
`ticketToken`; its payload contains only the booking reference and issue time.

## Pay for a booking

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/pay" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"decline":false}'
```

Set `decline` to `true` to simulate a declined payment. The mock gateway
receives no card data.

## Preview a cancellation refund

```bash
curl "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/refund" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

The response contains `refundAmountCents`. Paid bookings receive 100% at least
7 days before the event, 50% at least 2 days before, and 0% closer to the event.

## Cancel a booking

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/cancel" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

## Join a sold-out waitlist

`TIER_ID` must be sold out for this request to succeed.

```bash
curl -X POST http://localhost:3000/api/waitlist \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

The response contains the waitlist entry `id`. `GET /api/waitlist` lists your
queued entries and any active offers.

## Accept a waitlist offer

Set `WAITLIST_ENTRY_ID` to an offered entry's `id`:

```bash
curl -X POST "http://localhost:3000/api/waitlist/$WAITLIST_ENTRY_ID/accept" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

Accepting creates a pending booking; complete payment before its booking hold expires.
Booking holds and waitlist offers each last 10 minutes.

## Staff check-in

Create a staff account and copy its token as `STAFF_TOKEN`. Use the `eventId`
and `ticketToken` from the attendee's paid booking:

```bash
curl -X POST http://localhost:3000/api/checkin \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $STAFF_TOKEN" \
  -d "{\"eventId\":\"$EVENT_ID\",\"code\":\"paste-ticket-token-here\"}"
```

The first valid scan checks the ticket in. A later scan is rejected as a
duplicate and includes the original `firstUsedAt` timestamp.

## Unpublish an event

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

Only the organizer who created an event can change it. Attendees can only
read or cancel their own bookings. Missing or invalid bearer tokens return
`UNAUTHENTICATED`; a different attendee's booking is reported as `NOT_FOUND`.
