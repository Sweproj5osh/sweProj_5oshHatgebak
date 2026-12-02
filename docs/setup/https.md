# HTTPS

The server answers over HTTPS only (ADR-22): `src/server/main.ts` reads the certificate and its private key from the
PEM files named by `TLS_CERT_PATH` and `TLS_KEY_PATH`, and stops start-up with the variable's name when either is
missing or unreadable. There is no plain-HTTP listener and no redirect.

## Locally
Make a small local certificate authority and a `localhost` certificate signed by it, once (developer tools, not
project dependencies). iOS accepts a server certificate only with the server-authentication usage
(`extendedKeyUsage=serverAuth`) and a lifetime of 825 days or fewer, so a bare self-signed certificate is refused there:

```bash
mkdir -p ~/.sayes-tls && cd ~/.sayes-tls
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 825 \
  -subj "/CN=5osh Hatgebak local development authority" \
  -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign \
  -keyout ca-key.pem -out ca.pem
openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -subj /CN=localhost -keyout key.pem -out server.csr
printf 'subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature\nbasicConstraints=critical,CA:FALSE\n' > server.ext
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 365 -extfile server.ext -out cert.pem
rm server.csr server.ext
```

Then set `TLS_CERT_PATH` and `TLS_KEY_PATH` in `.env` to the full paths (`/Users/<you>/.sayes-tls/cert.pem` and
`/Users/<you>/.sayes-tls/key.pem`; a `.env` file does not expand `~`), run `npm start`, which reads `.env` when the file
exists, and check with `curl --cacert ~/.sayes-tls/ca.pem https://localhost:3000/audit-log` (401 without a token). A tool
such as `mkcert` works too and installs its own local authority, which browsers then trust.

Browsers: Chrome and Safari on the Mac use the macOS keychain, which must mark the authority as trusted (being in the
keychain is not enough). Run `security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db
~/.sayes-tls/ca.pem` once (macOS asks for your password), quit and reopen the browser, and check that
`https://localhost:3000/audit-log` shows `{"error":"missing token"}` with no warning. The committee's development web
page (`npm run web --workspace @5osh-hatgebak/mobile`) runs on its own port, so the server answers it across origins only
in prototype mode (ADR-34).

Phones: trust the authority, not the server certificate. The booted iOS simulator trusts it after
`xcrun simctl keychain booted add-root-cert ~/.sayes-tls/ca.pem` (once per simulator); simulator Safari then shows
`{"error":"missing token"}` at `https://localhost:3000/audit-log` with no warning. The certificate names only
`localhost` and `127.0.0.1`, so an Android emulator (which reaches the computer at `10.0.2.2`) or a physical phone
(which reaches it at the computer's network address) needs a certificate naming that address and the authority
installed on the device; the deployed server (`deploy.md`) needs neither. Never switch certificate checks off in the
app.

## In tests and continuous integration
Almost every test calls the pipeline in-process, without a socket. The HTTPS adapter test makes a throwaway
certificate with `openssl` (`src/server/test-support/throwaway-certificate.ts`) and trusts exactly that certificate
(`src/server/test-support/https-fetch.ts`). Nothing secret is stored in the repository.

## In production
The host proposed in ADR-31 ends HTTPS at its edge and forwards to the server over its encrypted private network. There
the server runs with `TLS_ENDS_AT_HOST_EDGE=true`: it listens on plain HTTP, needs no certificate files, and serves only
requests carrying the edge's `X-Forwarded-Proto: https` and `X-Real-IP` headers (anything else gets 403). The client's
address for the sign-in rate limit is the edge's `X-Real-IP`. Everywhere else, without that variable, the server holds
its own certificate and answers HTTPS only. Deployment steps: `deploy.md`.
