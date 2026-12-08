# Deploy the server

The host is the one proposed in ADR-31. Its edge ends HTTPS, so the deployed server runs with
`TLS_ENDS_AT_HOST_EDGE=true` (`https.md`, "In production"). The host builds the repository with its Node.js builder:
it reads `engines.node` (24), installs every dependency including `tsx`, runs `npm run build` (which exports the
committee web bundle to `src/apps/mobile/dist/web`, Architecture Decision Record 35), and starts with `npm start`.
Opening `https://<domain>/` in a browser serves the committee web application from the same HTTPS origin. Nothing else
needs configuring for the build.

## The variables
Keep the real values in a local `.env.production` (ignored by git like every `.env.*` but `.env.example`) and paste it
into the server service's raw variable editor:

```
TLS_ENDS_AT_HOST_EDGE=true
PORT=8080
TOKEN_SECRET=<64 random hexadecimal characters; not the local one>
SITE_CODE_SECRET=<64 random hexadecimal characters; not the local one>
POSTGRES_OWNER_URL=${{Postgres.DATABASE_URL}}
POSTGRES_URL=postgresql://sayes_server:<password>@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}
```

`openssl rand -hex 32` makes each secret and the password. `${{Postgres.…}}` are the host's references to the
PostgreSQL service named `Postgres`. The server connects as `sayes_server`, a member of `sayes_application` and nothing
more, so it cannot update or delete `audit_log` (ADR-10, `database.md`); only migrations use the owner's
`POSTGRES_OWNER_URL`. Changing `SITE_CODE_SECRET` later invalidates every printed site code.

## First deployment
1. Create a project with a PostgreSQL service named `Postgres`.
2. From the repository root on a laptop, with the PostgreSQL service's public connection string
   (`DATABASE_PUBLIC_URL` on its variables page), apply the migrations and create the server's login role once:
   ```bash
   POSTGRES_URL='<DATABASE_PUBLIC_URL>' npm run db:migrate
   psql '<DATABASE_PUBLIC_URL>' -c "CREATE ROLE sayes_server LOGIN PASSWORD '<password>' IN ROLE sayes_application;"
   ```
3. Add a service from the GitHub repository, paste the variables, and set its pre-deploy command to
   `sh -c 'POSTGRES_URL="$POSTGRES_OWNER_URL" npm run db:migrate'`, so every later deployment applies new migrations
   as the owner before the server starts.
4. Under the service's networking settings, generate a public domain on port 8080.
5. Check: `curl https://<domain>/audit-log` answers 401 `{"error":"missing token"}`. The deploy log shows
   `listening on port 8080 behind the host edge, which ends HTTPS (ADR-31)`.
6. Point the app at it: in `src/apps/mobile/.env`, make `EXPO_PUBLIC_API_URL=https://<domain>` the active line and
   restart Expo (`mobile-app.md`, "Connect sign-in").

To create the first Chair, add `BOOTSTRAP_CHAIR_PHONE` and `BOOTSTRAP_CHAIR_NAME` with real values and redeploy; the
server creates the Chair once and logs `First Chair: created as …`.

## Cost
The Trial lasts 30 days; afterwards the Free plan's $1 monthly credit likely does not cover a server and a database
running all month (ADR-31, "Consequences"). Check the usage page weekly and raise it with the team before the credit
runs out.
