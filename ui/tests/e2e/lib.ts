import { expect, test as base, type Page } from "@playwright/test";

export interface Host {
  url: string;
  token: string;
  home: string;
  pid: number;
  model: string;
}
export const host = (): Host => JSON.parse(process.env.UI_HOST!) as Host;

export const hold = (on: boolean) => fetch(new URL(on ? "/hold" : "/go", host().model), { method: "POST" });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api(method: string, path: string, body?: object, at: { url: string; token: string } = host()): Promise<any> {
  const r = await fetch(`${at.url}${path}`, { method, headers: { Authorization: `Bearer ${at.token}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return r.json();
}

/** Each test comes with a browser of its own, as if from another device; the places that the ones
 * before it left in the session are closed, as their person would. */
export async function freeLanes(at?: { url: string; token: string }): Promise<void> {
  for (const { session, ended } of (await api("GET", "/v1/sessions", undefined, at)).sessions ?? []) {
    if (ended) continue;
    const { lanes, generation } = await api("GET", `/v1/sessions/${session}/lanes`, undefined, at);
    for (const l of lanes ?? []) {
      if (l.open) await api("POST", `/v1/sessions/${session}/lanes/${l.lane}/close`, { generation }, at);
      await api("POST", `/v1/sessions/${session}/requests`, { op: "release", lane: l.lane, below: l.to, generation }, at);
    }
  }
}

/** Every page of every test: no script error, no browser dialog, nothing that the policy had to
 * block, and no request to anyone but the own origin (and those in `elsewhere`). */
export const test = base.extend<{ elsewhere: string[]; clean: void }>({
  elsewhere: [[], { option: true }],
  clean: [
    async ({ context, elsewhere }, use) => {
      await freeLanes();
      const wrong: string[] = [];
      await context.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`POLICY ${e.violatedDirective} ${e.blockedURI}`)));
      context.on("page", (p) => {
        p.on("pageerror", (e) => wrong.push(`error: ${e.message}`));
        p.on("console", (m) => {
          if (m.text().startsWith("POLICY")) wrong.push(m.text());
        });
        p.on("dialog", (d) => {
          wrong.push(`dialog: ${d.message()}`);
          void d.dismiss();
        });
        p.on("request", (r) => {
          const at = new URL(r.url());
          if (at.protocol.startsWith("http") && at.hostname !== "127.0.0.1" && !elsewhere.includes(at.origin)) wrong.push(`left the origin: ${r.url()}`);
        });
      });
      await use();
      expect(wrong).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function enter(page: Page): Promise<void> {
  await page.goto(`${host().url}/#token=${host().token}`);
  await settled(page);
}
export async function settled(page: Page): Promise<void> {
  await expect(box(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Starting your session…")).toHaveCount(0, { timeout: 30_000 });
}
export const box = (page: Page) => page.getByRole("textbox", { name: /^(Write a message|Add a follow-up)$/ });
export const log = (page: Page) => page.getByRole("log");
export const list = (page: Page) => page.getByRole("navigation", { name: "Conversations" });
export const pane = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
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
