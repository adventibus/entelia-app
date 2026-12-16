// The person's credential. Two kinds (docs/plans/mvp.md §2): the local installation's bearer token,
// kept for the tab, and OpenID Connect tokens, kept in memory only.
export interface Auth {
  readonly kind: "token" | "oidc";
  /** The bearer to send now; null when there is none and the person has to sign in. */
  bearer(): Promise<string | null>;
  /** After a 401: whether another, renewed bearer is there to try. */
  renew(): Promise<boolean>;
  signOut(everywhere?: boolean): void;
}

const KEY = "entelia.token";

export class TokenAuth implements Auth {
  readonly kind = "token";

  constructor(
    private readonly store: Storage = sessionStorage,
    where: { hash: string; pathname: string; search: string } = location,
    replace: (url: string) => void = (url) => history.replaceState(null, "", url),
  ) {
    const m = /^#token=([^&]+)$/.exec(where.hash);
    if (m) {
      replace(where.pathname + where.search); // out of the address (and the history entry) at once
      let token = m[1]!;
      try {
        token = decodeURIComponent(token);
      } catch {
        // kept as written
      }
      store.setItem(KEY, token);
    }
  }

  get present(): boolean {
    return this.store.getItem(KEY) !== null;
  }

  use(token: string): void {
    this.store.setItem(KEY, token.trim());
  }

  bearer(): Promise<string | null> {
    return Promise.resolve(this.store.getItem(KEY));
  }

  renew(): Promise<boolean> {
    return Promise.resolve(false);
  }

  signOut(): void {
    this.store.removeItem(KEY);
  }
}
