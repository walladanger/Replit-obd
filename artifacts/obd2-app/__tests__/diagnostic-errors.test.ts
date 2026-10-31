import { ELM327 } from "@/services/elm327/ELM327";
import { ITransport } from "@/services/elm327/types";

function adapter(reply: string) {
  let receive: (data: string) => void = () => {};
  const transport: ITransport = {
    disconnect: () => {},
    onData: (cb) => { receive = cb; },
    send: async () => { queueMicrotask(() => receive(reply)); },
  };
  return new ELM327(transport);
}

describe("diagnostic error integrity", () => {
  it.each(["NO DATA\r>", "UNABLE TO CONNECT\r>", "ERROR\r>", "?\r>"])(
    "does not report %s as an empty successful stored scan",
    async (reply) => {
      await expect(adapter(reply).readStoredDTCs()).rejects.toThrow();
    },
  );
  it("propagates pending scan errors", async () => {
    await expect(adapter("ERROR\r>").readPendingDTCs()).rejects.toThrow();
  });
  it("accepts a genuine empty stored response", async () => {
    await expect(adapter("43 00 00\r>").readStoredDTCs()).resolves.toEqual([]);
  });
  it("settles an outstanding command when disconnected", async () => {
    const elm = adapter("43 00 00\r>");
    const pending = elm.sendCommand("03");
    elm.disconnect();
    await expect(pending).rejects.toThrow("disconnected");
    await expect(elm.sendCommand("03")).rejects.toThrow("disconnected");
  });
});
