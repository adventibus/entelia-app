// Requests to the own origin, with the person's credential. A network failure is `Unreachable`: for a
// mutating call its outcome is unknown, and nothing here sends it again.
import { parseExact } from "../lib/exact";
import type { Auth } from "./auth";

export class Unreachable extends Error {
  constructor() {
    super("The server cannot be reached.");
  }
}

/** The person has to sign in again before anything else is sent. */
export class SignedOut extends Error {
  constructor() {
    super("Your sign-in has expired.");
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Answer<T = any> = { status: number; body: T };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Call = <T = any>(method: string, path: string, body?: unknown, signal?: AbortSignal) => Promise<Answer<T>>;

const TIMEOUT_MS = 60_000;

export type Reach = "ok" | "engine" | "lost";

export function isGatewayDown(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

export class Http {
  /** Told after every call: the system answered, only its front did (`engine`), or nothing did. */
  onReach: (reach: Reach) => void = () => {};
  onSignedOut: () => void = () => {};

  constructor(
    readonly auth: Auth,
    private readonly fetcher: typeof fetch = (...a) => fetch(...a),
  ) {}

  /** The raw response. A 401 is retried once with a renewed credential: it was refused before
   * anything was done, so the request is still new. */
  async send(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
    let response = await this.once(method, path, body, signal);
    if (response.status === 401) {
      if (await this.auth.renew()) response = await this.once(method, path, body, signal);
      if (response.status === 401) {
        this.onSignedOut();
        throw new SignedOut();
      }
    }
    return response;
  }

  private async once(method: string, path: string, body: unknown, signal?: AbortSignal, attempt = 0): Promise<Response> {
    const bearer = await this.auth.bearer();
    if (bearer === null) {
      this.onSignedOut();
      throw new SignedOut();
    }
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    try {
      const response = await this.fetcher(path, {
        method,
        headers: { Authorization: `Bearer ${bearer}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
      });
      if (response.status === 503 && response.headers.has("Retry-After") && attempt < 5) {
        // busy: refused before it was read, so it is still new (gateway.py, finding #10)
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        return await this.once(method, path, body, signal, attempt + 1);
      }
      this.onReach(isGatewayDown(response.status) ? "engine" : "ok");
      return response;
    } catch (e) {
      if (signal?.aborted || e instanceof SignedOut || e instanceof Unreachable) throw e;
      this.onReach("lost");
      throw new Unreachable();
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  call = async <T = any>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Answer<T>> => {
    const response = await this.send(method, path, body, signal);
    let parsed: unknown;
    try {
      parsed = parseExact(await response.text());
    } catch (e) {
      if (signal?.aborted) throw e;
      // an answer that is not the gateway's (a proxy's error page, a cut connection): as if none came
      if (response.ok) throw new Unreachable();
      parsed = { error: `http_${response.status}` };
    }
    return { status: response.status, body: parsed as T };
  };
}

export async function getConfig(fetcher: typeof fetch = (...a) => fetch(...a)): Promise<import("./types").HostConfig> {
  let response: Response;
  try {
    response = await fetcher("/config.json", { cache: "no-store", credentials: "omit" });
  } catch {
    throw new Unreachable();
  }
  if (!response.ok) throw new Unreachable();
  const config = (await response.json()) as import("./types").HostConfig;
  if (config?.auth?.kind !== "token" && config?.auth?.kind !== "oidc") throw new Error("/config.json names no known sign-in.");
  return config;
}
