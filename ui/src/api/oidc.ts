// OpenID Connect sign-in: Authorization Code with PKCE (S256), a public client. `state` binds the
// answer to this tab's request, `nonce` the ID token to it. Tokens stay in memory; what has to
// survive the redirect (the verifier, state, nonce, where to return) is in sessionStorage and used once.
//
// The gateway verifies the ID token (issuer, audience = client id, signature), so the ID token is the
// bearer. Its signature is not checked here: it comes straight from the token endpoint (Core §3.1.3.7).
import type { Auth } from "./auth";
import type { OidcConfig } from "./types";

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

interface Flow {
  verifier: string;
  state: string;
  nonce: string;
  back: string;
  at: number;
}

interface Tokens {
  id_token: string;
  refresh_token?: string;
  /** ms since the epoch */
  expires: number;
}

const FLOW = "entelia.oidc.flow";
/** This tab was signed in: a reload (which loses the tokens) goes to the issuer without asking. */
const ACTIVE = "entelia.oidc.active";
const SKEW_MS = 30_000;

export class OidcError extends Error {}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function random(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function challenge(verifier: string): Promise<string> {
  if (!crypto.subtle) throw new OidcError("Signing in needs a secure address (https). Ask the administrator to serve this app over https.");
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

function claims(jwt: string): Record<string, unknown> {
  const part = jwt.split(".")[1];
  if (!part) throw new OidcError("The sign-in service answered without a usable ID token.");
  const text = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0)))) as Record<string, unknown>;
}

export interface Place {
  origin: string;
  pathname: string;
  search: string;
  hash: string;
}

export class OidcAuth implements Auth {
  readonly kind = "oidc";
  private tokens: Tokens | null = null;
  private meta: Promise<Discovery> | null = null;
  private end: string | undefined;
  private renewing: Promise<boolean> | null = null;

  constructor(
    readonly config: OidcConfig,
    private readonly place: Place = location,
    private readonly store: Storage = sessionStorage,
    private readonly fetcher: typeof fetch = (...a) => fetch(...a),
    private readonly go: (url: string) => void = (url) => location.assign(url),
    private readonly replace: (url: string) => void = (url) => history.replaceState(null, "", url),
    private readonly now: () => number = Date.now,
  ) {}

  private get redirectUri(): string {
    return `${this.place.origin}/`;
  }

  private discover(): Promise<Discovery> {
    this.meta ??= (async () => {
      const issuer = this.config.issuer.replace(/\/$/, "");
      let meta: Discovery;
      try {
        const r = await this.fetcher(`${issuer}/.well-known/openid-configuration`, { credentials: "omit" });
        if (!r.ok) throw new Error(String(r.status));
        meta = (await r.json()) as Discovery;
      } catch {
        throw new OidcError("The sign-in service cannot be reached.");
      }
      if (meta.issuer?.replace(/\/$/, "") !== issuer) throw new OidcError("The sign-in service names another issuer.");
      this.end = meta.end_session_endpoint;
      return meta;
    })();
    this.meta.catch(() => (this.meta = null));
    return this.meta;
  }

  /** Goes to the issuer. `back` is the hash to return to. */
  async signIn(back: string = this.place.hash): Promise<void> {
    const meta = await this.discover();
    const flow: Flow = { verifier: random(), state: random(), nonce: random(), back, at: this.now() };
    const url = new URL(meta.authorization_endpoint);
    const scope = this.config.scope || "openid profile email";
    for (const [k, v] of Object.entries({
      response_type: "code",
      client_id: this.config.client_id,
      redirect_uri: this.redirectUri,
      scope: scope.split(/\s+/).includes("openid") ? scope : `openid ${scope}`,
      state: flow.state,
      nonce: flow.nonce,
      code_challenge: await challenge(flow.verifier),
      code_challenge_method: "S256",
    }))
      url.searchParams.set(k, v);
    this.store.setItem(FLOW, JSON.stringify(flow));
    this.go(url.toString());
  }

  /** The issuer's answer in the address, if this page load is one: exchanged, and the address cleaned. */
  async complete(): Promise<boolean> {
    const q = new URLSearchParams(this.place.search);
    if (!q.has("state") || (!q.has("code") && !q.has("error"))) return false;
    const raw = this.store.getItem(FLOW);
    this.store.removeItem(FLOW); // one use, whatever comes of it
    const flow = raw ? (JSON.parse(raw) as Flow) : null;
    this.replace(this.place.pathname + (flow?.back ?? ""));
    if (!flow || q.get("state") !== flow.state) throw new OidcError("This sign-in was not started in this tab. Sign in again.");
    const iss = q.get("iss"); // RFC 9207
    if (iss !== null && iss.replace(/\/$/, "") !== this.config.issuer.replace(/\/$/, "")) throw new OidcError("Another sign-in service answered. Sign in again.");
    if (q.has("error")) {
      const why = q.get("error_description") || q.get("error");
      throw new OidcError(q.get("error") === "access_denied" ? "The sign-in was refused or cancelled." : `The sign-in service answered: ${why}`);
    }
    await this.exchange(
      { grant_type: "authorization_code", code: q.get("code")!, redirect_uri: this.redirectUri, code_verifier: flow.verifier },
      flow.nonce,
    );
    return true;
  }

  private async exchange(fields: Record<string, string>, nonce: string | null): Promise<void> {
    const meta = await this.discover();
    const r = await this.fetcher(meta.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ client_id: this.config.client_id, ...fields }).toString(),
      credentials: "omit",
    });
    const body = (await r.json().catch(() => ({}))) as { id_token?: string; refresh_token?: string; error?: string; error_description?: string };
    if (!r.ok || !body.id_token) throw new OidcError(`The sign-in could not be completed${body.error ? ` (${body.error_description ?? body.error})` : ""}.`);
    const c = claims(body.id_token);
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (String(c.iss).replace(/\/$/, "") !== this.config.issuer.replace(/\/$/, "") || !aud.includes(this.config.client_id))
      throw new OidcError("The ID token is for another application.");
    // a refreshed ID token need not carry a nonce (Core §12.2)
    if (nonce !== null && c.nonce !== nonce) throw new OidcError("The ID token does not belong to this sign-in.");
    if (typeof c.exp !== "number" || c.exp * 1000 <= this.now()) throw new OidcError("The ID token has already expired. Check this device's clock.");
    const refresh = body.refresh_token ?? this.tokens?.refresh_token;
    this.tokens = { id_token: body.id_token, expires: c.exp * 1000, ...(refresh ? { refresh_token: refresh } : {}) };
    this.store.setItem(ACTIVE, "1");
  }

  get wasActive(): boolean {
    return this.store.getItem(ACTIVE) !== null;
  }

  async bearer(): Promise<string | null> {
    if (this.tokens && this.tokens.expires - SKEW_MS <= this.now() && !(await this.renew()) && this.tokens.expires <= this.now()) return null;
    return this.tokens?.id_token ?? null;
  }

  /** A new ID token by the refresh token; one exchange at a time (a refresh token may be one-use). */
  renew(): Promise<boolean> {
    const refresh_token = this.tokens?.refresh_token;
    if (!refresh_token) return Promise.resolve(false);
    this.renewing ??= this.exchange({ grant_type: "refresh_token", refresh_token }, null)
      .then(() => true)
      .catch(() => false)
      .finally(() => (this.renewing = null));
    return this.renewing;
  }

  /** The person's name, for the screen. */
  get name(): string | null {
    const c = this.tokens ? claims(this.tokens.id_token) : {};
    for (const v of [c.name, c.preferred_username, c.email]) if (typeof v === "string" && v) return v;
    return null;
  }

  /** Forgets the tokens; `everywhere` also ends the sign-in at the issuer, if it offers that
   * (OpenID Connect RP-Initiated Logout), so that the next person at this browser is not let in. */
  signOut(everywhere = false): void {
    const end = this.end;
    if (everywhere && end && this.tokens) {
      const u = new URL(end);
      u.searchParams.set("client_id", this.config.client_id);
      u.searchParams.set("id_token_hint", this.tokens.id_token);
      u.searchParams.set("post_logout_redirect_uri", this.redirectUri);
      this.go(u.href);
    }
    this.tokens = null;
    this.store.removeItem(ACTIVE);
    this.store.removeItem(FLOW);
  }
}
