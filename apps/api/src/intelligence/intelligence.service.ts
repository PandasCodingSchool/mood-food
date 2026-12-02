import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Env } from '../config/env.js';
import { fetchWithTimeout, isAbort } from '../common/http.js';
import { requestContext } from '../common/request-context.js';
import { ENV } from '../core/tokens.js';
import { resolveProxyTarget } from './proxy-target.js';

/** Set by the intelligence service when Swiggy rejected the forwarded per-user token. */
const TOKEN_REJECTED_HEADER = 'x-swiggy-token-rejected';

type OnTokenRejected = () => Promise<void> | void;

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * Client for the Python intelligence service (recommendations, Swiggy MCP,
 * learning). Adds the service key, the per-user Swiggy token and the request
 * id so logs line up across both services.
 */
@Injectable()
export class IntelligenceService {
  private readonly log = new Logger('Intelligence');

  constructor(@Inject(ENV) private readonly env: Env) {}

  headers(opts: { swiggyToken?: string | null; requestId?: string; sync?: boolean } = {}) {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    // Defaults to the current request's id and user (RequestContextInterceptor): log correlation, per-user model cost.
    const ctx = requestContext();
    const requestId = opts.requestId ?? ctx?.requestId;
    if (this.env.AI_SERVICE_KEY) h.Authorization = `Bearer ${this.env.AI_SERVICE_KEY}`;
    if (opts.swiggyToken) h['X-Swiggy-User-Token'] = opts.swiggyToken;
    if (requestId) h['X-Request-Id'] = requestId;
    if (ctx?.userId) h['X-User-Id'] = ctx.userId;
    if (ctx?.flags?.length) h['X-Flags'] = ctx.flags.join(',');
    if (opts.sync && this.env.INTELLIGENCE_SYNC_KEY) h['x-sync-key'] = this.env.INTELLIGENCE_SYNC_KEY;
    return h;
  }

  /** JSON request; throws UpstreamError on non-2xx or timeout. */
  async json<T = unknown>(
    method: 'GET' | 'POST',
    path: string,
    opts: {
      body?: unknown;
      timeoutMs: number;
      swiggyToken?: string | null;
      requestId?: string;
      sync?: boolean;
      onTokenRejected?: OnTokenRejected;
    },
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetchWithTimeout(this.env.AI_SERVICE_URL + path, {
        method,
        headers: this.headers(opts),
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        timeoutMs: opts.timeoutMs,
      });
    } catch (err) {
      throw new UpstreamError(isAbort(err) ? `timeout on ${path}` : (err as Error).message);
    }
    await this.checkTokenRejected(res, opts);
    if (!res.ok) throw new UpstreamError(`Intelligence service ${res.status} on ${path}`, res.status);
    return (await res.json()) as T;
  }

  /**
   * NDJSON stream: calls `onLine` for each line (e.g. `{"progress": "..."}`) and resolves with the line that carries
   * `result`. Throws UpstreamError on non-2xx, timeout, an `error` line, or a stream that ends without a result.
   */
  async ndjson<T = unknown>(path: string, opts: { body: unknown; timeoutMs: number; requestId?: string }, onLine: (line: Record<string, unknown>) => void): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    try {
      const res = await fetch(this.env.AI_SERVICE_URL + path, {
        method: 'POST', headers: this.headers(opts), body: JSON.stringify(opts.body), signal: controller.signal,
      });
      if (!res.ok || !res.body) throw new UpstreamError(`Intelligence service ${res.status} on ${path}`, res.status);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        let newline: number;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const text = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!text) continue;
          const line = JSON.parse(text) as Record<string, unknown>;
          if ('result' in line) return line.result as T;
          if ('error' in line) throw new UpstreamError(`Intelligence stream error on ${path}`);
          onLine(line);
        }
        if (done) throw new UpstreamError(`Intelligence stream ended without a result on ${path}`);
      }
    } catch (err) {
      if (err instanceof UpstreamError) throw err;
      throw new UpstreamError(isAbort(err) ? `timeout on ${path}` : (err as Error).message);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Learning-service calls are best-effort: the signals log can be replayed. */
  async tryJson<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T | null> {
    try {
      return await this.json<T>(method, path, { body, timeoutMs: this.env.LEARN_TIMEOUT_MS, sync: true });
    } catch (err) {
      this.log.warn(`${method} ${path} failed: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Pass-through proxy for /api/swiggy/*, /api/instamart/* and /api/recipe/*:
   * same method, path, query and JSON body; upstream status and body returned as-is.
   */
  async proxy(
    req: FastifyRequest,
    reply: FastifyReply,
    opts: { timeoutMs: number; swiggyToken?: string | null; label: string; prefix: string; onTokenRejected?: OnTokenRejected },
  ) {
    // The route family this proxy serves (e.g. `/api/swiggy`). Anything that could resolve outside it is refused,
    // so a public proxy route can never reach the rest of the intelligence service with our service key.
    const target = resolveProxyTarget(this.env.AI_SERVICE_URL, req.url, opts.prefix);
    if (!target) {
      this.log.warn(`${opts.label} proxy refused path from ${req.ip}: ${JSON.stringify(req.url.slice(0, 200))}`);
      return reply.status(400).send({ success: false, error: 'Invalid request path.' });
    }
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    try {
      const res = await fetchWithTimeout(target, {
        method: req.method,
        headers: this.headers({ swiggyToken: opts.swiggyToken, requestId: String(req.id) }),
        body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
        timeoutMs: opts.timeoutMs,
      });
      const text = await res.text();
      await this.checkTokenRejected(res, opts);
      return reply
        .status(res.status)
        .header('content-type', res.headers.get('content-type') || 'application/json')
        .send(text);
    } catch (err) {
      const aborted = isAbort(err);
      this.log.warn(`${opts.label} proxy error for ${req.url}: ${(err as Error).message}`);
      return reply.status(aborted ? 504 : 502).send({
        success: false,
        error: aborted ? `${opts.label} service timed out.` : `${opts.label} service unavailable.`,
      });
    }
  }

  /** Never throws: dropping a dead token must not fail the user's request. */
  private async checkTokenRejected(res: Response, opts: { swiggyToken?: string | null; onTokenRejected?: OnTokenRejected }) {
    if (!opts.swiggyToken || !opts.onTokenRejected || res.headers.get(TOKEN_REJECTED_HEADER) !== '1') return;
    try {
      await opts.onTokenRejected();
    } catch (err) {
      this.log.warn(`Dropping rejected Swiggy token failed: ${(err as Error).message}`);
    }
  }
}

@Global()
@Module({ providers: [IntelligenceService], exports: [IntelligenceService] })
export class IntelligenceModule {}
