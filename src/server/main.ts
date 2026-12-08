import path from 'node:path';
import { readSiteCodeSecret } from './modules/identity-and-registry/sites-and-areas/index';
import { readTokenSecret } from './http/auth/token';
import { BOOTSTRAP_CHAIR_NAME_VARIABLE, BOOTSTRAP_CHAIR_PHONE_VARIABLE, type BootstrapOutcome } from './composition/bootstrap';
import { openTheDatabase } from './adapters/postgres/connect';
import { composeServer } from './composition/compose-server';
import { prototypeMode } from './composition/prototype-mode';
import { createHostEdgeServer, createHttpsServer, readAllowedBrowserOrigins, readTlsCertificate, tlsEndsAtHostEdge } from './http/server';
import { findBuiltWebBundle } from './http/static-web';

const DEFAULT_PORT = 3000;
const DEFAULT_WEB_BUNDLE_DIRECTORY = path.resolve(import.meta.dirname, '../apps/mobile/dist/web');
/** How often the scheduler looks for due jobs; a job's own calendar decides when it actually runs (ADR-28). */
const SCHEDULER_TICK_MILLISECONDS = 60_000;

const prototype = prototypeMode(process.env);
const edgeEndsTls = tlsEndsAtHostEdge(process.env);
const certificate = edgeEndsTls ? undefined : await readTlsCertificate(process.env);
const database = await openTheDatabase(process.env);
const application = composeServer({
  database,
  tokenSecret: readTokenSecret(process.env),
  siteCodeSecret: readSiteCodeSecret(process.env),
  prototypeMode: prototype,
  onSignInCode: (phone, code) => console.log(`Sign-in one-time code for ${phone}: ${code}`),
});
const port = Number(process.env['PORT'] ?? DEFAULT_PORT);

const bootstrap = await application.bootstrapFirstChair(process.env);
console.log(`First Chair: ${describe(bootstrap)}`);

function describe(outcome: BootstrapOutcome): string {
  switch (outcome.kind) {
    case 'bootstrapped':
      return `created as ${outcome.chairId}`;
    case 'already bootstrapped':
      return 'already exists, nothing done';
    case 'not configured':
      return `not created (set ${BOOTSTRAP_CHAIR_PHONE_VARIABLE} and ${BOOTSTRAP_CHAIR_NAME_VARIABLE} to create one)`;
    case 'refused':
      return `refused: ${outcome.reason}`;
  }
}

setInterval(() => {
  application.runDueJobs().catch((error: unknown) => console.error(`Scheduler tick failed: ${error instanceof Error ? error.message : String(error)}`));
}, SCHEDULER_TICK_MILLISECONDS).unref();

const webBundleDirectory = await findBuiltWebBundle(DEFAULT_WEB_BUNDLE_DIRECTORY);
const allowedBrowserOrigins = readAllowedBrowserOrigins(process.env);
const server =
  certificate === undefined
    ? createHostEdgeServer(application.handle, {
        ...(webBundleDirectory === undefined ? {} : { webBundleDirectory }),
        ...(allowedBrowserOrigins === undefined ? {} : { allowedBrowserOrigins }),
      })
    : createHttpsServer(application.handle, certificate, {
        localBrowsers: prototype,
        ...(webBundleDirectory === undefined ? {} : { webBundleDirectory }),
      });
server.listen(port, () => {
  const where = edgeEndsTls ? `port ${port} behind the host edge, which ends HTTPS (ADR-31)` : `https://localhost:${port}`;
  console.log(`Street parking server listening on ${where}, storing in PostgreSQL`);
  console.log(`Permission table holds ${application.permissions.operationCount()} operations`);
  if (webBundleDirectory !== undefined) {
    console.log(`Serving committee web app from ${webBundleDirectory} on the same HTTPS origin (ADR-35)`);
  }
  if (prototype) {
    console.warn('PROTOTYPE MODE (ADR-34): any one-time code and any typed site code are accepted. For development and presentations only.');
  }
});
