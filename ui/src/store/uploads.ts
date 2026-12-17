// Files on their way into the Workspace: each in one request if it is small, else in parts
// (user-api.md "Files larger than one request"). An upload outlives the page that began it: its id is
// remembered here and its parts in the storage, so the same file chosen again goes on where it was.
import { Unreachable, SignedOut } from "../api/http";
import { randomId, sleep } from "../api/session-client";
import { limiter } from "../lib/limit";
import { SINGLE, toBase64, writeFields } from "../lib/files";
import { Sha256 } from "../lib/sha256";
import { core, FileError } from "./core";
import { useApp, type Upload } from "./state";
import { message, refusal } from "./words";

const set = useApp.setState;
const get = useApp.getState;
const SLICE = 1 << 20;
/** Failures in a row, with no part taken in between, until the person is asked. */
const TRIES = 8;
/** The server forgets an upload nobody continued for a day. */
const DAY = 24 * 3_600_000;
/** Refusals that the same request would meet again. After any other failure the server is asked where it stands. */
const FINAL = ["too_large", "too_many_uploads", "conflict", "beyond_size", "bad_request", "exists", "out_of_scope", "read_only", "not_a_file", "not_supported", "forbidden", "not_authorized"];
const isFinal = (code: string) => FINAL.includes(code.split(":", 1)[0]!) || code.startsWith("quota:");

/** What names an upload to the server, in every request of it. */
interface Ticket {
  upload: string;
  path: string;
  size: number;
  sha256: string;
  at: number;
}

const one = limiter(1);
const stops = new Map<string, AbortController>();
const lockOf = (t: Ticket) => `entelia.upload/${t.upload}`;
const stopped = () => new DOMException("stopped", "AbortError");

// ---- what this browser remembers of them (forgotten at sign-out) -----------------------------------

const memoryKey = () => `entelia.uploads/${encodeURIComponent(get().me!.principal)}`;
function tickets(): Ticket[] {
  try {
    return (JSON.parse(localStorage.getItem(memoryKey()) ?? "[]") as Ticket[]).filter((t) => Date.now() - t.at < DAY);
  } catch {
    return [];
  }
}
function keep(t: Ticket, on: boolean): void {
  const all = tickets().filter((x) => x.upload !== t.upload);
  try {
    localStorage.setItem(memoryKey(), JSON.stringify(on ? [...all, { ...t, at: Date.now() }] : all));
  } catch {
    // a reload then begins the upload anew
  }
}

// ---- the requests ------------------------------------------------------------------------------------

interface Status {
  next: number;
  ended: boolean;
  part_bytes: number;
  max_bytes: number;
}
const ask = <T = Record<string, unknown>>(action: string, t: Ticket, fields: Record<string, unknown> = {}, bytes = 0): Promise<T> =>
  core.file<T>(action, t.path, { upload: t.upload, size: t.size, sha256: t.sha256, ...fields }, bytes);

/** Gives up waiting when the person stops; for requests that change nothing. */
function unless<T>(signal: AbortSignal, p: Promise<T>): Promise<T> {
  p.catch(() => {});
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) return reject(stopped());
    signal.addEventListener("abort", () => reject(stopped()), { once: true });
    p.then(resolve, reject);
  });
}

let asking: Promise<number> | null = null;
/** The largest file the server takes. Asked once, of an upload that is never begun. */
export function largest(): Promise<number> {
  const known = get().maxFile;
  if (known !== null) return Promise.resolve(known);
  asking ??= ask<Status>("write_status", { upload: randomId(), path: `${get().me!.home}/upload`, size: 0, sha256: new Sha256().hex(), at: 0 })
    .then((s) => {
      set({ maxFile: s.max_bytes });
      return s.max_bytes;
    })
    .finally(() => (asking = null));
  return asking;
}

async function hash(file: File, signal: AbortSignal, onProgress: (done: number) => void): Promise<string> {
  const h = new Sha256();
  for (let at = 0; at < file.size; at += SLICE) {
    signal.throwIfAborted();
    h.update(await slice(file, at, at + SLICE));
    onProgress(Math.min(at + SLICE, file.size));
  }
  return h.hex();
}

async function slice(file: File, from: number, to: number): Promise<Uint8Array> {
  try {
    return new Uint8Array(await file.slice(from, to).arrayBuffer());
  } catch {
    throw new FileError("The file on your device cannot be read. It may have been changed or moved since you chose it: choose it again.", false, "unreadable");
  }
}

/** All of it, whatever is lost on the way: after a failure the server says where the next part starts. */
async function inParts(path: string, file: File, exclusive: boolean, signal: AbortSignal, show: (u: Partial<Upload>) => void): Promise<void> {
  if (exclusive) {
    const there = await unless(signal, core.file("stat", path).catch((e) => {
      if (e instanceof FileError && e.code === "not_found") return null;
      throw e;
    }));
    if (there) throw new FileError(refusal("exists"), false, "exists"); // before all of it is sent for nothing
  }
  const most = await unless(signal, largest());
  if (file.size > most) throw new FileError(refusal(`too_large: ${file.size} bytes, at most ${most} in one file`), false, "too_large");
  const named = async (): Promise<Ticket> => {
    show({ state: "reading", done: 0 });
    const sha256 = await hash(file, signal, (done) => show({ done }));
    const before = tickets().find((t) => t.path === path && t.size === file.size && t.sha256 === sha256);
    return before ?? { upload: randomId(), path, size: file.size, sha256, at: 0 };
  };
  let ticket = await named();
  let changed = false;
  const transfer = async (): Promise<void> => {
    for (let failures = 0; ; ) {
      signal.throwIfAborted();
      try {
        const s = await unless(signal, ask<Status>("write_status", ticket));
        keep(ticket, true);
        let next = s.next;
        show({ state: "sending", done: next });
        while (!s.ended && next < file.size) {
          signal.throwIfAborted();
          const data = toBase64(await slice(file, next, Math.min(next + s.part_bytes, file.size)));
          ({ next } = await ask<{ next: number }>("write_part", ticket, { offset: next, data }, data.length));
          failures = 0;
          keep(ticket, true);
          show({ done: next });
        }
        signal.throwIfAborted();
        show({ state: "finishing" });
        await ask("write_end", ticket, exclusive ? { exclusive } : {});
        return keep(ticket, false);
      } catch (e) {
        if (e instanceof Unreachable || e instanceof SignedOut) {
          await sleep(1_000, signal); // waited out, as the banner says
          continue;
        }
        if (!(e instanceof FileError) || e.code === "unreadable") throw e;
        if (e.code.startsWith("wrong_sha256")) {
          keep(ticket, false);
          if (changed) throw new FileError("The file is being changed while it is sent. Try again when it is finished.", false, "unreadable");
          changed = true;
          ticket = { ...(await named()), upload: randomId() };
          continue;
        }
        if (isFinal(e.code)) {
          if (/^(conflict|beyond_size|bad_request)/.test(e.code)) {
            keep(ticket, false);
            void ask("write_cancel", ticket).catch(() => {});
          }
          if (e.code === "exists") keep(ticket, false);
          throw e;
        }
        if (++failures > TRIES) throw e;
        await sleep(Math.min(500 * failures, 3_000), signal);
      }
    }
  };
  try {
    await (navigator.locks ? navigator.locks.request(lockOf(ticket), { ifAvailable: true }, transfer) : transfer());
  } catch (e) {
    if (signal.aborted && get().me) {
      keep(ticket, false);
      await ask("write_cancel", ticket).catch(() => {}); // what is left of it goes after a day
    }
    throw e;
  }
}

// ---- what the person sees of them ------------------------------------------------------------------

const change = (key: string, f: Partial<Upload>) => set((s) => ({ uploads: s.uploads.map((u) => (u.key === key ? { ...u, ...f } : u)) }));
const drop = (key: string) => set((s) => ({ uploads: s.uploads.filter((u) => u.key !== key) }));

/** Sends the files to the folder, one after another; `then` after each that arrived. */
export function upload(dir: string, files: Iterable<File>, then: () => void): void {
  for (const file of files) {
    const key = randomId();
    const path = `${dir}/${file.name}`;
    set((s) => ({ uploads: [...s.uploads.filter((u) => u.state !== "done" && !(u.state === "cut" && u.path === path)), { key, dir, path, name: file.name, size: file.size, file, state: "waiting", done: 0 }] }));
    void run(key, false, then);
  }
}

export async function run(key: string, replace: boolean, then: () => void): Promise<void> {
  const stop = new AbortController();
  stops.set(key, stop);
  change(key, { state: "waiting", error: undefined, replace });
  const u = get().uploads.find((x) => x.key === key)!;
  try {
    await one(async () => {
      stop.signal.throwIfAborted();
      const file = u.file!;
      const fields = file.size <= SINGLE ? writeFields(await slice(file, 0, file.size)) : null;
      if (!fields) return inParts(u.path, file, !replace, stop.signal, (f) => !stop.signal.aborted && change(key, f));
      change(key, { state: "sending", done: 0 });
      await core.file("write", u.path, { ...fields, ...(replace ? {} : { exclusive: true }) }, file.size);
    });
    change(key, { state: "done", done: u.size });
    then();
  } catch (e) {
    if (stop.signal.aborted) return drop(key);
    if (e instanceof FileError && e.code === "exists") return change(key, { state: "exists" });
    change(key, { state: "failed", error: message(e) });
  } finally {
    if (stops.get(key) === stop) stops.delete(key);
  }
}

/** Stops it and forgets what was sent. A part under way is waited for, so that none comes after. */
export function cancel(u: Upload): void {
  const stop = stops.get(u.key);
  if (stop) {
    stop.abort(stopped());
    return u.state === "waiting" ? drop(u.key) : change(u.key, { state: "stopping" });
  }
  drop(u.key);
  for (const t of tickets().filter((t) => t.path === u.path && t.size === u.size)) {
    keep(t, false);
    void ask("write_cancel", t).catch(() => {});
  }
}

/** The uploads to this folder that a reload or a closed page cut off. */
export async function findCut(dir: string): Promise<void> {
  const held = new Set((await navigator.locks?.query?.())?.held?.map((l) => l.name)); // another tab may be at it
  for (const t of tickets()) {
    if (!t.path.startsWith(`${dir}/`) || t.path.slice(dir.length + 1).includes("/") || held.has(lockOf(t))) continue;
    if (get().uploads.some((u) => u.path === t.path && u.state !== "done")) continue;
    const s = await ask<Status>("write_status", t).catch(() => null);
    if (!s) continue;
    if (s.ended || s.next === 0) keep(t, false);
    else if (!get().uploads.some((u) => u.path === t.path)) set((x) => ({ uploads: [...x.uploads, { key: t.upload, dir, path: t.path, name: t.path.slice(dir.length + 1), size: t.size, file: null, state: "cut", done: s.next }] }));
  }
}
