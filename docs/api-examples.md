# API examples

The server listens on port `3000` by default. These examples use shell variables for ids returned by earlier requests. Until Build 7, identify the caller with `x-user-id`.

## Create an event

```bash
curl -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' \
  -H 'x-user-id: organizer-1' \
  -d '{"title":"Lagos Concert","city":"Lagos","venue":"Civic Hall","startsAt":"2026-12-05T17:00:00Z"}'
```

Set `EVENT_ID` to the returned event `id`.

## Add a ticket tier

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/tiers" \
  -H 'content-type: application/json' \
  -H 'x-user-id: organizer-1' \
  -d '{"name":"General","priceCents":12500,"capacity":100}'
```

Set `TIER_ID` to the returned tier `id`.

## Publish an event

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/publish" \
  -H 'x-user-id: organizer-1'
```

## Search published events

```bash
curl 'http://localhost:3000/api/events?q=concert&city=lagos&from=2026-12-01&to=2026-12-05&maxPriceCents=15000&onlyAvailable=true&sort=price'
```

Sort options are `date`, `price` and `availability`.

## Book tickets

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' \
  -H 'x-user-id: attendee-1' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Set `BOOKING_REFERENCE` to the returned booking `reference`.

## Pay for a booking

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/pay" \
  -H 'content-type: application/json' \
  -H 'x-user-id: attendee-1' \
  -d '{"decline":false}'
```

Set `decline` to `true` to simulate a declined payment. The mock gateway receives no card data.

## Cancel an unpaid booking

```bash
curl -X POST "http://localhost:3000/api/bookings/$BOOKING_REFERENCE/cancel" \
  -H 'x-user-id: attendee-1'
```

## Unpublish an event

```bash
curl -X POST "http://localhost:3000/api/events/$EVENT_ID/unpublish" \
  -H 'x-user-id: organizer-1'
```