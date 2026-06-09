import { TextDecoder as NodeTextDecoder, TextEncoder as NodeTextEncoder } from "util";
import { BLETransport } from "@/services/webBluetooth";

// Expo's "winter" runtime installs a TextDecoder polyfill that does not accept
// the "latin1" label the transport uses. In a real browser the native
// TextDecoder supports it; for the test environment, fall back to Node's.
beforeAll(() => {
  (global as unknown as { TextDecoder: typeof NodeTextDecoder }).TextDecoder =
    NodeTextDecoder;
  (global as unknown as { TextEncoder: typeof NodeTextEncoder }).TextEncoder =
    NodeTextEncoder;
});

/**
 * Exercises the BLE wiring inside `BLETransport` — characteristic event
 * subscription, the write fallback chain, command timeouts, rejected writes,
 * and teardown in `close()` — with a mocked BluetoothDevice/characteristic.
 *
 * The transport-agnostic response-buffering logic lives in BLEResponseAssembler
 * and is covered separately in web-bluetooth-assembler.test.ts.
 */

type Listener = (event: Event) => void;

interface MockNotifyChar {
  char: BluetoothRemoteGATTCharacteristic;
  emit: (chunk: string) => void;
  addEventListener: jest.Mock;
  removeEventListener: jest.Mock;
  startNotifications: jest.Mock;
  stopNotifications: jest.Mock;
}

const makeNotifyChar = (): MockNotifyChar => {
  const listeners: Record<string, Listener[]> = {};
  const addEventListener = jest.fn((type: string, fn: Listener) => {
    (listeners[type] ??= []).push(fn);
  });
  const removeEventListener = jest.fn((type: string, fn: Listener) => {
    listeners[type] = (listeners[type] ?? []).filter((l) => l !== fn);
  });
  const startNotifications = jest.fn(() => Promise.resolve());
  const stopNotifications = jest.fn(() => Promise.resolve());

  const char = {
    addEventListener,
    removeEventListener,
    startNotifications,
    stopNotifications,
    value: undefined as DataView | undefined,
  } as unknown as BluetoothRemoteGATTCharacteristic;

  const emit = (chunk: string) => {
    const bytes = new TextEncoder().encode(chunk);
    (char as { value?: DataView }).value = new DataView(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength
    );
    for (const l of listeners["characteristicvaluechanged"] ?? []) {
      l({ target: char } as unknown as Event);
    }
  };

  return {
    char,
    emit,
    addEventListener,
    removeEventListener,
    startNotifications,
    stopNotifications,
  };
};

interface WriteCharMocks {
  writeValueWithoutResponse: jest.Mock;
  writeValueWithResponse: jest.Mock;
  writeValue: jest.Mock;
}

const makeWriteChar = (
  impl: Partial<WriteCharMocks> = {}
): { char: BluetoothRemoteGATTCharacteristic } & WriteCharMocks => {
  const writeValueWithoutResponse =
    impl.writeValueWithoutResponse ?? jest.fn(() => Promise.resolve());
  const writeValueWithResponse =
    impl.writeValueWithResponse ?? jest.fn(() => Promise.resolve());
  const writeValue = impl.writeValue ?? jest.fn(() => Promise.resolve());
  const char = {
    writeValueWithoutResponse,
    writeValueWithResponse,
    writeValue,
  } as unknown as BluetoothRemoteGATTCharacteristic;
  return { char, writeValueWithoutResponse, writeValueWithResponse, writeValue };
};

const makeDevice = () => {
  const disconnect = jest.fn();
  const device = {
    name: "Mock OBD",
    gatt: { disconnect },
  } as unknown as BluetoothDevice;
  return { device, disconnect };
};

interface Harness {
  transport: BLETransport;
  notify: MockNotifyChar;
  write: ReturnType<typeof makeWriteChar>;
  device: BluetoothDevice;
  disconnect: jest.Mock;
  pending: () => number;
}

const makeTransport = (opts: {
  writeWithoutResponse?: boolean;
  writeImpl?: Partial<WriteCharMocks>;
} = {}): Harness => {
  const notify = makeNotifyChar();
  const write = makeWriteChar(opts.writeImpl);
  const { device, disconnect } = makeDevice();
  const transport = new BLETransport(
    device,
    "Mock OBD",
    write.char,
    opts.writeWithoutResponse ?? false,
    [notify.char],
    "diagnostics"
  );
  // The assembler is an internal seam; expose its waiter count for assertions.
  const pending = () =>
    (transport as unknown as { assembler: { pending: number } }).assembler
      .pending;
  return { transport, notify, write, device, disconnect, pending };
};

describe("BLETransport wiring", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("subscribes to characteristicvaluechanged on construction", () => {
    const { notify } = makeTransport();
    expect(notify.addEventListener).toHaveBeenCalledWith(
      "characteristicvaluechanged",
      expect.any(Function)
    );
  });

  it("resolves sendCommand with the assembled response from notifications", async () => {
    const { transport, notify, pending } = makeTransport();
    const p = transport.sendCommand("0100");
    await Promise.resolve(); // let the write promise settle
    expect(pending()).toBe(1);
    notify.emit("41 00 BE 3E B8 11\r\r>");
    await expect(p).resolves.toContain("41 00");
    expect(pending()).toBe(0);
  });

  it("rejects with 'ELM timeout' and removes the waiter when no response arrives", async () => {
    jest.useFakeTimers();
    const { transport, pending } = makeTransport();
    const p = transport.sendCommand("ATZ", 4000);
    await Promise.resolve(); // let the write promise settle
    expect(pending()).toBe(1);

    jest.advanceTimersByTime(4000);
    await expect(p).rejects.toThrow("ELM timeout: ATZ");
    expect(pending()).toBe(0);
  });

  it("rejects and removes the waiter when the write rejects", async () => {
    const { transport, pending } = makeTransport({
      writeImpl: {
        writeValueWithResponse: jest.fn(() =>
          Promise.reject(new Error("GATT write failed"))
        ),
      },
    });
    const p = transport.sendCommand("ATZ");
    await expect(p).rejects.toThrow("GATT write failed");
    expect(pending()).toBe(0);
  });

  it("does not leak the timeout timer when a write rejects", async () => {
    jest.useFakeTimers();
    const { transport } = makeTransport({
      writeImpl: {
        writeValueWithResponse: jest.fn(() =>
          Promise.reject(new Error("GATT write failed"))
        ),
      },
    });
    const p = transport.sendCommand("ATZ", 4000);
    await expect(p).rejects.toThrow("GATT write failed");
    // The command already settled via the write rejection; advancing past the
    // timeout must not produce a second (unhandled) rejection.
    expect(() => jest.advanceTimersByTime(4000)).not.toThrow();
  });

  describe("write fallback chain", () => {
    it("uses writeValueWithoutResponse when enabled and available", async () => {
      const { transport, notify, write } = makeTransport({
        writeWithoutResponse: true,
      });
      const p = transport.sendCommand("0100");
      await Promise.resolve();
      notify.emit(">");
      await p;
      expect(write.writeValueWithoutResponse).toHaveBeenCalledTimes(1);
      expect(write.writeValueWithResponse).not.toHaveBeenCalled();
      expect(write.writeValue).not.toHaveBeenCalled();
    });

    it("uses writeValueWithResponse when without-response is not enabled", async () => {
      const { transport, notify, write } = makeTransport({
        writeWithoutResponse: false,
      });
      const p = transport.sendCommand("0100");
      await Promise.resolve();
      notify.emit(">");
      await p;
      expect(write.writeValueWithResponse).toHaveBeenCalledTimes(1);
      expect(write.writeValueWithoutResponse).not.toHaveBeenCalled();
      expect(write.writeValue).not.toHaveBeenCalled();
    });

    it("falls back to writeValue when the typed write methods are absent", async () => {
      const writeValue = jest.fn(() => Promise.resolve());
      const char = { writeValue } as unknown as BluetoothRemoteGATTCharacteristic;
      const notify = makeNotifyChar();
      const { device } = makeDevice();
      const transport = new BLETransport(
        device,
        "Mock OBD",
        char,
        true,
        [notify.char],
        "diag"
      );
      const p = transport.sendCommand("0100");
      await Promise.resolve();
      notify.emit(">");
      await p;
      expect(writeValue).toHaveBeenCalledTimes(1);
    });
  });

  describe("adaptive write mode", () => {
    it("reports and switches the active write mode", () => {
      const { transport } = makeTransport({ writeWithoutResponse: true });
      expect(transport.getWriteWithoutResponse()).toBe(true);
      transport.setWriteWithoutResponse(false);
      expect(transport.getWriteWithoutResponse()).toBe(false);
    });

    it("uses the alternate write method after switching mid-session", async () => {
      const { transport, notify, write } = makeTransport({
        writeWithoutResponse: true,
      });
      transport.setWriteWithoutResponse(false);
      const p = transport.sendCommand("ATZ");
      await Promise.resolve();
      notify.emit("ELM327\r\r>");
      await p;
      expect(write.writeValueWithResponse).toHaveBeenCalledTimes(1);
      expect(write.writeValueWithoutResponse).not.toHaveBeenCalled();
    });

    it("flush() writes a lone CR with no waiter registered", async () => {
      const { transport, write, pending } = makeTransport({
        writeWithoutResponse: false,
      });
      await transport.flush();
      expect(write.writeValueWithResponse).toHaveBeenCalledTimes(1);
      // A flush must not register a waiter, so stray bytes are dropped.
      expect(pending()).toBe(0);
    });

    it("flush() honors the active write mode", async () => {
      const { transport, write } = makeTransport({ writeWithoutResponse: true });
      await transport.flush();
      expect(write.writeValueWithoutResponse).toHaveBeenCalledTimes(1);
      expect(write.writeValueWithResponse).not.toHaveBeenCalled();
    });
  });

  describe("close() teardown", () => {
    it("removes the listener, stops notifications, and disconnects gatt", () => {
      const { transport, notify, disconnect } = makeTransport();
      const addedListener = notify.addEventListener.mock.calls[0][1];

      transport.close();

      expect(notify.removeEventListener).toHaveBeenCalledWith(
        "characteristicvaluechanged",
        addedListener
      );
      expect(notify.stopNotifications).toHaveBeenCalledTimes(1);
      expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it("stops routing incoming notifications to the assembler after close", async () => {
      const { transport, notify, pending } = makeTransport();
      transport.close();
      // The listener is gone, so emitting reaches no handler and registers no
      // waiter activity.
      notify.emit("41 00 BE\r\r>");
      expect(pending()).toBe(0);
    });

    it("clears any in-flight waiter so a dropped adapter does not leak it", async () => {
      jest.useFakeTimers();
      const { transport, pending } = makeTransport();
      const p = transport.sendCommand("0100", 4000);
      // Avoid an unhandled rejection if the timeout later fires on the orphaned
      // promise; close() intentionally does not settle in-flight commands.
      p.catch(() => {});
      await Promise.resolve();
      expect(pending()).toBe(1);

      transport.close();
      expect(pending()).toBe(0);
    });
  });
});
