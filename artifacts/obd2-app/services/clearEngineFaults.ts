/** Generic OBD-II engine clearing only; never claims all manufacturer modules are cleared. */
export async function clearEngineFaults(
  commander: { sendCommand: (command: string, timeout: number) => Promise<string> },
  saveEvidence: () => Promise<void>,
) {
  await saveEvidence();
  const response = await commander.sendCommand("04", 6000);
  if (!/(?:^|[\r\n :])44(?:[0-9a-f\s>]|$)/i.test(response)) {
    throw new Error("The vehicle did not acknowledge clearing. Saved results have not been removed.");
  }
}
