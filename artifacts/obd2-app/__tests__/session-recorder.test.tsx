import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SessionRecorder } from "@/components/SessionRecorder";
import { useOBD } from "@/context/OBDContext";
import { SettingsProvider, SETTINGS_KEY, DEFAULT_SETTINGS } from "@/context/SettingsContext";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("@/context/OBDContext", () => ({ useOBD: jest.fn() }));
jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({ foreground: "#fff", primary: "#f80", card: "#111", mutedForeground: "#999", destructive: "#f00" }),
}));

it("records and saves samples under the selected vehicle and data source", async () => {
  (useOBD as jest.Mock).mockReturnValue({
    activeVehicleId: "test-car", connectionMode: "simulated", isLiveStreaming: true,
    liveData: { rpm: 1000, speed: 0, coolantTemp: 85 }, rawPidData: null, sensorUpdatedAt: {},
  });
  const screen = render(<SessionRecorder />);
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledWith("recordings:test-car:simulated"));
  await waitFor(() => expect(screen.getByText("Start recording")).toBeEnabled());
  fireEvent.press(screen.getByText("Start recording"));
  await waitFor(() => expect(screen.getByText("Save recording (1 samples)")).toBeTruthy());
  fireEvent.press(screen.getByText("Save recording (1 samples)"));
  await waitFor(() => expect(AsyncStorage.setItem).toHaveBeenCalledWith(
    "recordings:test-car:simulated", expect.stringContaining('"rpm":1000'),
  ));
  await waitFor(() => expect(screen.getByText("Share CSV")).toBeTruthy());
});

it.each([5000, 30000])("uses the %i ms freshness setting when recording real samples", async (staleAfterMs) => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, staleAfterMs }));
  const timestamp = Date.now() - 10000;
  (useOBD as jest.Mock).mockReturnValue({
    activeVehicleId: "freshness-car", connectionMode: "real", isLiveStreaming: true,
    liveData: { rpm: 1000, speed: 0, coolantTemp: 85 },
    rawPidData: { rpm: 1000, speed: 0, coolantTemp: 85 },
    sensorUpdatedAt: { rpm: timestamp, speed: timestamp, coolantTemp: timestamp },
  });
  const screen = render(<SettingsProvider><SessionRecorder /></SettingsProvider>);
  await waitFor(() => expect(screen.getByText("Start recording")).toBeEnabled());
  fireEvent.press(screen.getByText("Start recording"));
  await waitFor(() => expect(screen.getByText("Save recording (1 samples)")).toBeTruthy());
  fireEvent.press(screen.getByText("Save recording (1 samples)"));
  await waitFor(() => expect(screen.getByText("Share CSV")).toBeTruthy());
  const saved = JSON.parse((await AsyncStorage.getItem("recordings:freshness-car:real"))!);
  expect(saved[0].samples[0].rpm).toBe(staleAfterMs === 5000 ? null : 1000);
});
