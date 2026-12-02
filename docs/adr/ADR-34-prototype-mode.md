# ADR-34: Prototype mode, for development and presentations only

**Status:** Proposed · **Date:** 2026-12-02 · **Proposed by:** Lino (Teammate A, the scrum master), for the team to accept (ADR-24)

## Context
The team presents the system as a prototype on a phone simulator. Nothing outside the computer may be needed for that,
and today three things stop it:

- **The one-time code.** The local server keeps each code in its own memory and sends no text message, so nobody can
  type it.
- **The first Chair.** The Chair needs a password to sign in, and only a signed-in person can set one, so a fresh
  server has no way into the committee screens.
- **The printed codes.** Opening and closing a ticket, clocking in and out, and the attendant's assisted tickets need the
  signed QR code printed at a site, which nobody has on a simulator. The sign-in rate limits (5 attempts per phone, 30
  per address, in 10 minutes) also stop a presenter who signs in as several roles from one simulator.

Payments, text messages, notifications and photos already run on local stand-ins, so nothing else reaches outside.

## Decision
One switch, `PROTOTYPE_MODE=true` in `.env`, read once at start-up (`src/server/composition/prototype-mode.ts`).
While it is on:

1. Any one-time code passes, the empty one too, for a phone that asked for a code (`sign-in-service.ts`).
2. A committee member with no password yet signs in without one; a password that is set is still checked.
3. Any typed text counts as the entry, exit or site code of the site the action expects (`site-codes-service.ts`).
4. The public sign-in operations' rate limits are lifted; every other limit still counts (`rate-limits.ts`).
5. A web page on this computer (an `http` or `https` origin on `localhost` or `127.0.0.1`, any port) may call the
   server from its own port: the server answers the browser's `OPTIONS` question and names that origin on its answers
   (`server.ts`), so the committee's development web page works. Any other origin gets no such answer.

Everything else is unchanged. Every write still goes through the entry point with its audit entry, every permission is
still checked, and the hash chain still verifies.

The server refuses `PROTOTYPE_MODE=true`, and does not start, behind a host edge (`TLS_ENDS_AT_HOST_EDGE=true`,
ADR-31) or with `NODE_ENV=production`, so a deployed server can never run in prototype mode. Off, or absent, the
server behaves exactly as before.

`npm run seed:prototype` (`demo/seed-prototype.ts`) fills a prototype server through its own entry point, as the first
Chair: a district, a zone, three downtown Cairo sites with opening hours and prices, a licensed attendant and an inspector.

In the app, a development build sends an empty code to the server when the phone step reached it; the offline driver
preview opens only when the server could not be reached.

## Alternatives rejected
- **Printing the code in the server's terminal:** the presenter asked for an empty code to pass, and printed codes would
  still leave the Chair's password and the QR codes unsolved.
- **Writing the prototype data straight into the database:** it would skip the audit log and the rules; the seed uses
  the same entry point the app does.
- **A second, fake server for presentations:** two servers would drift apart, and the presentation would not show
  the real one.

## Consequences
- The committee's web page also needs the browser to trust the local authority ([HTTPS](../setup/https.md),
  "Browsers"); the simulator trusts it separately.
- A presentation needs only `.env`, `npm start`, `npm run seed:prototype` and the simulator
  ([the app guide](../setup/mobile-app.md), "Present the prototype").
- Anyone running a server with the switch on can sign in as any registered phone. The start-up guard keeps it off
  hosted servers; a local server with the switch on must never hold real people's data.
- The first-Chair password gap remains for real servers: the team still has to decide how the first Chair sets a
  password (an open question in `docs/team/QUESTIONS.md`).

## Related
ADR-15 (public sign-in), ADR-21 (PostgreSQL only), ADR-24 (the team decides), ADR-31 (host edge), ADR-33 (the app's
design kit).
