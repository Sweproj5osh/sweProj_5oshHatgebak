import { request } from 'node:https';

export interface HttpsAnswer {
  readonly status: number;
  /** The response headers, lower-cased, one value each; `headers.get('content-type')` as `fetch` offers it. */
  readonly headers: { get(name: string): string | undefined };
  json(): Promise<unknown>;
  text(): Promise<string>;
}

/**
 * Test-only: the slice of `fetch` the adapter tests use, over HTTPS trusting exactly the given certificate (never with
 * verification switched off). Node's own `fetch` cannot be handed a certificate authority per call.
 */
export function httpsFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }, trusted: string): Promise<HttpsAnswer> {
  return new Promise((resolve, reject) => {
    const outgoing = request(url, { method: init.method ?? 'GET', headers: init.headers ?? {}, ca: trusted }, (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const headers = { get: (name: string) => firstValue(incoming.headers[name.toLowerCase()]) };
        resolve({ status: incoming.statusCode ?? 0, headers, json: async () => JSON.parse(text) as unknown, text: async () => text });
      });
      incoming.on('error', reject);
    });
    outgoing.on('error', reject);
    outgoing.end(init.body);
  });
}

function firstValue(header: string | string[] | undefined): string | undefined {
  return Array.isArray(header) ? header[0] : header;
}
