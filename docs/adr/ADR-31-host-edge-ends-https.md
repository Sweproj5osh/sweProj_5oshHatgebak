# ADR-31: The server is hosted on Railway, whose edge ends HTTPS

**Status:** Proposed · **Date:** 2026-12-01 · **Proposed by:** Lino (Teammate A, the scrum master), for the team to accept (ADR-24)

## Context
The team wants the server reachable from phones on the internet. ADR-11 left the server host undecided, and the rules
(§3) allow a provider only after its free tier is verified on the vendor's own page.

Railway is the candidate. Its pricing page (read 2026-12-01) offers a Free plan at "$0/month with $1 of monthly usage
credits. No credit card required", with at most 1 vCPU and 0.5 GB of memory per service and one project of up to three
services, and a Trial of "$5 one-time credit (30 days)", also without a credit card. Resources cost $10 per GB of memory
per month and $20 per virtual processor (vCPU) per month.

Railway's public web address (`https://<name>.up.railway.app`, port 443) ends HTTPS at Railway's edge with Railway's
own certificate, then forwards plain HTTP to the service over Railway's encrypted private network. The edge overwrites
`X-Forwarded-Proto` (set to `https`) and `X-Real-IP` on every request it forwards. ADR-22 lets the server listen only
with `node:https`, so the server as it stood could not sit behind that edge.

## Decision
1. **The server host is Railway**, on the Trial and then the Free plan, with Railway's PostgreSQL service (ADR-21).
2. **On the host, HTTPS ends at Railway's edge.** With `TLS_ENDS_AT_HOST_EDGE=true` the server listens with
   `node:http` instead of `node:https` and does not read `TLS_CERT_PATH` or `TLS_KEY_PATH`
   (`createHostEdgeServer` in `src/server/http/server.ts`). It serves only requests carrying
   `X-Forwarded-Proto: https` and `X-Real-IP`, which the edge sets; any other request is refused with 403 before the
   pipeline. Every other environment keeps ADR-22 unchanged: without the variable, HTTPS only.
3. **Behind the edge, the client's address is the edge's `X-Real-IP`**, not the socket's. Without it every caller
   would share the edge's address, and the sign-in rate limit per address (ADR-15) would lock everyone out together.
4. **The server connects as a login role that is a member of `sayes_application` and nothing more**
   (`docs/setup/database.md`); migrations run before each deployment with the database owner's connection string.

## Alternatives rejected
- **Railway's TCP proxy, so the server keeps ending HTTPS itself:** the address gets a generated port instead of 443,
  and phones trust the server only with a certificate from a public authority for a domain the team owns; a domain is
  usually not free (§3), and the team would renew the certificate every 90 days.
- **No host until later:** the team wants the server reachable now.

## Consequences
- Easier: phones reach a normal `https://` address with a certificate they already trust; nothing to renew.
- Harder: traffic is decrypted at Railway's edge, so Railway is trusted with it, and the hop from the edge to the
  server is protected by Railway's private network, not by our certificate. Requests over Railway's private network
  that skip the edge are refused (decision 2).
- Cost risk: a server and a database running all month likely use more than the Free plan's $1 credit. The Trial
  covers the first 30 days; after that the team watches Railway's usage page and decides again before paying, since
  paying needs a credit card (§3).
- `docs/setup/deploy.md` gives the deployment steps; `.env.example` names `TLS_ENDS_AT_HOST_EDGE`.

## Related
Amends ADR-11 (the server host is chosen) and ADR-22 (no plain-HTTP listener, except behind this edge). ADR-10 and
ADR-21 (the application's database role), ADR-15 (the sign-in rate limit per address), ADR-24 (the team decides).
