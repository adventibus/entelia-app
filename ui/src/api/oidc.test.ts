import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { TokenAuth } from "./auth";
import { challenge, OidcAuth } from "./oidc";

const ISSUER = "https://id.example/realm";
const config = { kind: "oidc" as const, issuer: ISSUER, client_id: "app", scope: "openid profile" };
const meta = { issuer: ISSUER, authorization_endpoint: `${ISSUER}/auth?tenant=1`, token_endpoint: `${ISSUER}/token`, end_session_endpoint: `${ISSUER}/logout` };
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const jwt = (c: object) => `${b64({ alg: "RS256" })}.${b64(c)}.sig`;

let store: Storage;
let now: number;
let posted: URLSearchParams[];
let answer: (q: URLSearchParams) => [number, object];
const fetcher = (async (url: string, init?: RequestInit) => {
  if (String(url).endsWith("/.well-known/openid-configuration")) return Response.json(meta);
  const q = new URLSearchParams(String(init!.body));
  posted.push(q);
  const [status, body] = answer(q);
  return Response.json(body, { status });
}) as typeof fetch;

beforeEach(() => {
  sessionStorage.clear();
  store = sessionStorage;
  now = 1_000_000_000_000;
  posted = [];
});

interface Page {
  auth: OidcAuth;
  went: string[];
  shown: string[];
}
function page(search = "", hash = ""): Page {
  const went: string[] = [];
  const shown: string[] = [];
  const auth = new OidcAuth(config, { origin: "https://app.example", pathname: "/", search, hash }, store, fetcher, (u) => went.push(u), (u) => shown.push(u), () => now);
  return { auth, went, shown };
}

/** Through the sign-in, up to the page that gets the issuer's answer. */
async function back(change: (q: URLSearchParams) => void = () => {}, token: (nonce: string) => object = () => ({})): Promise<Page> {
  const first = page("", "#/needs");
  await first.auth.signIn();
  const asked = new URL(first.went[0]!).searchParams;
  answer = () => [200, { id_token: jwt({ iss: ISSUER, aud: "app", nonce: asked.get("nonce"), exp: now / 1000 + 600, ...token(asked.get("nonce")!) }), refresh_token: "r1" }];
  const q = new URLSearchParams({ code: "c1", state: asked.get("state")! });
  change(q);
  return page(`?${q}`);
}

describe("OpenID Connect", () => {
  it("asks for a code with PKCE, state and nonce", async () => {
    const { auth, went } = page();
    await auth.signIn();
    const u = new URL(went[0]!);
    expect(u.origin + u.pathname).toBe(`${ISSUER}/auth`);
    const q = Object.fromEntries(u.searchParams);
    expect(q).toMatchObject({ tenant: "1", response_type: "code", client_id: "app", redirect_uri: "https://app.example/", scope: "openid profile", code_challenge_method: "S256" });
    const flow = JSON.parse(store.getItem("entelia.oidc.flow")!) as Record<string, string>;
    expect(q.state).toBe(flow.state);
    expect(q.nonce).toBe(flow.nonce);
    expect(q.code_challenge).toBe(createHash("sha256").update(flow.verifier!).digest("base64url"));
    expect(new Set([flow.state, flow.nonce, flow.verifier]).size).toBe(3);
  });

  it("matches the challenge of RFC 7636", async () => {
    expect(await challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("exchanges the code with the verifier, cleans the address and goes back to the place", async () => {
    const p = await back();
    const verifier = (JSON.parse(store.getItem("entelia.oidc.flow")!) as { verifier: string }).verifier;
    expect(await p.auth.complete()).toBe(true);
    expect(Object.fromEntries(posted[0]!)).toEqual({ grant_type: "authorization_code", client_id: "app", code: "c1", redirect_uri: "https://app.example/", code_verifier: verifier });
    expect(p.shown).toEqual(["/#/needs"]);
    expect(await p.auth.bearer()).toMatch(/^ey/);
    expect(JSON.stringify(store)).not.toContain("eyJ"); // tokens stay in memory
    expect(Object.keys(store)).not.toContain("entelia.oidc.flow");
  });

  it.each([
    ["another state", (q: URLSearchParams) => q.set("state", "forged"), {}, /not started in this tab/],
    ["another issuer", (q: URLSearchParams) => q.set("iss", "https://evil.example"), {}, /Another sign-in service/],
    ["a refusal", (q: URLSearchParams) => (q.delete("code"), q.set("error", "access_denied")), {}, /refused or cancelled/],
    ["another nonce", () => {}, { nonce: "other" }, /does not belong/],
    ["another audience", () => {}, { aud: "other-app" }, /another application/],
    ["an expired token", () => {}, { exp: 1 }, /expired/],
  ])("refuses %s", async (_name, change, token, why) => {
    const p = await back(change, () => token);
    await expect(p.auth.complete()).rejects.toThrow(why);
    expect(await p.auth.bearer()).toBeNull();
  });

  it("uses an answer once", async () => {
    const p = await back();
    await p.auth.complete();
    const again = page(`?code=c1&state=whatever`);
    await expect(again.auth.complete()).rejects.toThrow(/not started/);
  });

  it("renews shortly before the end, once for everyone who asks, and keeps a rotated refresh token", async () => {
    const p = await back();
    await p.auth.complete();
    now += 590_000;
    answer = (q) => [200, { id_token: jwt({ iss: ISSUER, aud: "app", exp: now / 1000 + 600, n: posted.length }), refresh_token: `after-${q.get("refresh_token")}` }];
    const [a, b] = await Promise.all([p.auth.bearer(), p.auth.bearer()]);
    expect(a).toBe(b);
    expect(posted.slice(1).map((q) => q.get("refresh_token"))).toEqual(["r1"]);
    now += 590_000;
    await p.auth.bearer();
    expect(posted.at(-1)!.get("refresh_token")).toBe("after-r1");
  });

  it("has no bearer once the token ended and cannot be renewed", async () => {
    const p = await back();
    await p.auth.complete();
    now += 590_000;
    answer = () => [400, { error: "invalid_grant" }];
    expect(await p.auth.bearer()).toMatch(/^ey/); // still good for ten seconds
    now += 20_000;
    expect(await p.auth.bearer()).toBeNull();
    expect(p.auth.wasActive).toBe(true);
    p.auth.signOut();
    expect(p.auth.wasActive).toBe(false);
  });
});

it("ends the sign-in at the issuer too when the person signs out", async () => {
  const p = await back();
  await p.auth.complete();
  p.auth.signOut(true);
  const u = new URL(p.went[0]!);
  expect(u.origin + u.pathname).toBe(`${ISSUER}/logout`);
  expect(u.searchParams.get("post_logout_redirect_uri")).toBe("https://app.example/");
  expect(await p.auth.bearer()).toBeNull();
});

describe("the local token", () => {
  it("is taken from the fragment, kept for the tab and removed from the address", async () => {
    const shown: string[] = [];
    const a = new TokenAuth(store, { hash: "#token=s3cr%2Bet", pathname: "/", search: "" }, (u) => shown.push(u));
    expect(shown).toEqual(["/"]);
    expect(await a.bearer()).toBe("s3cr+et");
    expect(await new TokenAuth(store, { hash: "#/needs", pathname: "/", search: "" }, () => {}).bearer()).toBe("s3cr+et");
    a.signOut();
    expect(a.present).toBe(false);
  });
});
