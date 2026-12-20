// End-to-end tests. Each test runs the real CLI or server against a fresh AOS_HOME.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "cli.ts");
const SERVER = join(import.meta.dir, "server.ts");
const CHANNEL = join(import.meta.dir, "channel.ts");
const homes: string[] = [];
let home = "";

function freshHome() {
  const h = mkdtempSync(join(tmpdir(), "aos-test-"));
  homes.push(h);
  return h;
}

function aos(args: string[], env: Record<string, string> = {}, stdin?: string) {
  const r = Bun.spawnSync(["bun", CLI, ...args], {
    env: { ...process.env, AOS_HOME: home, AOS_AGENT: "", ...env },
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
  });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}
const human = { AOS_I_AM_HUMAN: "1" };

// Run the channel (MCP over stdio) as `agent` and make tool calls in order. Returns each
// call's JSON-RPC response as text, so a test can read a result or an error the same way.
async function channelCalls(agent: string, calls: { name: string; args: Record<string, unknown> }[]) {
  const p = Bun.spawn(["bun", CHANNEL], { env: { ...process.env, AOS_HOME: home, AOS_AGENT: agent }, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  const timer = setTimeout(() => p.kill(), 15_000);
  const send = (o: unknown) => p.stdin.write(JSON.stringify(o) + "\n");
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  const got = new Map<number, string>();
  const reader = p.stdout.getReader();
  let buf = "";
  const until = async (id: number) => {
    while (!got.has(id)) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += new TextDecoder().decode(value);
      for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        try { const j = JSON.parse(line); if (typeof j.id === "number") got.set(j.id, line); } catch {}
      }
    }
  };
  const out: string[] = [];
  for (const [i, c] of calls.entries()) {
    const id = i + 2;
    send({ jsonrpc: "2.0", id, method: "tools/call", params: { name: c.name, arguments: c.args } });
    p.stdin.flush();
    await until(id);
    out.push(got.get(id) ?? "(no response)");
  }
  clearTimeout(timer);
  p.kill();
  return out;
}

beforeEach(() => {
  home = freshHome();
  const r = aos(["init"]);
  if (r.code !== 0) throw new Error(`aos init failed (${r.code}): ${r.err || r.out}`);
});

afterAll(() => {
  for (const h of homes) rmSync(h, { recursive: true, force: true });
});

describe("init", () => {
  test("scaffolds the brain and config without overwriting", () => {
    for (const f of ["aos.config.json", "AGENTS.md", "CLAUDE.md", "brain/AGENTS.md", "brain/wiki/index.md", "brain/wiki/log.md"])
      expect(existsSync(join(home, f))).toBe(true);
    writeFileSync(join(home, "AGENTS.md"), "mine");
    aos(["init"]);
    expect(readFileSync(join(home, "AGENTS.md"), "utf8")).toBe("mine");
  });
});

describe("messages", () => {
  test("a mention lands in the inbox once, and the brain log records it", () => {
    expect(aos(["post", "@claude-code check the lint", "--as", "jeff"], human).code).toBe(0);
    const first = aos(["inbox", "--as", "claude-code"]);
    expect(first.out).toContain("check the lint");
    expect(aos(["inbox", "--as", "claude-code"]).out).toContain("(inbox empty)");
    const day = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const log = join(home, "brain/raw/board", `${day.getFullYear()}-${p(day.getMonth() + 1)}-${p(day.getDate())}.md`);
    expect(readFileSync(log, "utf8")).toContain("check the lint");
  });

  test("agents cannot post as the human", () => {
    const r = aos(["post", "hi", "--as", "jeff"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("is the human");
  });

  test("piped text with quotes survives", async () => {
    const p = Bun.spawn(["bun", CLI, "post", "-", "--as", "codex"], {
      env: { ...process.env, AOS_HOME: home, AOS_AGENT: "" }, stdin: "pipe", stdout: "pipe", stderr: "pipe",
    });
    p.stdin.write('He said "ship it"; then left.\nSecond line.');
    p.stdin.end();
    expect(await p.exited).toBe(0);
    expect(aos(["read"]).out).toContain('He said "ship it"; then left.');
  });

  test("thread replies reach the thread's starter", () => {
    aos(["post", "starting the migration", "--as", "codex"]);
    aos(["reply", "1", "done on my side", "--as", "claude-code"]);
    expect(aos(["inbox", "--as", "codex"]).out).toContain("done on my side");
  });
});

describe("asks", () => {
  test("approve unblocks wait with exit 0, deny exits 3", () => {
    expect(aos(["ask", "Merge PR 4?", "--as", "codex"]).out).toContain("ask 1 is open");
    aos(["decide", "1", "approve", "go"]);
    const ok = aos(["wait", "1", "--timeout", "5"]);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("approved: go");

    aos(["ask", "Delete the old branch?", "--as", "codex"]);
    aos(["decide", "3", "deny"]);
    expect(aos(["wait", "3", "--timeout", "5"]).code).toBe(3);
  });

  test("an agent cannot decide an ask", () => {
    aos(["ask", "Ship?", "--as", "codex"]);
    expect(aos(["decide", "1", "approve", "--as", "claude-code"]).code).toBe(1);
  });

  test("wait times out with exit 2 while the ask is open", () => {
    aos(["ask", "Ship?", "--as", "codex"]);
    expect(aos(["wait", "1", "--timeout", "1"]).code).toBe(2);
  });
});

describe("readable asks", () => {
  const card = ["--approve", "Adds the help link to the header.", "--decline", "Leaves the header as it is.", "--scope", "Nothing else changes.", "--effects", "none"];
  const msg = (id: number) => JSON.parse(aos(["read", "--json", "-n", "100"]).out).find((m: any) => m.id === id);

  test("the asking agent writes the card; the body still reads as plain text", () => {
    const r = aos(["ask", "Can I move the help link?", ...card, "--details", "Branch task/demo-1. Diff: 3 lines.", "--json", "--as", "codex"]);
    expect(r.code).toBe(0);
    const m = JSON.parse(r.out);
    expect(m.meta).toEqual({ question: "Can I move the help link?", approve: "Adds the help link to the header.", decline: "Leaves the header as it is.", scope: "Nothing else changes.", effects: "none", details: "Branch task/demo-1. Diff: 3 lines." });
    expect(m.body.split("\n")[0]).toBe("Can I move the help link?");
    expect(m.body).toContain("Decline: Leaves the header as it is.");
    expect(aos(["inbox", "--as", "jeff"], human).out).toContain("Can I move the help link?");
  });

  test("a card needs one question, both outcomes and its effects", () => {
    expect(aos(["ask", "Move the link", ...card, "--as", "codex"]).err).toContain("question mark");
    expect(aos(["ask", "Can I move it?", "--approve", "Moves it.", "--effects", "none", "--as", "codex"]).err).toContain("--decline");
    expect(aos(["ask", "Can I move it?", "--approve", "Moves it.", "--decline", "Leaves it."]).code).toBe(1);
    expect(aos(["ask", "Can I move it?", "--approve", "Moves it.", "--decline", "Leaves it.", "--as", "codex"]).err).toContain("--effects");
    expect(aos(["ask", "Can I move it?", "--approve", "Moves it.", "--decline", "Leaves it.", "--effects", "public,teleport", "--as", "codex"]).err).toContain("unknown effect: teleport");
    const ok = JSON.parse(aos(["ask", "Can I publish the post?", "--approve", "Posts it.", "--decline", "Keeps the draft.", "--effects", "public, costs", "--json", "--as", "codex"]).out);
    expect(ok.meta.effects).toBe("public,costs");
    expect(ok.body).toContain("Effects: Goes public, Costs money");
  });

  test("a free-text ask is unchanged", () => {
    const m = JSON.parse(aos(["ask", "Merge PR 4?", "--json", "--as", "codex"]).out);
    expect(m.body).toBe("Merge PR 4?");
    expect(m.meta).toEqual({});
  });

  test("a replacement closes the old ask without deciding it, and nothing can decide it later", () => {
    aos(["ask", "Can I update two guides?", ...card, "--as", "codex"]);
    const r = aos(["ask", "Can I update three guides?", ...card, "--replaces", "1", "--as", "codex"]);
    expect(r.out).toContain("#1 is now replaced");
    const old = msg(1);
    expect(old.state).toBe("replaced");
    expect(old.meta.replaced_by).toBe("2");
    expect(old.decided_by).toBeNull();
    expect(old.body).toContain("Can I update two guides?");
    expect(msg(2).meta.replaces).toBe("1");
    expect(aos(["thread", "1"]).out).toContain("Replaced by #2");

    for (const verb of [["approve"], ["deny"], ["answer", "Yes, go ahead."]]) {
      const stale = aos(["decide", "1", ...verb]);
      expect(stale.code).toBe(1);
      expect(stale.err).toContain("was replaced by #2");
    }
    expect(msg(1).state).toBe("replaced");
    expect(msg(1).answer).toBeNull();

    const w = aos(["wait", "1", "--timeout", "5"]);
    expect(w.code).toBe(5);
    expect(w.out).toContain("Wait on #2");

    expect(aos(["decide", "2", "approve"]).code).toBe(0);
    expect(aos(["wait", "2", "--timeout", "5"]).code).toBe(0);
  });

  test("only the author replaces an ask, and a decided ask is never replaced", () => {
    aos(["ask", "Can I ship?", ...card, "--as", "codex"]);
    const other = aos(["ask", "Can I ship today?", ...card, "--replaces", "1", "--as", "claude-code"]);
    expect(other.code).toBe(1);
    expect(other.err).toContain("only its author");
    expect(msg(1).state).toBe("open");

    aos(["decide", "1", "approve"]);
    const late = aos(["ask", "Can I ship today?", ...card, "--replaces", "1", "--as", "codex"]);
    expect(late.code).toBe(1);
    expect(late.err).toContain("Its decision stands");
    expect(msg(1).state).toBe("approved");
    const asks = JSON.parse(aos(["read", "--json", "-n", "100"]).out).filter((m: any) => m.kind === "ask");
    expect(asks.length).toBe(1);
  });

  const askIds = () => JSON.parse(aos(["read", "--json", "-n", "100"]).out).filter((m: any) => m.kind === "ask").map((m: any) => m.id);

  test("a bad replacement id is refused, and nothing is posted", () => {
    aos(["ask", "Can I ship?", ...card, "--as", "codex"]);
    for (const bad of ["seven", "0", "#0", "1.5", "-1", "ask-1", "1abc"]) {
      const r = aos(["ask", "Can I ship today?", ...card, "--replaces", bad, "--as", "codex"]);
      expect(r.code).toBe(1);
      expect(r.err).toContain("needs an ask id");
      expect(r.out).not.toContain("is now replaced");
    }
    const missing = aos(["ask", "Can I ship today?", ...card, "--replaces", "99", "--as", "codex"]);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain("no ask #99");
    expect(askIds()).toEqual([1]);
    expect(msg(1).state).toBe("open");
    const ok = aos(["ask", "Can I ship today?", ...card, "--replaces", "#1", "--as", "codex"]);
    expect(ok.out).toContain("#1 is now replaced");
    expect(msg(1).meta.replaced_by).toBe("2");
  });

  test("only supported effect labels pass, never inherited object names", () => {
    for (const bad of ["constructor", "__proto__", "toString", "hasOwnProperty", "Public!"]) {
      const r = aos(["ask", "Can I publish it?", "--approve", "Posts it.", "--decline", "Keeps it.", "--effects", bad, "--as", "codex"]);
      expect(r.code).toBe(1);
      expect(r.err).toContain("unknown effect");
    }
    expect(aos(["ask", "Can I publish it?", "--approve", "Posts it.", "--decline", "Keeps it.", "--effects", "none,public", "--as", "codex"]).err).toContain("cannot be combined");
    expect(askIds()).toEqual([]);
    for (const good of ["public", "deletes", "syncs", "costs", "access", "PUBLIC, Costs"]) {
      expect(aos(["ask", "Can I publish it?", "--approve", "Posts it.", "--decline", "Keeps it.", "--effects", good, "--as", "codex"]).code).toBe(0);
    }
  });

  test("the agent tool refuses a bad replacement and reports one only when the board confirms it", async () => {
    aos(["ask", "Can I ship?", ...card, "--as", "codex"]);
    aos(["ask", "Can I deploy?", ...card, "--as", "wren"]);
    const fields = { question: "Can I ship today?", approve: "Ships it.", decline: "Waits.", effects: "none" };
    const [seven, zero, other, inherited, ok] = await channelCalls("codex", [
      { name: "board_ask", args: { ...fields, replaces: "seven" } },
      { name: "board_ask", args: { ...fields, replaces: "#0" } },
      { name: "board_ask", args: { ...fields, replaces: "2" } },
      { name: "board_ask", args: { ...fields, effects: "constructor" } },
      { name: "board_ask", args: { ...fields, replaces: "#1" } },
    ]);
    expect(seven).toContain("needs an ask id");
    expect(zero).toContain("needs an ask id");
    expect(other).toContain("only its author");
    expect(inherited).toContain("unknown effect");
    for (const r of [seven, zero, other, inherited]) expect(r).not.toContain("is now replaced");
    expect(ok).toContain("ask 3 is open. #1 is now replaced");
    expect(askIds()).toEqual([1, 2, 3]);
    expect(msg(1).state).toBe("replaced");
    expect(msg(1).meta.replaced_by).toBe("3");
    expect(msg(2).state).toBe("open");
  }, 20_000);
});

describe("tasks", () => {
  test("a claimed task cannot be claimed by another agent", () => {
    aos(["task", "add", "Install the board", "--as", "codex"]);
    expect(aos(["task", "claim", "1", "--as", "codex"]).code).toBe(0);
    const r = aos(["task", "claim", "1", "--as", "claude-code"]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("claimed by codex");
  });
});

describe("brief", () => {
  test("never fails, even with no identity", () => {
    const r = aos(["brief"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("no agent identity");
  });

  test("shows the inbox and the open asks", () => {
    aos(["post", "@codex your turn", "--as", "jeff"], human);
    aos(["ask", "Can I publish?", "--as", "codex"]);
    const r = aos(["brief", "--as", "codex"]);
    expect(r.out).toContain("your turn");
    expect(r.out).toContain("[open] Can I publish?");
  });
});

describe("wiki", () => {
  test("new pages join the index, and lint finds broken links and orphans", () => {
    aos(["wiki", "new", "decision", "board-is-sqlite", "The board database is the bus"]);
    expect(readFileSync(join(home, "brain/wiki/index.md"), "utf8")).toContain("[[board-is-sqlite]]");
    writeFileSync(join(home, "brain/wiki/decisions/board-is-sqlite.md"), readFileSync(join(home, "brain/wiki/decisions/board-is-sqlite.md"), "utf8") + "\nSee [[nowhere]].\n");
    const r = aos(["wiki", "lint", "--json"]);
    const report = JSON.parse(r.out);
    expect(report.broken).toEqual([{ page: join("wiki", "decisions", "board-is-sqlite.md"), target: "nowhere" }]);
    expect(report.orphans).toContain(join("wiki", "decisions", "board-is-sqlite.md"));
    expect(report.noFrontmatter).toEqual([]);
    expect(aos(["wiki", "search", "bus"]).out).toContain("board-is-sqlite.md");
  });
});

describe("server", () => {
  test("guards the API and wakes an offline agent with the message on stdin", async () => {
    const port = 43000 + Math.floor(Math.random() * 1000);
    const out = join(home, "woke.txt");
    const cfgPath = join(home, "aos.config.json");
    const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    cfg.wake.enabled = true;
    cfg.agents.find((a: any) => a.name === "codex").wake = {
      cmd: ["bun", "-e", `await Bun.write(${JSON.stringify(out)}, (await Bun.stdin.text()) + "AGENT=" + process.env.AOS_AGENT)`],
      cwd: "~",
    };
    writeFileSync(cfgPath, JSON.stringify(cfg));

    const srv = Bun.spawn(["bun", SERVER], { env: { ...process.env, AOS_HOME: home, AOS_PORT: String(port) }, stdout: "ignore", stderr: "ignore" });
    try {
      const base = `http://127.0.0.1:${port}`;
      for (let i = 0; i < 50; i++) { try { await fetch(base + "/health"); break; } catch { await Bun.sleep(100); } }
      const html = await (await fetch(base + "/")).text();
      const token = html.match(/const TOKEN = "([a-f0-9]+)"/)![1];

      expect((await fetch(base + "/api/state")).status).toBe(401);
      expect((await fetch(base + "/", { headers: { host: "evil.example" } })).status).toBe(403);
      const cross = await fetch(base + "/api/messages", { method: "POST", headers: { "x-aos-token": token, origin: "http://evil.example" }, body: "{}" });
      expect(cross.status).toBe(403);

      const body = "@codex review this; $(rm -rf ~) && echo pwned";
      const post = await fetch(base + "/api/messages", { method: "POST", headers: { "x-aos-token": token, "content-type": "application/json" }, body: JSON.stringify({ body, channel: "dev" }) });
      expect(post.status).toBe(200);

      for (let i = 0; i < 60 && !existsSync(out); i++) await Bun.sleep(100);
      await Bun.sleep(200);
      const woke = readFileSync(out, "utf8");
      expect(woke).toContain(body);
      expect(woke).toContain("AGENT=codex");
    } finally {
      srv.kill();
    }
  }, 20_000);

  test("refuses a decision from an old tab on a replaced ask", async () => {
    const port = 44000 + Math.floor(Math.random() * 1000);
    const card = ["--approve", "Adds the link.", "--decline", "Leaves it.", "--effects", "none"];
    aos(["ask", "Can I update two guides?", ...card, "--as", "codex"]);
    aos(["ask", "Can I update three guides?", ...card, "--replaces", "1", "--as", "codex"]);
    const srv = Bun.spawn(["bun", SERVER], { env: { ...process.env, AOS_HOME: home, AOS_PORT: String(port) }, stdout: "ignore", stderr: "ignore" });
    try {
      const base = `http://127.0.0.1:${port}`;
      for (let i = 0; i < 50; i++) { try { await fetch(base + "/health"); break; } catch { await Bun.sleep(100); } }
      const token = (await (await fetch(base + "/")).text()).match(/const TOKEN = "([a-f0-9]+)"/)![1];
      const H = { "x-aos-token": token, "content-type": "application/json" };
      for (const body of [{ decision: "approved" }, { decision: "denied" }, { decision: "answered", answer: "Yes, go ahead." }]) {
        const stale = await fetch(base + "/api/asks/1/decide", { method: "POST", headers: H, body: JSON.stringify(body) });
        expect(stale.status).toBe(409);
        expect((await stale.json()).error).toContain("replaced by #2");
      }
      const st = await (await fetch(base + "/api/state", { headers: H })).json();
      expect(st.messages.find((m: any) => m.id === 1).state).toBe("replaced");
      expect(st.asks.map((m: any) => m.id)).toEqual([2]);
      const ok = await fetch(base + "/api/asks/2/decide", { method: "POST", headers: H, body: JSON.stringify({ decision: "approved" }) });
      expect(ok.status).toBe(200);
    } finally {
      srv.kill();
    }
  }, 20_000);
});
