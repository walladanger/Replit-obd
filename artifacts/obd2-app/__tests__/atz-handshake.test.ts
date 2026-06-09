import {
  probeAtzReset,
  AtzHandshakeError,
  type AtzHandshakeProbe,
} from "@/services/elm327/atzHandshake";

/**
 * Hardware-free coverage for the adaptive ATZ handshake that fixes single-
 * characteristic HM-10 / FFE0+FFE1 ELM327 clones which only answer in one GATT
 * write mode. The probe is exercised through a fake that records the write mode
 * used on each attempt; the real BLE write-mode switching is covered in the
 * transport tests.
 */

const noDelay = (): Promise<void> => Promise.resolve();

interface FakeProbe {
  probe: AtzHandshakeProbe;
  flush: jest.Mock;
  sendReset: jest.Mock;
  getMode: () => boolean;
}

const makeFakeProbe = (opts: {
  /** Return a response string to succeed, or null to reject (timeout). */
  responder: (writeWithoutResponse: boolean, attempt: number) => string | null;
  initial?: boolean;
  flushImpl?: () => Promise<void>;
}): FakeProbe => {
  let wnr = opts.initial ?? true;
  let attempt = 0;
  const flush = jest.fn(opts.flushImpl ?? (() => Promise.resolve()));
  const sendReset = jest.fn(async () => {
    const i = attempt++;
    const r = opts.responder(wnr, i);
    if (r === null) throw new Error("ELM timeout: ATZ");
    return r;
  });
  const probe: AtzHandshakeProbe = {
    getWriteWithoutResponse: () => wnr,
    setWriteWithoutResponse: (v: boolean) => {
      wnr = v;
    },
    flush,
    sendReset,
  };
  return { probe, flush, sendReset, getMode: () => wnr };
};

describe("probeAtzReset", () => {
  it("resolves on the first attempt and leaves the preferred write mode selected", async () => {
    const { probe, flush, sendReset, getMode } = makeFakeProbe({
      initial: true,
      responder: () => "ELM327 v1.5\r\r>",
    });

    const result = await probeAtzReset(probe, { delay: noDelay });

    expect(result.response).toContain("ELM327");
    expect(result.writeWithoutResponse).toBe(true);
    expect(result.modesTried).toEqual(["write-without-response"]);
    expect(sendReset).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(getMode()).toBe(true);
  });

  it("falls back to the alternate write mode and reuses it after success", async () => {
    // Preferred mode (write-without-response) never answers; only an
    // acknowledged write does — mirroring the user's FFE0/FFE1 adapter.
    const { probe, sendReset, getMode } = makeFakeProbe({
      initial: true,
      responder: (writeWithoutResponse) =>
        writeWithoutResponse ? null : "ELM327 v2.1\r\r>",
    });

    const result = await probeAtzReset(probe, { delay: noDelay });

    expect(result.response).toContain("ELM327");
    expect(result.writeWithoutResponse).toBe(false);
    expect(result.modesTried).toEqual([
      "write-without-response",
      "write-with-response",
    ]);
    // Two failed preferred-mode attempts + one successful alternate attempt.
    expect(sendReset).toHaveBeenCalledTimes(3);
    // The working mode persists for the rest of the session.
    expect(getMode()).toBe(false);
  });

  it("throws AtzHandshakeError naming both write modes when nothing answers", async () => {
    const { probe, sendReset } = makeFakeProbe({
      initial: true,
      responder: () => null,
    });

    await expect(probeAtzReset(probe, { delay: noDelay })).rejects.toThrow(
      AtzHandshakeError
    );
    expect(sendReset).toHaveBeenCalledTimes(3);

    const err = await probeAtzReset(
      makeFakeProbe({ initial: true, responder: () => null }).probe,
      { delay: noDelay }
    ).catch((e) => e);
    expect(err).toBeInstanceOf(AtzHandshakeError);
    expect(err.modesTried).toEqual([
      "write-without-response",
      "write-with-response",
    ]);
  });

  it("rejects a prompt-only response and retries until real reset text arrives", async () => {
    // A stray flush echo can briefly satisfy the waiter with a bare ">" prompt;
    // that must not count as a successful ATZ. The next attempt gets real text.
    const { probe, sendReset, getMode } = makeFakeProbe({
      initial: true,
      responder: (_writeWithoutResponse, attempt) =>
        attempt === 0 ? "\r>" : "ELM327 v1.5\r\r>",
    });

    const result = await probeAtzReset(probe, { delay: noDelay });

    expect(result.response).toContain("ELM327");
    expect(sendReset).toHaveBeenCalledTimes(2);
    // The bare-prompt rejection stayed in the preferred mode (same-mode retry).
    expect(getMode()).toBe(true);
    expect(result.modesTried).toEqual(["write-without-response"]);
  });

  it("treats a flush failure as non-fatal", async () => {
    const { probe, sendReset } = makeFakeProbe({
      initial: true,
      responder: () => "OK\r\r>",
      flushImpl: () => Promise.reject(new Error("flush write failed")),
    });

    const result = await probeAtzReset(probe, { delay: noDelay });

    expect(result.response).toContain("OK");
    expect(sendReset).toHaveBeenCalledTimes(1);
  });
});
