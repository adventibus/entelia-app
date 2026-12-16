// What a page has to remember about its lanes across a reload. A slot holds one client's lanes and
// unread requests; a Web Lock makes sure one page uses it at a time (no lane is ever used by two
// clients). A reloaded page takes a free slot up again instead of reserving new lanes each time
// (a user may hold 16 open work lanes).
import type { Saved } from "./session-client";
import { randomId } from "./session-client";

const PREFIX = "entelia.slot";

export interface Slot {
  saved: Saved | null;
  save: (state: Saved) => void;
  drop: () => void;
}

const prefix = (principal: string, session: string) => `${PREFIX}/${encodeURIComponent(principal)}/${session}/`;

function keys(store: Storage, start: string): string[] {
  return Array.from({ length: store.length }, (_, i) => store.key(i)!).filter((k) => k.startsWith(start));
}

const held = new Set<() => void>();

/** Lets every slot of this page go, and takes what the person wrote out of them: after a sign-out
 * only lane numbers stay, so that the next sign-in in this browser does not reserve new ones. */
export function leaveSlots(principal: string, store: Storage = localStorage): void {
  for (const key of keys(store, `${PREFIX}/${encodeURIComponent(principal)}/`)) {
    try {
      const saved = JSON.parse(store.getItem(key)!) as Saved;
      store.setItem(key, JSON.stringify({ ...saved, sent: saved.sent.map((s) => ({ ...s, body: { op: s.body.op } })) }));
    } catch {
      store.removeItem(key);
    }
  }
  for (const release of held) release();
  held.clear();
}

/** Holds the lock until the page goes or the person signs out; false if another page holds it. */
function hold(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    void navigator.locks
      .request(name, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock ? new Promise<void>((release) => held.add(release)) : undefined;
      })
      .catch(() => resolve(false));
  });
}

export async function claimSlot(principal: string, session: string, store: Storage = localStorage): Promise<Slot> {
  const start = prefix(principal, session);
  for (const key of keys(store, start)) {
    if (!(await hold(key))) continue;
    let saved: Saved | null = null;
    try {
      saved = JSON.parse(store.getItem(key) ?? "null") as Saved | null;
    } catch {
      // unreadable: its lanes are lost, and stay the person's to close
    }
    return slot(key, saved, store);
  }
  const key = start + randomId();
  await hold(key);
  return slot(key, null, store);
}

function slot(key: string, saved: Saved | null, store: Storage): Slot {
  return {
    saved,
    save: (state) => {
      try {
        store.setItem(key, JSON.stringify(state));
      } catch {
        // storage full or forbidden: a reload reserves new lanes
      }
    },
    drop: () => store.removeItem(key),
  };
}

/** Slots of sessions that are gone. */
export function forgetSlots(principal: string, live: Set<string>, store: Storage = localStorage): void {
  const start = `${PREFIX}/${encodeURIComponent(principal)}/`;
  for (const key of keys(store, start)) if (!live.has(key.slice(start.length).split("/")[0]!)) store.removeItem(key);
}
