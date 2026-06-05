import { ELM327 } from "@/services/elm327/ELM327";
import { createWifiTransport } from "@/services/elm327/WifiTransport";
import { ELMError, type ITransport } from "@/services/elm327/types";

/**
 * Exercises the Wi-Fi (TCP socket) cleanup paths. The Wi-Fi transport is a thin
 * `ITransport` over a react-native-tcp-socket; the command waiter/timer lives in
 * ELM327, which wraps it. These tests mirror the BLE teardown coverage in
 * web-bluetooth-transport.test.ts for the same risk class: a dropped socket, a
 * failed write, or an unexpected close must not leak a pending command
 * waiter/timer.
 *
 * A mocked TCP socket stands in for the native one (the real
 * `connectWifiAdapter` path needs a custom dev client and cannot run in jest).
 */

type DataListener = (data: Buffer) => void;

interface MockSocket {
  socket: import("react-native-tcp-socket").TcpSocket;
  /** Simulate bytes arriving from the adapter. */
  emit: (chunk: string) => void;
  on: jest.Mock;
  removeListener: jest.Mock;
  write: jest.Mock;
  destroy: jest.Mock;
  /** Number of "data" listeners currently bound to the socket. */
  dataListenerCount: () => number;
}

const makeSocket = (opts: {
  /** When provided, every write invokes its callback with this error. */
  writeError?: Error;
} = {}): MockSocket => {
  const dataListeners: DataListener[] = [];

  const on = jest.fn((event: string, fn: DataListener) => {
    if (event === "data") dataListeners.push(fn);
  });
  const removeListener = jest.fn((event: string, fn: DataListener) => {
    if (event === "data") {
      const i = dataListeners.indexOf(fn);
      if (i > -1) dataListeners.splice(i, 1);
    }
  });
  const write = jest.fn(
    (_data: string, _enc: string, cb: (err?: Error) => void) => {
      // Mirror the socket's async write callback contract.
      cb(opts.writeError);
      return true;
    }
  );
  const destroy = jest.fn();

  const socket = {
    on,
    removeListener,
    write,
    destroy,
  } as unknown as import("react-native-tcp-socket").TcpSocket;

  const emit = (chunk: string) => {
    const buf = Buffer.from(chunk, "ascii");
    for (const l of [...dataListeners]) l(buf);
  };

  return {
    socket,
    emit,
    on,
    removeListener,
    write,
    destroy,
    dataListenerCount: () => dataListeners.length,
  };
};

interface Harness {
  elm: ELM327;
  transport: ITransport;
  mock: MockSocket;
  /** True while a command waiter + timer are registered on the ELM327. */
  hasPendingWaiter: () => boolean;
}

const makeHarness = (opts: { writeError?: Error } = {}): Harness => {
  const mock = makeSocket(opts);
  const transport = createWifiTransport(mock.socket);
  const elm = new ELM327(transport);
  const hasPendingWaiter = () => {
    const internals = elm as unknown as {
      responseResolve: unknown;
      responseTimer: unknown;
    };
    return internals.responseResolve !== null || internals.responseTimer !== null;
  };
  return { elm, transport, mock, hasPendingWaiter };
};

describe("WifiTransport cleanup", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("binds a data listener on construction and routes incoming bytes", async () => {
    const { elm, mock } = makeHarness();
    expect(mock.on).toHaveBeenCalledWith("data", expect.any(Function));
    expect(mock.dataListenerCount()).toBe(1);

    const p = elm.sendCommand("ATI");
    await Promise.resolve(); // let the write promise settle
    mock.emit("ELM327 v1.5\r\r>");
    await expect(p).resolves.toContain("ELM327");
  });

  it("rejects with a timeout and cleans up the waiter/timer when no response arrives", async () => {
    jest.useFakeTimers();
    const { elm, hasPendingWaiter } = makeHarness();

    const p = elm.sendCommand("ATZ", 4000);
    await Promise.resolve(); // let the write promise settle
    expect(hasPendingWaiter()).toBe(true);

    jest.advanceTimersByTime(4000);
    await expect(p).rejects.toThrow(ELMError);
    await expect(p).rejects.toThrow(/Timeout waiting for response to "ATZ"/);
    expect(hasPendingWaiter()).toBe(false);
  });

  it("rejects the in-flight command and removes the waiter when the socket write fails", async () => {
    const writeError = new Error("EPIPE: socket closed");
    const { elm, mock, hasPendingWaiter } = makeHarness({ writeError });

    const p = elm.sendCommand("ATZ");
    await expect(p).rejects.toThrow("EPIPE: socket closed");
    expect(mock.write).toHaveBeenCalledTimes(1);
    expect(hasPendingWaiter()).toBe(false);
  });

  it("does not leak the timeout timer when the socket write fails", async () => {
    jest.useFakeTimers();
    const { elm } = makeHarness({ writeError: new Error("write after end") });

    const p = elm.sendCommand("ATZ", 4000);
    await expect(p).rejects.toThrow("write after end");
    // The command already settled via the write rejection; advancing past the
    // timeout must not throw or produce a second (unhandled) rejection.
    expect(() => jest.advanceTimersByTime(4000)).not.toThrow();
  });

  it("removes the socket data listener and destroys the socket on disconnect", () => {
    const { elm, mock } = makeHarness();
    const boundHandler = mock.on.mock.calls.find((c) => c[0] === "data")?.[1];

    elm.disconnect();

    expect(mock.removeListener).toHaveBeenCalledWith("data", boundHandler);
    expect(mock.dataListenerCount()).toBe(0);
    expect(mock.destroy).toHaveBeenCalledTimes(1);
  });

  it("stops routing incoming bytes after disconnect", async () => {
    const { elm, transport, mock } = makeHarness();
    let received = "";
    transport.onData((chunk) => {
      received += chunk;
    });

    elm.disconnect();
    mock.emit("41 00 BE\r\r>");
    await Promise.resolve();

    expect(received).toBe("");
  });

  it("clears an in-flight waiter so a dropped adapter does not leak it", async () => {
    jest.useFakeTimers();
    const { elm, hasPendingWaiter } = makeHarness();

    const p = elm.sendCommand("0100", 4000);
    // Avoid an unhandled rejection if the orphaned timeout later fires.
    p.catch(() => {});
    await Promise.resolve();
    expect(hasPendingWaiter()).toBe(true);

    // Simulate the adapter dropping mid-command.
    elm.disconnect();
    expect(hasPendingWaiter()).toBe(false);
    // Advancing past the original timeout must not resurrect a timer or throw.
    expect(() => jest.advanceTimersByTime(4000)).not.toThrow();
  });
});
