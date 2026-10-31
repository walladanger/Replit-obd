import React from "react";
import { Share } from "react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SettingsProvider, DEFAULT_SETTINGS, SETTINGS_KEY } from "@/context/SettingsContext";
import SettingsScreen from "@/app/settings";
import { ReportCard } from "@/components/ReportCard";
import type { HealthReport } from "@/context/OBDContext";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("expo-router", () => ({ router: { canGoBack: () => false, replace: jest.fn() } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock("@expo/vector-icons", () => ({ MaterialCommunityIcons: "Icon", Ionicons: "Icon" }));
jest.mock("expo-print", () => ({ printAsync: jest.fn(), printToFileAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: "light" } }));

const report: HealthReport = {
  id: "report", vehicleId: "car", generatedAt: 1, dtcs: [], summary: "VIN TESTVIN123",
  aiPayload: { vehicle: { vin: "TESTVIN123" } },
  status: "NO FAULTS DETECTED",
  liveData: { rpm: 0, speed: 0, coolantTemp: 0, throttlePosition: 0, fuelTrimShortTerm: 0,
    fuelTrimLongTerm: 0, intakeManifoldPressure: 0, airflowRate: 0, engineLoad: 0,
    batteryVoltage: 0, oxygenSensor: 0, timingAdvance: 0 },
};

beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); });

it("uses the saved VIN preference in actual JSON exports and supports per-report override", async () => {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, redactVin: false }));
  const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction });
  const screen = render(<SettingsProvider><SettingsScreen /><ReportCard report={report} onDelete={() => {}} /></SettingsProvider>);
  await waitFor(() => expect(screen.getByLabelText("Hide VIN by default")).toBeEnabled());
  fireEvent.press(screen.getByText("Share JSON"));
  await waitFor(() => expect(share).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining("TESTVIN123") })));
  fireEvent(screen.getByLabelText("Hide VIN by default"), "valueChange", true);
  fireEvent.press(screen.getByText("Share JSON"));
  await waitFor(() => expect(share).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining("[REDACTED]") })));
  fireEvent(screen.getByLabelText("Hide VIN when sharing"), "valueChange", false);
  fireEvent.press(screen.getByText("Share JSON"));
  await waitFor(() => expect(share).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining("TESTVIN123") })));
  expect(report.aiPayload).toEqual({ vehicle: { vin: "TESTVIN123" } });
  share.mockRestore();
});
