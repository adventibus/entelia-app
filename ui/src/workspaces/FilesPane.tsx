// The person's own folder in the Workspace. The API lists names only: what a name is, and how large,
// is asked for each (the first ones shown; the others when they are opened).
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../components/Button";
import { Confirm } from "../components/Confirm";
import { Icon } from "../components/Icon";
import { IconButton } from "../components/IconButton";
import { Markdown } from "../components/Markdown";
import { asText, imageType, MARKDOWN_MAX, OPENS_BY_ITSELF, save, SINGLE, size } from "../lib/files";
import { formatRoute, go } from "../lib/route";
import { Page } from "../shell/Page";
import { core, FileError } from "../store/core";
import { useApp, type Upload } from "../store/state";
import { cancel, findCut, largest, run, upload } from "../store/uploads";
import { message } from "../store/words";

interface Stat {
  kind: "file" | "dir";
  size?: number;
}

const STATS = 60;

export function FilesPane({ path }: { path: string }) {
  const me = useApp((s) => s.me!);
  const root = me.home.replace(/\/[^/]+$/, "");
  const full = path ? `${root}/${path}` : root;
  const [stat, setStat] = useState<Stat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let on = true;
    setStat(null);
    setError(null);
    (path ? core.file<{ kind: "file" | "dir"; size?: number }>("stat", full) : Promise.resolve<Stat>({ kind: "dir" })).then(
      (s) => on && setStat(s),
      (e) => on && setError(e instanceof FileError && e.code === "not_found" ? "There is no such file or folder (any more)." : message(e)),
    );
    return () => {
      on = false;
    };
  }, [full, path, round]);
  const up = path.split("/").slice(0, -1).join("/");
  const back = path ? () => go({ pane: "files", path: up }) : undefined;
  if (error)
    return (
      <Page title={path || "Files"} {...(back ? { back } : {})}>
        <div className="column">
          <p className="empty" role="alert">
            {error}
          </p>
          <Button onClick={() => setRound((n) => n + 1)}>Try again</Button>
        </div>
      </Page>
    );
  if (stat?.kind === "file") return <FileView key={full} path={path} full={full} size={stat.size ?? 0} back={back!} />;
  return <Folder key={full} path={path} full={full} {...(back ? { back } : {})} />;
}

function Crumbs({ path }: { path: string }) {
  const parts = path ? path.split("/") : [];
  return (
    <nav aria-label="Folder" className="crumbs">
      <a href={formatRoute({ pane: "files", path: "" })}>Files</a>
      {parts.map((p, i) => (
        <span key={i}>
          <span aria-hidden="true">/</span>
          {i === parts.length - 1 ? <span aria-current="page">{p}</span> : <a href={formatRoute({ pane: "files", path: parts.slice(0, i + 1).join("/") })}>{p}</a>}
        </span>
      ))}
    </nav>
  );
}

const percent = (done: number, of: number): string => (of > 0 ? ` (${Math.floor((100 * done) / of)}%)` : "");

function uploadState(u: Upload): string | undefined {
  switch (u.state) {
    case "waiting":
      return "Waiting…";
    case "reading":
      return `Reading it here${percent(u.done, u.size)}…`;
    case "sending":
      return `Uploading${u.size > SINGLE ? percent(u.done, u.size) : ""}…`;
    case "finishing":
      return "Putting it in place…";
    case "stopping":
      return "Cancelling…";
    case "exists":
      return "A file of this name is here.";
    case "cut":
      return `Not finished${percent(u.done, u.size)}. Choose the same file again to go on.`;
    case "done":
      return "Uploaded";
    case "failed":
      return u.error;
  }
}

function Folder({ path, full, back }: { path: string; full: string; back?: () => void }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [stats, setStats] = useState<Record<string, Stat>>({});
  const [error, setError] = useState<string | null>(null);
  const uploads = useApp((s) => s.uploads).filter((u) => u.dir === full);
  const most = useApp((s) => s.maxFile);
  const [over, setOver] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const on = useRef(true);

  const load = useCallback(async () => {
    try {
      const list = (await core.names(full)).sort((a, b) => a.localeCompare(b));
      if (!on.current) return;
      setNames(list);
      setError(null);
      await Promise.all(
        list.slice(0, STATS).map(async (n) => {
          const s = await core.file<{ kind: "file" | "dir"; size?: number }>("stat", `${full}/${n}`).catch(() => null);
          if (s && on.current) setStats((m) => ({ ...m, [n]: s }));
        }),
      );
    } catch (e) {
      if (on.current) setError(message(e));
    }
  }, [full]);
  useEffect(() => {
    on.current = true;
    void load();
    return () => {
      on.current = false;
    };
  }, [load]);

  useEffect(() => {
    largest().catch(() => {}); // not known, it is not said
    findCut(full).catch(() => {});
  }, [full]);
  const arrived = () => on.current && void load();
  const add = (files: Iterable<File>) => upload(full, files, arrived);
  const sorted = names && [...names].sort((a, b) => Number(stats[b]?.kind === "dir") - Number(stats[a]?.kind === "dir"));

  return (
    <Page
      title={<Crumbs path={path} />}
      {...(back ? { back } : {})}
      actions={
        <Button onClick={() => picker.current?.click()}>
          <Icon name="upload" size={14} />
          Upload
        </Button>
      }
    >
      <div
        className={over ? "pane-scroll drop" : "pane-scroll"}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <div className="column">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            aria-label="Files to upload"
            onChange={(e) => {
              add(e.target.files ?? []);
              e.target.value = "";
            }}
          />
          <p className="meta hint">{over ? "Let go to upload here." : `Drop files here, or use Upload.${most === null ? "" : ` Up to ${size(most)} each.`}`}</p>
          {uploads.length > 0 && (
            <ul className="rows" aria-label="Uploads">
              {uploads.map((u) => (
                <li key={u.key} className="row">
                  <span className="row-name ellipsis">{u.name}</span>
                  <span className={u.state === "failed" ? "row-state bad num" : "row-state num"} role="status">
                    {uploadState(u)}
                  </span>
                  {u.state === "exists" && (
                    <Button small onClick={() => void run(u.key, true, arrived)}>
                      Replace it
                    </Button>
                  )}
                  {u.state === "failed" && (
                    <Button small onClick={() => void run(u.key, u.replace ?? false, arrived)}>
                      Try again
                    </Button>
                  )}
                  {!["done", "stopping", "finishing"].includes(u.state) && (
                    <Button small aria-label={`Cancel ${u.name}`} onClick={() => cancel(u)}>
                      Cancel
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {error && (
            <div className="empty" role="alert">
              <p>{error}</p>
              <Button onClick={() => void load()}>Try again</Button>
            </div>
          )}
          {!names && !error && <p className="empty">Reading the folder…</p>}
          {names?.length === 0 && <p className="empty">This folder is empty.</p>}
          {sorted && sorted.length > 0 && (
            <ul className="rows" aria-label="Files and folders">
              {sorted.map((n) => (
                <li key={n}>
                  {asking === n ? (
                    <Confirm
                      text={`Delete ${n}? This cannot be undone.`}
                      action="Delete"
                      onClose={() => setAsking(null)}
                      onConfirm={async () => {
                        await core.file("delete", `${full}/${n}`);
                        await load();
                      }}
                    />
                  ) : (
                    <div className="row">
                      <Icon name={stats[n]?.kind === "dir" ? "folder" : "file"} className={stats[n] ? "row-icon" : "row-icon row-unknown"} />
                      <a className="row-name ellipsis" href={formatRoute({ pane: "files", path: path ? `${path}/${n}` : n })}>
                        {n}
                      </a>
                      <span className="row-state num">{stats[n]?.kind === "file" ? size(stats[n].size ?? 0) : ""}</span>
                      {stats[n]?.kind === "file" && <IconButton icon="trash" label={`Delete ${n}`} className="row-action" onClick={() => setAsking(n)} />}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Page>
  );
}

function FileView({ path, full, size: bytes, back }: { path: string; full: string; size: number; back: () => void }) {
  const name = path.split("/").at(-1)!;
  const [file, setFile] = useState<Blob | null>(null);
  const [data, setData] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [raw, setRaw] = useState(false);
  const [asking, setAsking] = useState(false);
  const small = bytes <= OPENS_BY_ITSELF;
  const [wanted, setWanted] = useState(small);
  const [round, setRound] = useState(0);
  const [progress, setProgress] = useState<[done: number, of: number] | null>(null);
  useEffect(() => {
    if (!wanted) return;
    const stop = new AbortController(); // leaving the page ends the reading
    setError(null);
    setProgress(null);
    core.readWhole(full, bytes, (done, of) => !stop.signal.aborted && setProgress([done, of]), stop.signal).then(
      async (b) => {
        const shown = small ? new Uint8Array(await b.arrayBuffer()) : null;
        if (stop.signal.aborted) return;
        if (shown) {
          setFile(b);
          return setData(shown);
        }
        save(name, b);
        setWanted(false);
      },
      (e) => !stop.signal.aborted && setError(message(e)),
    );
    return () => stop.abort(new DOMException("left", "AbortError"));
  }, [full, wanted, round]); // eslint-disable-line
  const type = imageType(name);
  useEffect(() => {
    if (!data || !type) return;
    const url = URL.createObjectURL(new Blob([data], { type }));
    setImage(url);
    return () => URL.revokeObjectURL(url);
  }, [data, type]);
  const text = data && !type ? asText(data) : null;
  const markdown = text !== null && text.length <= MARKDOWN_MAX && /\.(md|markdown)$/i.test(name);
  return (
    <Page
      title={<Crumbs path={path} />}
      back={back}
      actions={
        <>
          {markdown && <Button onClick={() => setRaw(!raw)}>{raw ? "Show formatted" : "Show source"}</Button>}
          <IconButton icon="download" label="Download" disabled={small ? !file : wanted} onClick={() => (file ? save(name, file) : setWanted(true))} />
          <IconButton icon="trash" label="Delete" onClick={() => setAsking(true)} />
        </>
      }
    >
      {asking && (
        <Confirm
          text={`Delete ${name}? This cannot be undone.`}
          action="Delete"
          onClose={() => setAsking(false)}
          onConfirm={async () => {
            await core.file("delete", full);
            back();
          }}
        />
      )}
      <div className="pane-scroll">
        <div className="column wide">
          <p className="meta num">{size(data?.length ?? bytes)}</p>
          {!small && !wanted && (
            <div className="empty">
              <p>This file is too large to show here.</p>
              <Button onClick={() => setWanted(true)}>Download it</Button>
            </div>
          )}
          {error && (
            <div className="empty" role="alert">
              <p>{error}</p>
              {!data && wanted && <Button onClick={() => setRound((n) => n + 1)}>Try again</Button>}
            </div>
          )}
          {wanted && !data && !error && (
            <div className="empty">
              <p className="num" role="status">
                Reading the file{progress && progress[0] < progress[1] ? percent(...progress) : ""}…
              </p>
              {!small && <Button onClick={() => setWanted(false)}>Cancel</Button>}
            </div>
          )}
          {image && <img className="file-image" src={image} alt={name} onError={() => setError("This image cannot be shown. You can download it.")} />}
          {text !== null && (markdown && !raw ? <Markdown text={text} /> : <pre className="file-text selectable" tabIndex={0}>{text || "The file is empty."}</pre>)}
          {data && !type && text === null && <p className="empty">This is not text or an image. Download it to open it.</p>}
        </div>
      </div>
    </Page>
  );
}
