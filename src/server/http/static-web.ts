import { readFile, realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';
const NO_CACHE = 'no-cache';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

interface AllowedAsset {
  readonly relativePath: string;
  readonly cacheControl: string;
}

/**
 * Checks whether the exported committee web bundle exists in the given directory (Architecture Decision Record 35).
 * Returns the resolved directory path when `index.html` is present, or `undefined` when the bundle has not been built.
 */
export async function findBuiltWebBundle(directory: string): Promise<string | undefined> {
  try {
    const resolvedRoot = await realpath(directory);
    const indexDetails = await stat(path.join(resolvedRoot, 'index.html'));
    return indexDetails.isFile() ? resolvedRoot : undefined;
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    throw error;
  }
}

/**
 * Creates a request helper that serves only the static files exported for the committee browser application
 * (`/`, `/index.html`, `/favicon.ico`, `/_expo/*` and `/assets/*`) from the same Hypertext Transfer Protocol Secure
 * (HTTPS) origin as the server. Every other path, including unknown paths and all application programming interface
 * routes, falls through untouched to the token-checked pipeline.
 */
export function createWebBundleResponder(rootDirectory: string): (incoming: IncomingMessage, outgoing: ServerResponse) => Promise<boolean> {
  let resolvedRootPromise: Promise<string | undefined> | undefined;

  function resolveRoot(): Promise<string | undefined> {
    resolvedRootPromise ??= realpath(rootDirectory).catch((error: unknown) => {
      if (isMissingFileError(error)) {
        return undefined;
      }
      throw error;
    });
    return resolvedRootPromise;
  }

  return async (incoming, outgoing): Promise<boolean> => {
    const method = incoming.method;
    if (method !== 'GET' && method !== 'HEAD') {
      return false;
    }
    const asset = allowedAssetFor(incoming.url ?? '/');
    if (asset === undefined) {
      return false;
    }
    const resolvedRoot = await resolveRoot();
    if (resolvedRoot === undefined) {
      return false;
    }
    const filePath = await resolveContainedFile(resolvedRoot, asset.relativePath);
    if (filePath === undefined) {
      return false;
    }
    const contentType = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    if (method === 'HEAD') {
      const details = await stat(filePath);
      outgoing.writeHead(200, {
        'content-type': contentType,
        'content-length': String(details.size),
        'cache-control': asset.cacheControl,
        'x-content-type-options': 'nosniff',
      });
      outgoing.end();
      return true;
    }
    const body = await readFile(filePath);
    outgoing.writeHead(200, {
      'content-type': contentType,
      'content-length': String(body.byteLength),
      'cache-control': asset.cacheControl,
      'x-content-type-options': 'nosniff',
    });
    outgoing.end(body);
    return true;
  };
}

function allowedAssetFor(rawUrl: string): AllowedAsset | undefined {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(rawUrl, 'https://localhost').pathname);
  } catch {
    return undefined;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) {
    return undefined;
  }
  if (pathname === '/' || pathname === '/index.html') {
    return { relativePath: 'index.html', cacheControl: NO_CACHE };
  }
  if (pathname === '/favicon.ico') {
    return { relativePath: 'favicon.ico', cacheControl: NO_CACHE };
  }
  if (pathname.startsWith('/_expo/') || pathname.startsWith('/assets/')) {
    const relativePath = pathname.slice(1);
    const segments = relativePath.split('/');
    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
      return undefined;
    }
    return { relativePath, cacheControl: IMMUTABLE_CACHE };
  }
  return undefined;
}

async function resolveContainedFile(resolvedRoot: string, relativePath: string): Promise<string | undefined> {
  const rootPrefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;
  const candidate = path.resolve(resolvedRoot, relativePath);
  if (!candidate.startsWith(rootPrefix)) {
    return undefined;
  }
  try {
    const realCandidate = await realpath(candidate);
    if (!realCandidate.startsWith(rootPrefix)) {
      return undefined;
    }
    const details = await stat(realCandidate);
    return details.isFile() ? realCandidate : undefined;
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    throw error;
  }
}

function isMissingFileError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }
  const code = (error as { readonly code?: unknown }).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}
