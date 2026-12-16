import { useState } from "react";
import { Button } from "../components/Button";
import { go } from "../lib/route";
import { Page } from "../shell/Page";
import { core } from "../store/core";
import { useApp } from "../store/state";
import { message } from "../store/words";
import { Composer } from "./Composer";

export function NewPane() {
  const error = useApp((s) => s.sessionError);
  const session = useApp((s) => s.session);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <Page title="New conversation">
      <div className="start">
        <div className="start-inner">
          <p className="start-text">Say what you want done. The agent works with your files and tools, and asks before it does what needs your approval.</p>
          {error && (
            <div className="sent-state" role="alert">
              <span className="bad">{error}</span> <Button small onClick={() => void core.enterSession()}>Try again</Button>
            </div>
          )}
          {failed && (
            <p className="sent-state bad" role="alert">
              {failed}
            </p>
          )}
          <Composer
            id="new"
            autoFocus
            placeholder="Write a message"
            onSend={async (text) => {
              setFailed(null);
              try {
                const key = await core.begin(text);
                go({ pane: "chat", key });
              } catch (e) {
                setFailed(message(e));
                throw e;
              }
            }}
          />
          {!session && !error && (
            <p className="meta" role="status">
              Starting your session…
            </p>
          )}
        </div>
      </div>
    </Page>
  );
}
