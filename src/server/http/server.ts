import { readFile } from 'node:fs/promises';
import { createServer as createPlainServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { RequestHandler } from './handle-request';
import type { HttpResponse, HttpMethod } from '../shared/operation-contract';
import type { HttpRequest } from './http';

const METHODS: readonly HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
/** A browser page on this computer: http or https, localhost or 127.0.0.1, any port. */
const LOCAL_BROWSER_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

export const TLS_CERT_PATH_VARIABLE = 'TLS_CERT_PATH';
export const TLS_KEY_PATH_VARIABLE = 'TLS_KEY_PATH';
/** Set to `true` only on a host whose edge ends HTTPS and forwards over the host's encrypted private network (ADR-31). */
export const TLS_ENDS_AT_HOST_EDGE_VARIABLE = 'TLS_ENDS_AT_HOST_EDGE';

/** The server's certificate and private key, as PEM text. */
export interface TlsCertificate {
  readonly cert: string;
  readonly key: string;
}

/**
 * The certificate named by the environment (ADR-22). Plain HTTP never serves the API, so a missing or unreadable
 * certificate stops start-up with the variable's name in the message.
 */
export async function readTlsCertificate(environment: NodeJS.ProcessEnv): Promise<TlsCertificate> {
  const [cert, key] = await Promise.all([readPem(environment, TLS_CERT_PATH_VARIABLE), readPem(environment, TLS_KEY_PATH_VARIABLE)]);
  return { cert, key };
}

async function readPem(environment: NodeJS.ProcessEnv, variable: string): Promise<string> {
  const file = environment[variable];
  if (file === undefined || file === '') {
    throw new Error(`${variable} must name a PEM file: the server answers over HTTPS only and never over plain HTTP`);
  }
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    throw new Error(`${variable} names ${file}, which cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Whether the host's edge ends HTTPS for this server (ADR-31); anything but `true` keeps HTTPS here (ADR-22). */
export function tlsEndsAtHostEdge(environment: NodeJS.ProcessEnv): boolean {
  return environment[TLS_ENDS_AT_HOST_EDGE_VARIABLE] === 'true';
}

/**
 * The humble adapter between Node's https module and the pipeline: parse, hand over, serialise. No rules here.
 * `localBrowsers` (prototype mode only, ADR-34) lets a web page on this computer call the server from its own port.
 */
export function createHttpsServer(handle: RequestHandler, certificate: TlsCertificate, options: { readonly localBrowsers?: boolean } = {}): Server {
  const serve = listenerFor(handle, clientAddressOf);
  return createServer({ cert: certificate.cert, key: certificate.key }, options.localBrowsers === true ? answeringLocalBrowsers(serve) : serve);
}

/**
 * Prototype mode (ADR-34): the committee's development web page runs on its own port, so the browser asks before each
 * call (an OPTIONS request) and reads an answer only when the server names the page's origin. Only an origin on this
 * computer is named; every token and permission is still checked by the pipeline, and other origins are served as before.
 */
function answeringLocalBrowsers(serve: (incoming: IncomingMessage, outgoing: ServerResponse) => Promise<void>) {
  return (incoming: IncomingMessage, outgoing: ServerResponse): void => {
    const origin = incoming.headers.origin;
    if (typeof origin !== 'string' || !LOCAL_BROWSER_ORIGIN.test(origin)) {
      void serve(incoming, outgoing);
      return;
    }
    outgoing.setHeader('access-control-allow-origin', origin);
    outgoing.setHeader('vary', 'Origin');
    if (incoming.method === 'OPTIONS') {
      outgoing.writeHead(204, {
        'access-control-allow-methods': METHODS.join(', '),
        'access-control-allow-headers': 'authorization, content-type, x-request-id',
        'access-control-max-age': '600',
      });
      outgoing.end();
      return;
    }
    void serve(incoming, outgoing);
  };
}

/**
 * The same adapter behind a host edge that ends HTTPS (ADR-31). The edge overwrites `x-forwarded-proto` and
 * `x-real-ip` on every request it forwards, so a request without both did not come through the edge and is refused,
 * and the client's address is the edge's `x-real-ip`, not the socket's (the edge's own address would put every caller
 * under one sign-in rate limit).
 */
export function createHostEdgeServer(handle: RequestHandler): ReturnType<typeof createPlainServer> {
  const serveThroughEdge = listenerFor(handle, forwardedClientAddressOf);
  return createPlainServer((incoming, outgoing) => {
    if (incoming.headers['x-forwarded-proto'] !== 'https' || typeof incoming.headers['x-real-ip'] !== 'string') {
      writeJson(outgoing, 403, { error: 'only HTTPS requests forwarded by the host edge are served' });
      return;
    }
    void serveThroughEdge(incoming, outgoing);
  });
}

function listenerFor(handle: RequestHandler, addressOf: (incoming: IncomingMessage) => string) {
  return async (incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> => {
    try {
      const request = await toHttpRequest(incoming, addressOf);
      const response = await handle(request);
      writeResponse(outgoing, response);
    } catch (error) {
      writeJson(outgoing, 400, { error: error instanceof Error ? error.message : 'unreadable request' });
    }
  };
}

async function toHttpRequest(incoming: IncomingMessage, addressOf: (incoming: IncomingMessage) => string): Promise<HttpRequest> {
  const url = new URL(incoming.url ?? '/', 'https://localhost');
  const rawBody = await readBody(incoming);
  return {
    method: parseMethod(incoming.method),
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    headers: lowerCaseHeaders(incoming),
    address: addressOf(incoming),
    ...(rawBody === '' ? {} : { body: JSON.parse(rawBody) as unknown }),
  };
}

function parseMethod(method: string | undefined): HttpMethod {
  if (method !== undefined && (METHODS as readonly string[]).includes(method)) {
    return method as HttpMethod;
  }
  throw new Error(`unsupported method ${method ?? '(none)'}`);
}

function clientAddressOf(incoming: IncomingMessage): string {
  const address = incoming.socket.remoteAddress;
  if (address === undefined) {
    throw new Error('the connection closed before its address could be read');
  }
  return address;
}

function forwardedClientAddressOf(incoming: IncomingMessage): string {
  return incoming.headers['x-real-ip'] as string;
}

function lowerCaseHeaders(incoming: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (typeof value === 'string') {
      headers[name.toLowerCase()] = value;
    }
  }
  return headers;
}

function readBody(incoming: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    incoming.on('error', reject);
  });
}

/** A text body (an export) goes out under its own media type; everything else as JSON. */
function writeResponse(outgoing: ServerResponse, response: HttpResponse): void {
  if (response.contentType !== undefined && typeof response.body === 'string') {
    outgoing.writeHead(response.status, { 'content-type': response.contentType });
    outgoing.end(response.body);
    return;
  }
  writeJson(outgoing, response.status, response.body);
}

function writeJson(outgoing: ServerResponse, status: number, body: unknown): void {
  if (body === undefined) {
    outgoing.writeHead(status);
    outgoing.end();
    return;
  }
  outgoing.writeHead(status, { 'content-type': 'application/json' });
  outgoing.end(JSON.stringify(body));
}
