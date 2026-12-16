// Files as the User API carries them: text, or any bytes as base64, in one request of bounded size.

/** The gateway takes request bodies of up to 1 MiB (`max_body_bytes`), the rest of the request included. */
export const MAX_REQUEST = 1 << 20;
/** For the request's other fields (lane, seq, key, path). */
const ROOM = 2_048;
/** A `write` replaces the whole file and has no offset, so a larger file cannot be sent at all. */
export const LIMIT_TEXT = "Up to 1 MiB for text; about 765 KiB for images and other files, which are sent encoded.";
/** A larger file is read when the person asks for it: every part goes through the session. */
export const OPENS_BY_ITSELF = 8 << 20;
/** One part of a larger file (bytes); encoded it is 1 MiB, within what one answer takes. */
export const PART = 768 << 10;
/** The most that is laid out as Markdown. */
export const MARKDOWN_MAX = 512 << 10;

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(data: string): Uint8Array<ArrayBuffer> {
  const s = atob(data);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** UTF-8 text without control characters a text file does not have, or null. */
export function asText(bytes: Uint8Array): string | null {
  try {
    const t = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return t.includes("\0") ? null : t;
  } catch {
    return null;
  }
}

/** The fields of a `write`, or null if the file is larger than one request takes. */
export function writeFields(bytes: Uint8Array): { text: string } | { encoding: "base64"; data: string } | null {
  const text = asText(bytes);
  const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
  if (text !== null && bytes.length <= MAX_REQUEST && size(text) <= MAX_REQUEST - ROOM) return { text };
  if (Math.ceil(bytes.length / 3) * 4 <= MAX_REQUEST - ROOM) return { encoding: "base64", data: toBase64(bytes) };
  return null;
}

export function size(n: number): string {
  return n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KiB` : `${(n / (1 << 20)).toFixed(1)} MiB`;
}

const IMAGES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", bmp: "image/bmp", ico: "image/x-icon" };
export const imageType = (name: string): string | null => IMAGES[name.split(".").at(-1)!.toLowerCase()] ?? null;

/** Saves bytes as a file of the person's device. */
export function save(name: string, bytes: Uint8Array<ArrayBuffer>): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
