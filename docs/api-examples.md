# API examples

The server listens on port `3000` by default. Set `JWT_SECRET` to a private,
random value of at least 32 characters before starting the server. These
examples use Bash and `curl`; copy each returned token into the matching shell
variable before making authenticated requests.

## Create an organizer account

```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"organizer@example.test","password":"change-this-password","role":"organizer"}'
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
  -d '{"title":"Lagos Concert","city":"Lagos","venue":"Civic Hall","startsAt":"2026-12-05T17:00:00Z"}'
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
curl 'http://localhost:3000/api/events?q=concert&city=lagos&from=2026-12-01&to=2026-12-05&maxPriceCents=15000&onlyAvailable=true&sort=price'
```

Sort options are `date`, `price` and `availability`.

## Create an attendee account

```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"email":"attendee@example.test","password":"change-this-password","role":"attendee"}'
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

## Pay for a booking

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/pay" \
  -H 'content-type: application/json' \
  -H "Authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"decline":false}'
```

Set `decline` to `true` to simulate a declined payment. The mock gateway
receives no card data.

## Cancel an unpaid booking

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/cancel" \
  -H "Authorization: Bearer $ATTENDEE_TOKEN"
```

## Unpublish an event

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" \
  -H "Authorization: Bearer $ORGANIZER_TOKEN"
```

Only the organizer who created an event can change it. Attendees can only
read or cancel their own bookings. Missing or invalid bearer tokens return
`UNAUTHENTICATED`; a different attendee's booking is reported as `NOT_FOUND`.
