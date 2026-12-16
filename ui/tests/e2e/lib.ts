import { expect, test as base, type Page } from "@playwright/test";

export interface Host {
  server: string;
  local: string;
  oidc: string;
  issuer: string;
  dir: string;
}
export const host = (): Host => JSON.parse(process.env.UI_HOST!) as Host;

export async function control<T = Record<string, unknown>>(what: string, body: object = {}): Promise<T> {
  const r = await fetch(`${host().server}/__test/${what}`, { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${what}: ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api(method: string, path: string, body?: object, who = "alice"): Promise<any> {
  const r = await fetch(`${host().server}${path}`, { method, headers: { Authorization: `Bearer tok-${who}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return r.json();
}

/** Each test comes with a browser of its own, as if from another device; the places that the ones
 * before it left in the session are closed, as their person would. */
async function freeLanes(): Promise<void> {
  for (const who of ["alice", "bob"])
    for (const { session, ended } of (await api("GET", "/v1/sessions", undefined, who)).sessions) {
      if (ended) continue;
      const { lanes, generation } = await api("GET", `/v1/sessions/${session}/lanes`, undefined, who);
      for (const l of lanes ?? []) {
        if (l.open) await api("POST", `/v1/sessions/${session}/lanes/${l.lane}/close`, { generation }, who);
        await api("POST", `/v1/sessions/${session}/requests`, { op: "release", lane: l.lane, below: l.to, generation }, who);
      }
    }
}

/** Every page of every test: no script error, and nothing that the strict policy had to block. */
export const test = base.extend<{ clean: void }>({
  clean: [
    async ({ context }, use) => {
      await freeLanes();
      const wrong: string[] = [];
      context.on("page", (p) => {
        p.on("pageerror", (e) => wrong.push(`error: ${e.message}`));
        p.on("console", (m) => {
          if (/Content Security Policy|Refused to/i.test(m.text())) wrong.push(m.text());
        });
        p.on("dialog", (d) => {
          wrong.push(`dialog: ${d.message()}`);
          void d.dismiss();
        });
        p.on("request", (r) => {
          const at = new URL(r.url());
          const mine = Object.values(host()).filter((u) => u.startsWith("http")).map((u) => new URL(u).origin);
          if (at.protocol.startsWith("http") && !mine.includes(at.origin)) wrong.push(`left the origin: ${r.url()}`);
        });
      });
      await use();
      expect(wrong).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function enter(page: Page, who = "alice", origin = host().server): Promise<void> {
  await page.goto(`${origin}/#token=tok-${who}`);
  await expect(box(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Starting your session…")).toHaveCount(0, { timeout: 30_000 });
}
export const box = (page: Page) => page.getByRole("textbox", { name: /^(Write a message|Add a follow-up)$/ });
export const log = (page: Page) => page.getByRole("log");
export async function say(page: Page, text: string): Promise<void> {
  await box(page).fill(text);
  await box(page).press("Enter");
}
/** A new conversation. */
export async function begin(page: Page, text: string): Promise<void> {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await say(page, text);
  await expect(page).toHaveURL(/#\/c\//);
}
export const idle = (page: Page) => expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0, { timeout: 30_000 });
