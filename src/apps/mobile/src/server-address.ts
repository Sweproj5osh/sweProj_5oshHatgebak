/**
 * The Hypertext Transfer Protocol Secure (HTTPS) address of the entry point (Architecture Decision Record 22).
 * When the committee browser build is served over HTTPS from the server's own origin (Architecture Decision Record 35),
 * it calls that same origin without cross-origin permission or a build-time address. Native builds and the plain-HTTP
 * development web server read `EXPO_PUBLIC_API_URL` instead (see `docs/setup/mobile-app.md`).
 */
export function serverAddress(): string | undefined {
  if (typeof globalThis.location === 'object' && globalThis.location !== null && globalThis.location.protocol === 'https:') {
    return globalThis.location.origin;
  }
  const address = process.env.EXPO_PUBLIC_API_URL;
  return address === undefined || address === '' ? undefined : address;
}
