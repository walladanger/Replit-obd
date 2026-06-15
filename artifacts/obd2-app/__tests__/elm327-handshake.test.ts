import { ELM327 } from "@/services/elm327/ELM327";
import { ITransport } from "@/services/elm327/types";

const flush = () => Promise.resolve();

/**
 * Manual transport: the test pushes incoming chunks via `emit`. Sends are
 * recorded so we can assert on the command sequence.
 */
class ManualTransport implements ITransport {
  sent: string[] = [];
  private cb: ((chunk: string) => void) | null = null;
  send = jest.fn(async (data: string) => {
    this.sent.push(data);
  });
  onData(cb: (chunk: string) => void): void {
    this.cb = cb;
  }
  emit(chunk: string): void {
    this.cb?.(chunk);
  }
  disconnect(): void {}
}

/**
 * Auto-responding transport: replies to every command with a generic "OK>"
 * prompt on the next microtask, except for command indices listed in `suppress`
 * (used to simulate a clone that ignores the first command).
 */
class AutoTransport implements ITransport {
  sent: string[] = [];
  suppress = new Set<number>();
  private cb: ((chunk: string) => void) | null = null;
  send = jest.fn(async (data: string) => {
    const idx = this.sent.length;
    this.sent.push(data);
    if (this.suppress.has(idx)) return;
    const reply = data.trim().startsWith("ATZ") ? "ELM327 v1.5\r\r>" : "OK\r\r>";
    queueMicrotask(() => this.cb?.(reply));
  });
  onData(cb: (chunk: string) => void): void {
    this.cb = cb;
  }
  disconnect(): void {}
}

describe("ELM327 response assembly", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("resolves on the '>' prompt", async () => {
    const t = new ManualTransport();
    const elm = new ELM327(t);
    const p = elm.sendCommand("ATI");
    t.emit("ELM327 v1.5\r\r>");
    await expect(p).resolves.toContain("ELM327");
  });

  it("assembles a response that arrives across multiple chunks", async () => {
    const t = new ManualTransport();
    const elm = new ELM327(t);
    const p = elm.sendCommand("0902");
    t.emit("014\r0: 49 02 01 00 00 00\r");
    t.emit("1: 31 47 31 4A 43 35\r\r>");
    const res = await p;
    expect(res).toContain("49 02");
    expect(res).toContain("31 47 31 4A");
  });

  it("soft-resolves a complete line when no '>' prompt arrives", async () => {
    jest.useFakeTimers();
    const t = new ManualTransport();
    const elm = new ELM327(t);
    const p = elm.sendCommand("0100", 3000);
    t.emit("41 00 BE 3E B8 11\r"); // no terminating prompt
    jest.advanceTimersByTime(600); // quiet window elapses
    await expect(p).resolves.toContain("41 00");
  });

  it("does not soft-resolve on a partial line with no newline", async () => {
    jest.useFakeTimers();
    const t = new ManualTransport();
    const elm = new ELM327(t);
    const p = elm.sendCommand("0100", 3000);
    t.emit("41 00 BE"); // partial, no CR/LF
    jest.advanceTimersByTime(600);
    const settled = await Promise.race([
      p.then(() => "resolved"),
      flush().then(() => "pending"),
    ]);
    expect(settled).toBe("pending");
    // Completing the line then lets it resolve.
    t.emit(" 3E B8 11\r");
    jest.advanceTimersByTime(600);
    await expect(p).resolves.toContain("41 00");
  });

  it("does not truncate a slow multi-frame reply whose frames arrive with gaps", async () => {
    jest.useFakeTimers();
    const t = new ManualTransport();
    const elm = new ELM327(t);
    const p = elm.sendCommand("0902", 5000);
    // First frame arrives, then a gap shorter than the quiet window before the
    // remaining frames + prompt. The quiet timer must keep resetting so nothing
    // is resolved until the full response is in.
    t.emit("014\r0: 49 02 01 00 00 00\r");
    jest.advanceTimersByTime(300); // gap < quiet window, must NOT resolve yet
    const midState = await Promise.race([
      p.then(() => "resolved"),
      flush().then(() => "pending"),
    ]);
    expect(midState).toBe("pending");
    t.emit("1: 31 47 31 4A 43 35\r\r>");
    const res = await p;
    expect(res).toContain("49 02");
    expect(res).toContain("31 47 31 4A");
  });

  it("drops unsolicited chatter that arrives while no command is pending", async () => {
    jest.useFakeTimers();
    const t = new ManualTransport();
    const elm = new ELM327(t);

    // Stray adapter chatter arrives while the link is idle (no command in
    // flight): some clones emit status text or keep-alive noise, with or
    // without a trailing prompt.
    t.emit("STOPPED\r\r>");
    t.emit("SEARCHING...\r");

    // Now issue a command. It must resolve with ONLY its own response — the
    // earlier idle noise must not bleed in.
    const p = elm.sendCommand("010C", 3000);
    t.emit("41 0C 1A F8\r\r>");
    const res = await p;
    expect(res).toContain("41 0C");
    expect(res).not.toContain("STOPPED");
    expect(res).not.toContain("SEARCHING");
  });

  it("drops idle chatter that arrives between two commands", async () => {
    jest.useFakeTimers();
    const t = new ManualTransport();
    const elm = new ELM327(t);

    const p1 = elm.sendCommand("0100", 3000);
    t.emit("41 00 BE 3E B8 11\r\r>");
    await expect(p1).resolves.toContain("41 00");

    // Unsolicited bytes arrive in the gap before the next command is sent.
    t.emit("UNABLE TO CONNECT\r\r>");

    const p2 = elm.sendCommand("010C", 3000);
    t.emit("41 0C 1A F8\r\r>");
    const res = await p2;
    expect(res).toContain("41 0C");
    expect(res).not.toContain("UNABLE TO CONNECT");
  });

  it("leftover bytes from one command do not satisfy the next command", async () => {
    jest.useFakeTimers();
    const t = new ManualTransport();
    const elm = new ELM327(t);

    const p1 = elm.sendCommand("0100", 3000);
    t.emit("41 00 BE 3E B8 11\r\r>"); // fully framed, resolves immediately
    await expect(p1).resolves.toContain("41 00");

    // Next command must wait for its own response, not reuse stale buffer bytes.
    const p2 = elm.sendCommand("010C", 3000);
    const pending = await Promise.race([
      p2.then((r) => `resolved:${r}`),
      flush().then(() => "pending"),
    ]);
    expect(pending).toBe("pending");
    t.emit("41 0C 1A F8\r\r>");
    await expect(p2).resolves.toContain("41 0C");
  });
});

describe("ELM327 initialize ATZ retry", () => {
  // Uses real timers: initialize() waits out the real 6s ATZ timeout before its
  // single retry, so allow extra time.
  it(
    "retries ATZ once when the first attempt times out",
    async () => {
      const t = new AutoTransport();
      // ATD is now index 0 (pre-reset defaults); the first ATZ is index 1.
      t.suppress.add(1); // first ATZ gets no response → forces retry
      const elm = new ELM327(t);

      const version = await elm.initialize();

      expect(version).toBe("ELM327 v1.5");
      const atzCount = t.sent.filter((s) => s.trim().startsWith("ATZ")).length;
      expect(atzCount).toBe(2);
    },
    15000
  );
});
