import { ELM327 } from "@/services/elm327/ELM327";
import { createBleTransport } from "@/services/elm327/BleTransport";
import { ELMError, type ITransport } from "@/services/elm327/types";
import type { CharCaps } from "@/services/elm327/bleSelect";

/**
 * Exercises the native BLE transport (`BleTransportImpl`, via the
 * `createBleTransport` seam) for the same teardown risk class covered by
 * web-bluetooth-transport.test.ts and wifi-transport.test.ts: a monitor
 * subscription that should be cleared, a failed characteristic write, and an
 * unexpected disconnect must not leak monitor subscriptions or a pending command
 * waiter/timer.
 *
 * A mocked react-native-ble-plx device stands in for the native one (the real
 * `connectBleAdapter` path needs a custom dev client and cannot run in jest).
 */

// react-native-ble-plx encodes/decodes characteristic values as base64. Node and
// real browsers expose btoa/atob globally, but the jest-expo runtime may not, so
// polyfill them defensively (mirrors the TextDecoder polyfill in the web test).
beforeAll(() => {
  const g = global as unknown as {
    btoa?: (s: string) => string;
    atob?: (s: string) => string;
  };
  if (typeof g.btoa !== "function") {
    g.btoa = (s: string) => Buffer.from(s, "binary").toString("base64");
  }
  if (typeof g.atob !== "function") {
    g.atob = (s: string) => Buffer.from(s, "base64").toString("binary");
  }
});

const NUS_SVC = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const TX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
const RX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
const FFF0_SVC = "0000fff0-0000-1000-8000-00805f9b34fb";
const FFF1_UUID = "0000fff1-0000-1000-8000-00805f9b34fb";

const makeWriteChar = (writeWithoutResponse: boolean): CharCaps => ({
  uuid: TX_UUID,
  serviceUUID: NUS_SVC,
  write: !writeWithoutResponse,
  writeWithoutResponse,
  notify: false,
  indicate: false,
});

const makeNotifyCap = (uuid: string, serviceUUID = NUS_SVC): CharCaps => ({
  uuid,
  serviceUUID,
  write: false,
  writeWithoutResponse: false,
  notify: true,
  indicate: false,
});

interface MockSubscription {
  removed: boolean;
  remove: jest.Mock;
}

interface MonitorEntry {
  serviceUUID: string;
  uuid: string;
  callback: (error: unknown, characteristic: { value: string } | null) => void;
  subscription: MockSubscription;
}

const makeDevice = (opts: { writeError?: Error } = {}) => {
  const monitors: MonitorEntry[] = [];

  const monitorCharacteristicForService = jest.fn(
    (serviceUUID: string, uuid: string, callback: MonitorEntry["callback"]) => {
      const subscription: MockSubscription = { removed: false, remove: jest.fn() };
      subscription.remove.mockImplementation(() => {
        subscription.removed = true;
      });
      monitors.push({ serviceUUID, uuid, callback, subscription });
      return subscription;
    }
  );

  const writeWithout = jest.fn(async () => {
    if (opts.writeError) throw opts.writeError;
  });
  const writeWith = jest.fn(async () => {
    if (opts.writeError) throw opts.writeError;
  });
  const cancelConnection = jest.fn();

  const device = {
    writeCharacteristicWithoutResponseForService: writeWithout,
    writeCharacteristicWithResponseForService: writeWith,
    monitorCharacteristicForService,
    cancelConnection,
  };

  /** Simulate the adapter notifying `chunk` on the given characteristic. */
  const emit = (uuid: string, chunk: string) => {
    const value = btoa(chunk);
    for (const m of monitors) {
      if (m.uuid === uuid && !m.subscription.removed) m.callback(null, { value });
    }
  };

  const activeSubs = () => monitors.filter((m) => !m.subscription.removed);

  return {
    device,
    monitors,
    emit,
    activeSubs,
    cancelConnection,
    monitorCharacteristicForService,
    writeWithout,
    writeWith,
  };
};

const makeTransport = (
  opts: { writeWithoutResponse?: boolean; notifyChars?: CharCaps[] } = {}
) => {
  const mock = makeDevice();
  const writeChar = makeWriteChar(opts.writeWithoutResponse ?? true);
  const notifyChars = opts.notifyChars ?? [makeNotifyCap(RX_UUID)];
  const transport = createBleTransport(mock.device, writeChar, notifyChars, "diag");
  return { ...mock, transport };
};

const makeHarness = (
  opts: {
    writeError?: Error;
    writeWithoutResponse?: boolean;
    notifyChars?: CharCaps[];
  } = {}
) => {
  const mock = makeDevice({ writeError: opts.writeError });
  const writeChar = makeWriteChar(opts.writeWithoutResponse ?? true);
  const notifyChars = opts.notifyChars ?? [makeNotifyCap(RX_UUID)];
  const transport: ITransport = createBleTransport(
    mock.device,
    writeChar,
    notifyChars,
    "diag"
  );
  const elm = new ELM327(transport);
  const hasPendingWaiter = () => {
    const internals = elm as unknown as {
      responseResolve: unknown;
      responseTimer: unknown;
    };
    return internals.responseResolve !== null || internals.responseTimer !== null;
  };
  return { ...mock, transport, elm, hasPendingWaiter };
};

describe("BleTransport cleanup", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("subscribes to every notify characteristic and routes decoded bytes", async () => {
    const second = makeNotifyCap(FFF1_UUID, FFF0_SVC);
    const { elm, monitorCharacteristicForService, emit } = makeHarness({
      notifyChars: [makeNotifyCap(RX_UUID), second],
    });

    expect(monitorCharacteristicForService).toHaveBeenCalledTimes(2);
    expect(monitorCharacteristicForService).toHaveBeenCalledWith(
      NUS_SVC,
      RX_UUID,
      expect.any(Function)
    );
    expect(monitorCharacteristicForService).toHaveBeenCalledWith(
      FFF0_SVC,
      FFF1_UUID,
      expect.any(Function)
    );

    const p = elm.sendCommand("ATI");
    await Promise.resolve(); // let the write promise settle
    emit(RX_UUID, "ELM327 v1.5\r\r>");
    await expect(p).resolves.toContain("ELM327");
  });

  it("clears prior subscriptions and re-subscribes when onData() is called again", () => {
    const { transport, monitors, activeSubs, monitorCharacteristicForService } =
      makeTransport();

    transport.onData(() => {});
    expect(activeSubs()).toHaveLength(1);
    const firstSub = monitors[0].subscription;

    transport.onData(() => {});
    expect(firstSub.remove).toHaveBeenCalledTimes(1);
    expect(firstSub.removed).toBe(true);
    expect(activeSubs()).toHaveLength(1);
    expect(monitorCharacteristicForService).toHaveBeenCalledTimes(2);
  });

  it("routes bytes only to the most recent onData() callback", () => {
    const { transport, emit } = makeTransport();
    let first = "";
    let second = "";
    transport.onData((c) => {
      first += c;
    });
    transport.onData((c) => {
      second += c;
    });

    emit(RX_UUID, "hi");

    expect(first).toBe("");
    expect(second).toBe("hi");
  });

  it("rejects the in-flight command and clears the waiter when a characteristic write fails", async () => {
    const writeError = new Error("BleError: device disconnected");
    const { elm, hasPendingWaiter, writeWithout } = makeHarness({ writeError });

    const p = elm.sendCommand("ATZ");
    await expect(p).rejects.toThrow("device disconnected");
    expect(writeWithout).toHaveBeenCalledTimes(1);
    expect(hasPendingWaiter()).toBe(false);
  });

  it("does not leak the timeout timer when a characteristic write fails", async () => {
    jest.useFakeTimers();
    const { elm } = makeHarness({ writeError: new Error("write failed") });

    const p = elm.sendCommand("ATZ", 4000);
    await expect(p).rejects.toThrow("write failed");
    // The command already settled via the write rejection; advancing past the
    // timeout must not throw or produce a second (unhandled) rejection.
    expect(() => jest.advanceTimersByTime(4000)).not.toThrow();
  });

  it("removes all monitor subscriptions and cancels the connection on disconnect", () => {
    const { transport, monitors, activeSubs, cancelConnection } = makeTransport({
      notifyChars: [makeNotifyCap(RX_UUID), makeNotifyCap(FFF1_UUID, FFF0_SVC)],
    });
    transport.onData(() => {});
    expect(activeSubs()).toHaveLength(2);
    const subs = monitors.map((m) => m.subscription);

    transport.disconnect();

    for (const s of subs) expect(s.remove).toHaveBeenCalledTimes(1);
    expect(activeSubs()).toHaveLength(0);
    expect(cancelConnection).toHaveBeenCalledTimes(1);
  });

  it("stops routing incoming bytes after disconnect", () => {
    const { transport, emit } = makeTransport();
    let received = "";
    transport.onData((chunk) => {
      received += chunk;
    });

    transport.disconnect();
    emit(RX_UUID, "41 00 BE\r\r>");

    expect(received).toBe("");
  });

  it("clears an in-flight waiter so a dropped adapter does not leak it", async () => {
    jest.useFakeTimers();
    const { elm, hasPendingWaiter, cancelConnection } = makeHarness();

    const p = elm.sendCommand("0100", 4000);
    // Avoid an unhandled rejection if the orphaned timeout later fires.
    p.catch(() => {});
    await Promise.resolve();
    expect(hasPendingWaiter()).toBe(true);

    // Simulate the adapter dropping mid-command.
    elm.disconnect();
    expect(hasPendingWaiter()).toBe(false);
    expect(cancelConnection).toHaveBeenCalledTimes(1);
    // Advancing past the original timeout must not resurrect a timer or throw.
    expect(() => jest.advanceTimersByTime(4000)).not.toThrow();
  });

  describe("adaptive write mode", () => {
    it("seeds the active write mode from the characteristic capability", () => {
      const { transport } = makeTransport({ writeWithoutResponse: true });
      expect(transport.getWriteWithoutResponse?.()).toBe(true);
      const other = makeTransport({ writeWithoutResponse: false });
      expect(other.transport.getWriteWithoutResponse?.()).toBe(false);
    });

    it("switches the write method used by send() after setWriteWithoutResponse", async () => {
      const { transport, writeWithout, writeWith } = makeTransport({
        writeWithoutResponse: true,
      });
      transport.onData(() => {});
      transport.setWriteWithoutResponse?.(false);
      await transport.send("ATZ\r");
      expect(writeWith).toHaveBeenCalledTimes(1);
      expect(writeWithout).not.toHaveBeenCalled();
    });

    it("flush() writes a lone CR via the active write mode", async () => {
      const { transport, writeWithout, writeWith } = makeTransport({
        writeWithoutResponse: true,
      });
      await transport.flush?.();
      expect(writeWithout).toHaveBeenCalledTimes(1);
      expect(writeWith).not.toHaveBeenCalled();

      const acked = makeTransport({ writeWithoutResponse: false });
      await acked.transport.flush?.();
      expect(acked.writeWith).toHaveBeenCalledTimes(1);
      expect(acked.writeWithout).not.toHaveBeenCalled();
    });
  });

  describe("write method selection", () => {
    it("uses write-without-response when the characteristic supports it", async () => {
      const { elm, emit, writeWithout, writeWith } = makeHarness({
        writeWithoutResponse: true,
      });
      const p = elm.sendCommand("0100");
      await Promise.resolve();
      emit(RX_UUID, ">");
      await p;
      expect(writeWithout).toHaveBeenCalledTimes(1);
      expect(writeWith).not.toHaveBeenCalled();
    });

    it("uses an acknowledged write when without-response is unavailable", async () => {
      const { elm, emit, writeWithout, writeWith } = makeHarness({
        writeWithoutResponse: false,
      });
      const p = elm.sendCommand("0100");
      await Promise.resolve();
      emit(RX_UUID, ">");
      await p;
      expect(writeWith).toHaveBeenCalledTimes(1);
      expect(writeWithout).not.toHaveBeenCalled();
    });
  });
});
