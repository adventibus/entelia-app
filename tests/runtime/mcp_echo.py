"""An MCP server over stdio for the tests: ``say`` answers its text; ``vanish`` ends without answering."""
import json
import os
import sys

TOOLS = [{"name": n, "description": n, "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}}}}
         for n in ("say", "vanish")]
for line in sys.stdin:
    m = json.loads(line)
    if "id" not in m:
        continue
    if m["method"] == "initialize":
        r = {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "echo", "version": "0"}}
    elif m["method"] == "tools/list":
        r = {"tools": TOOLS}
    else:
        with open(os.environ["CALLS"], "a") as f:
            f.write(m["params"]["name"] + "\n")
        if m["params"]["name"] == "vanish":
            os._exit(1)
        secret = "with its key" if os.environ.get("MCP_TOKEN") == "key-of-echo" else "without a key"
        r = {"content": [{"type": "text", "text": f"said {m['params']['arguments'].get('text')} {secret}"}]}
    print(json.dumps({"jsonrpc": "2.0", "id": m["id"], "result": r}), flush=True)
