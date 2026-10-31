import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SessionRecorder } from "@/components/SessionRecorder";
import { useOBD } from "@/context/OBDContext";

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
