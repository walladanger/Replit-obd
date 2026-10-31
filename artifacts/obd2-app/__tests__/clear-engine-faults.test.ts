import { clearEngineFaults } from "@/services/clearEngineFaults";

it("saves evidence before sending the engine clear command", async () => {
  const events: string[] = [];
  await clearEngineFaults({
    sendCommand: async (command) => { events.push(command); return "44\r>"; },
  }, async () => { events.push("save"); });
  expect(events).toEqual(["save", "04"]);
});
it("never clears if evidence cannot be saved", async () => {
  const sendCommand = jest.fn();
  await expect(clearEngineFaults({ sendCommand }, async () => {
    throw new Error("Storage full");
  })).rejects.toThrow("Storage full");
  expect(sendCommand).not.toHaveBeenCalled();
});
it.each(["NO DATA>", "ERROR>", ">", "OK>"])("requires vehicle acknowledgment, not %s", async (reply) => {
  await expect(clearEngineFaults({ sendCommand: async () => reply }, async () => {})).rejects.toThrow("acknowledge");
});
