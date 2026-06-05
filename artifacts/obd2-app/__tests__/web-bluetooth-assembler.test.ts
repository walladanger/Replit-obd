import { BLEResponseAssembler } from "@/services/elm327/bleResponseAssembler";

const flush = () => Promise.resolve();

/**
 * Register a command waiter and return the promise that resolves with its
 * complete response. Mirrors how `BLETransport.sendCommand` registers a waiter
 * before writing, but without the BLE characteristic plumbing.
 */
const awaitResponse = (a: BLEResponseAssembler): Promise<string> =>
  new Promise<string>((resolve) => a.register(resolve));

describe("Web Bluetooth response assembly", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("resolves on the '>' prompt", async () => {
    const a = new BLEResponseAssembler();
    const p = awaitResponse(a);
    a.ingest("ELM327 v1.5\r\r>");
    await expect(p).resolves.toContain("ELM327");
  });

  it("assembles a response that arrives across multiple chunks", async () => {
    const a = new BLEResponseAssembler();
    const p = awaitResponse(a);
    a.ingest("014\r0: 49 02 01 00 00 00\r");
    a.ingest("1: 31 47 31 4A 43 35\r\r>");
    const res = await p;
    expect(res).toContain("49 02");
    expect(res).toContain("31 47 31 4A");
  });

  it("soft-resolves a complete line when no '>' prompt arrives", async () => {
    jest.useFakeTimers();
    const a = new BLEResponseAssembler();
    const p = awaitResponse(a);
    a.ingest("41 00 BE 3E B8 11\r"); // no terminating prompt
    jest.advanceTimersByTime(600); // quiet window elapses
    await expect(p).resolves.toContain("41 00");
  });

  it("does not soft-resolve on a partial line with no newline", async () => {
    jest.useFakeTimers();
    const a = new BLEResponseAssembler();
    const p = awaitResponse(a);
    a.ingest("41 00 BE"); // partial, no CR/LF
    jest.advanceTimersByTime(600);
    const settled = await Promise.race([
      p.then(() => "resolved"),
      flush().then(() => "pending"),
    ]);
    expect(settled).toBe("pending");
    // Completing the line then lets it resolve.
    a.ingest(" 3E B8 11\r");
    jest.advanceTimersByTime(600);
    await expect(p).resolves.toContain("41 00");
  });

  it("does not truncate a slow multi-frame reply whose frames arrive with gaps", async () => {
    jest.useFakeTimers();
    const a = new BLEResponseAssembler();
    const p = awaitResponse(a);
    // First frame arrives, then a gap shorter than the quiet window before the
    // remaining frames + prompt. The quiet timer must keep resetting so nothing
    // is resolved until the full response is in.
    a.ingest("014\r0: 49 02 01 00 00 00\r");
    jest.advanceTimersByTime(300); // gap < quiet window, must NOT resolve yet
    const midState = await Promise.race([
      p.then(() => "resolved"),
      flush().then(() => "pending"),
    ]);
    expect(midState).toBe("pending");
    a.ingest("1: 31 47 31 4A 43 35\r\r>");
    const res = await p;
    expect(res).toContain("49 02");
    expect(res).toContain("31 47 31 4A");
  });

  it("drops unsolicited chatter that arrives while no command is pending", async () => {
    jest.useFakeTimers();
    const a = new BLEResponseAssembler();

    // Stray adapter chatter arrives while the link is idle (no command in
    // flight): some clones emit status text or keep-alive noise, with or
    // without a trailing prompt.
    a.ingest("STOPPED\r\r>");
    a.ingest("SEARCHING...\r");
    expect(a.pending).toBe(0);

    // Now issue a command. It must resolve with ONLY its own response — the
    // earlier idle noise must not bleed in.
    const p = awaitResponse(a);
    a.ingest("41 0C 1A F8\r\r>");
    const res = await p;
    expect(res).toContain("41 0C");
    expect(res).not.toContain("STOPPED");
    expect(res).not.toContain("SEARCHING");
  });

  it("drops idle chatter that arrives between two commands", async () => {
    jest.useFakeTimers();
    const a = new BLEResponseAssembler();

    const p1 = awaitResponse(a);
    a.ingest("41 00 BE 3E B8 11\r\r>");
    await expect(p1).resolves.toContain("41 00");

    // Unsolicited bytes arrive in the gap before the next command is sent.
    a.ingest("UNABLE TO CONNECT\r\r>");

    const p2 = awaitResponse(a);
    a.ingest("41 0C 1A F8\r\r>");
    const res = await p2;
    expect(res).toContain("41 0C");
    expect(res).not.toContain("UNABLE TO CONNECT");
  });

  it("leftover bytes from one command do not satisfy the next command", async () => {
    jest.useFakeTimers();
    const a = new BLEResponseAssembler();

    const p1 = awaitResponse(a);
    a.ingest("41 00 BE 3E B8 11\r\r>"); // fully framed, resolves immediately
    await expect(p1).resolves.toContain("41 00");

    // Next command must wait for its own response, not reuse stale buffer bytes.
    const p2 = awaitResponse(a);
    const pending = await Promise.race([
      p2.then((r) => `resolved:${r}`),
      flush().then(() => "pending"),
    ]);
    expect(pending).toBe("pending");
    a.ingest("41 0C 1A F8\r\r>");
    await expect(p2).resolves.toContain("41 0C");
  });

  it("unregister removes a waiter so idle bytes are dropped again", async () => {
    const a = new BLEResponseAssembler();
    const resolver = jest.fn();
    a.register(resolver);
    expect(a.pending).toBe(1);

    // Simulate a command timeout pulling its waiter back out.
    expect(a.unregister(resolver)).toBe(true);
    expect(a.pending).toBe(0);

    // With no waiter, subsequent bytes are treated as idle noise and dropped.
    a.ingest("late response 41 0C\r\r>");
    expect(resolver).not.toHaveBeenCalled();
  });
});
