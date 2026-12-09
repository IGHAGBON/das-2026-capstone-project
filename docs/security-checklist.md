# Security checklist

- [ ] Keep `JWT_SECRET` and `TICKET_TOKEN_SECRET` private, at least 32 characters, and different. `.env` files are Git-ignored; `.env.example` contains placeholders only.
- [ ] Ticket tokens contain only the booking reference and issue time, signed with HMAC-SHA256 and compared in constant time.
- [ ] QR codes are returned only with the authenticated attendee's paid bookings. Check-in verifies the signature, event ID, and paid state.
- [ ] Staff role is required for check-in. The current build checks event ID but does not maintain staff-to-event assignments.
- [ ] One conditional database `UPDATE` admits a paid ticket once; repeated scans receive the original check-in time. Cancelled and refunded bookings cannot be admitted.
- [ ] Login and check-in requests are rate-limited per socket IP; do not trust unvalidated forwarded-IP headers.
- [ ] Responses set a same-origin Content-Security-Policy with no inline scripts, `X-Content-Type-Options: nosniff`, and a strict `Referrer-Policy`.
- [ ] CI runs `npm test` on every push and pull request. Never commit real secrets or personal data in a QR code.
