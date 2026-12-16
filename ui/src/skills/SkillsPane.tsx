// The person's skills, <home>/skills/<name>/SKILL.md: instructions the agent loads when they fit.
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../components/Button";
import { Confirm } from "../components/Confirm";
import { TextArea } from "../components/Field";
import { Icon } from "../components/Icon";
import { Markdown } from "../components/Markdown";
import { formatRoute, go } from "../lib/route";
import { body, frontMatter, problem, SKILL_NAME } from "../lib/skill";
import { Page } from "../shell/Page";
import { core, FileError } from "../store/core";
import { useApp } from "../store/state";
import { message } from "../store/words";

interface Entry {
  folder: string;
  description: string | null;
  bad?: boolean;
}

const useDir = () => `${useApp((s) => s.me!).home}/skills`;
const NEXT = "New conversations can use it. In an open one, choose “Look for new tools and skills”.";

export function SkillsPane({ name }: { name?: string }) {
  return name ? <SkillView name={name} /> : <SkillList />;
}

function SkillList() {
  const dir = useDir();
  const [list, setList] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const names = (await core.names(dir)).filter((n) => SKILL_NAME.test(n));
      const read = await Promise.all(
        names.map(async (folder): Promise<Entry | null> => {
          try {
            const { text } = await core.file<{ text: string }>("read", `${dir}/${folder}/SKILL.md`);
            const meta = frontMatter(text);
            return meta ? { folder, description: meta.description } : { folder, description: null, bad: true };
          } catch (e) {
            if (e instanceof FileError && e.code === "not_found") return null; // a removed skill's empty folder
            return { folder, description: null };
          }
        }),
      );
      setList(read.filter((x) => x !== null));
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, [dir]);
  useEffect(() => void load(), [load]);
  return (
    <Page
      title="Skills"
      actions={
        !adding && (
          <Button onClick={() => setAdding(true)}>
            <Icon name="plus" size={14} />
            Add skill
          </Button>
        )
      }
    >
      <div className="pane-scroll">
        <div className="column">
          <p className="hint secondary">A skill tells the agent how you want a kind of work done. It reads the skill when the work calls for it.</p>
          {note && (
            <p className="hint" role="status">
              {note}
            </p>
          )}
          {adding && (
            <AddSkill
              taken={list?.map((s) => s.folder) ?? []}
              onClose={() => setAdding(false)}
              onAdded={(n) => {
                setAdding(false);
                setNote(`Added ${n}. ${NEXT}`);
                void load();
              }}
            />
          )}
          {error && (
            <div className="empty" role="alert">
              <p>{error}</p>
              <Button onClick={() => void load()}>Try again</Button>
            </div>
          )}
          {!list && !error && <p className="empty">Reading your skills…</p>}
          {list?.length === 0 && !adding && <p className="empty">You have no skills yet. Add one from a SKILL.md file.</p>}
          {list && list.length > 0 && (
            <ul className="rows" aria-label="Skills">
              {list.map((s) => (
                <li key={s.folder} className="row row-tall">
                  <Icon name="skill" className="row-icon" />
                  <div className="row-main">
                    <a className="row-name" href={formatRoute({ pane: "skills", name: s.folder })}>
                      {s.folder}
                    </a>
                    <span className={s.bad ? "row-text bad" : "row-text"}>{s.bad ? "The agent ignores it: its SKILL.md has no name and description." : s.description}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Page>
  );
}

function AddSkill({ taken, onAdded, onClose }: { taken: string[]; onAdded: (name: string) => void; onClose: () => void }) {
  const dir = useDir();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const why = text.trim() ? problem(text) : null;
  const meta = why ? null : frontMatter(text);
  const replaces = meta !== null && taken.includes(meta.name);
  const add = async () => {
    if (!meta) return;
    setBusy(true);
    setError(null);
    try {
      await core.file("write", `${dir}/${meta.name}/SKILL.md`, { text });
      onAdded(meta.name);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <div className="card-head">
        <label htmlFor="skill-text">SKILL.md</label>
        <Button small onClick={() => picker.current?.click()}>
          Choose a file…
        </Button>
        <input
          ref={picker}
          type="file"
          accept=".md,text/markdown"
          hidden
          aria-label="SKILL.md file"
          onChange={(e) => {
            void e.target.files?.[0]?.text().then(setText);
            e.target.value = "";
          }}
        />
      </div>
      <TextArea
        id="skill-text"
        rows={10}
        autoFocus
        value={text}
        aria-invalid={why !== null}
        placeholder={"---\nname: minutes\ndescription: Write the minutes of a meeting from notes.\n---\n\nWhat the agent should do…"}
        onChange={(e) => setText(e.target.value)}
      />
      {(error ?? why) && (
        <p className="bad" role="alert">
          {error ?? why}
        </p>
      )}
      {replaces && <p className="unsure">You already have {meta.name}. Adding this replaces its SKILL.md.</p>}
      <div className="card-actions">
        <Button disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="prominent" disabled={busy || !meta}>
          {replaces ? "Replace skill" : "Add skill"}
        </Button>
      </div>
    </form>
  );
}

/** Everything in the folder: the API deletes files, not folders. */
async function removeAll(dir: string): Promise<void> {
  for (const n of await core.names(dir)) {
    const s = await core.file<{ kind: string }>("stat", `${dir}/${n}`);
    if (s.kind === "dir") await removeAll(`${dir}/${n}`);
    else await core.file("delete", `${dir}/${n}`);
  }
}

function SkillView({ name }: { name: string }) {
  const dir = useDir();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    core.file<{ text: string }>("read", `${dir}/${name}/SKILL.md`).then(
      (r) => setText(r.text),
      (e) => setError(message(e)),
    );
  }, [dir, name]);
  const back = () => go({ pane: "skills" });
  return (
    <Page title={name} back={back} actions={<Button variant="destructive" onClick={() => setAsking(true)}>Remove</Button>}>
      {asking && (
        <Confirm
          text={`Remove ${name} and every file in its folder? This cannot be undone.`}
          action="Remove skill"
          onClose={() => setAsking(false)}
          onConfirm={async () => {
            await removeAll(`${dir}/${name}`);
            back();
          }}
        />
      )}
      <div className="pane-scroll">
        <div className="column">
          {error && (
            <p className="empty" role="alert">
              {error}
            </p>
          )}
          {text === null && !error && <p className="empty">Reading the skill…</p>}
          {text !== null && (
            <>
              <p className="hint secondary selectable">{frontMatter(text)?.description}</p>
              <Markdown text={body(text)} />
            </>
          )}
        </div>
      </div>
    </Page>
  );
}
