// Tokens: listed for admins only (the engine refuses the list to anyone else, and then this hides).
import { useData } from "../../store/data";
import { ui } from "../../store/ui";
import { Button } from "../../components/Button";
import { Group, Row } from "./Group";

export function TokensSection() {
  const tokens = useData((s) => s.tokens);
  const error = useData((s) => s.errors.tokens);
  if (error || !tokens) return null;
  return (
    <Group title="Tokens" footer={<Button onClick={() => ui.openSheet("newToken")}>New Token…</Button>}>
      {tokens.length ? (
        tokens.map((t) => (
          <Row key={t.name} label={t.name}>
            <span>{t.worker ? "Worker" : t.scopes.map((s) => s[0]!.toUpperCase() + s.slice(1)).join(", ")}</span>
            <Button small variant="destructive" onClick={() => ui.openSheet("revokeToken", { name: t.name })}>
              Revoke…
            </Button>
          </Row>
        ))
      ) : (
        <Row label="No tokens">
          <span>Loopback requests act as the operator.</span>
        </Row>
      )}
    </Group>
  );
}
