# ADR-35: Serve the committee web build from the server's own HTTPS origin

**Status:** Proposed · **Date:** 2026-12-09 · **Proposed by:** Marcelino, for the team to accept (Architecture Decision Record 24)

## Context
The mobile application exports a browser build for the committee dashboard (`npm run bundle:web --workspace @5osh-hatgebak/mobile`, Architecture Decision Record (ADR) 25). Until now, the Hypertext Transfer Protocol Secure (HTTPS) server answered only application programming interface (API) routes, so opening the web build required running Expo's separate development server on another port or hosting the static files on a different origin.

When a browser page calls the API across origins with `content-type: application/json` or `x-request-id`, the browser sends a Cross-Origin Resource Sharing (CORS) preflight `OPTIONS` request first. The hosted server behind the host edge (ADR-31) does not accept prototype mode (ADR-34) and rejects `OPTIONS` with HTTP 400 (`unsupported method OPTIONS`), so the committee web build could not sign in against the hosted server.

## Decision
1. **Serve the exported committee web bundle from the server's HTTP adapter (`src/server/http/static-web.ts` and `src/server/http/server.ts`).** When `src/apps/mobile/dist/web/index.html` exists at start-up, both `createHttpsServer` and `createHostEdgeServer` serve exact static files for `GET` and `HEAD` requests on `/`, `/index.html`, `/favicon.ico`, `/_expo/*` and `/assets/*` directly from that directory, after the host-edge HTTPS check (ADR-31).
2. **Keep the route table non-discoverable and every API rule unchanged.** Any path outside that allowlist, any missing static file, any path-traversal attempt and any non-`GET`/`HEAD` method falls through to the existing request pipeline, so unknown paths still answer 401 without a token and Fitness Function 13 (only sign-in operations are public in the registry) is untouched.
3. **Default the HTTPS browser build to its own origin (`src/apps/mobile/src/server-address.ts`).** When the page itself is loaded over `https:`, `serverAddress()` returns `location.origin`, making every API call same-origin with no CORS preflight. Native builds and the plain-HTTP Expo development server continue to read `EXPO_PUBLIC_API_URL`.
4. **Build the web bundle during deployment (`package.json`).** The root `build` script runs `npm run bundle:web --workspace @5osh-hatgebak/mobile`, so the host's Node.js builder produces `src/apps/mobile/dist/web` automatically before `npm start`.
5. **Answer Cross-Origin Resource Sharing (CORS) preflight requests behind the host edge (`createHostEdgeServer`).** When developers run the local web development server (`npm run web` on `http://localhost:8081`) or host the web client on another HTTPS origin while pointing at the hosted server, `createHostEdgeServer` answers `OPTIONS` with 204 and attaches `Access-Control-Allow-Origin` for `localhost`, `127.0.0.1` and `https://` origins (or only the comma-separated origins named in `ALLOWED_BROWSER_ORIGINS` when set). Requests that bypass the host edge are still refused with 403 first, and every token, live status, rate limit and permission is still enforced by the pipeline.

## Alternatives rejected
- **Allowing plain-HTTP remote origins or wildcard credentials:** plain-HTTP remote origins are refused, and the server uses bearer tokens rather than cookies.
- **Serving every unknown path as `index.html` (single-page fallback):** would return 200 HTML for unknown API paths without a token, breaking the non-discoverable route-table rule (ADR-10, ADR-22).

## Consequences
- Easier: opening the server's HTTPS root address in any browser loads the committee sign-in and dashboard directly on the same origin, locally (`https://localhost:3000`) and on the hosted deployment, with no CORS configuration and no extra hosting service.
- Harder: the deployment build step now runs Expo's web export before starting the server, adding a few seconds to build time.
- Local development with `npm run web` on a separate port continues to work in prototype mode (ADR-34).

## Related
ADR-22 (REST routes and HTTPS), ADR-24 (the team decides), ADR-25 (committee web shell), ADR-31 (host edge ends HTTPS), ADR-34 (prototype mode).
