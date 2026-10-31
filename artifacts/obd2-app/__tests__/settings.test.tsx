import React from "react";
import { Alert, Text } from "react-native";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import SettingsScreen from "@/app/settings";
import { DEFAULT_SETTINGS, parseSettings, SETTINGS_KEY, SettingsProvider, useSettings } from "@/context/SettingsContext";
import { GaugeWidget } from "@/components/GaugeWidget";
import { withRepeat, withSpring } from "react-native-reanimated";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("expo-router", () => ({ router: { canGoBack: () => false, replace: jest.fn() } }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  default: { View: require("react-native").View },
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: number) => ({ value }),
  withSpring: jest.fn((value) => value),
  withRepeat: jest.fn((value) => value),
  withSequence: jest.fn((value) => value),
  withTiming: jest.fn((value) => value),
}));

function Probe() {
  const { settings } = useSettings();
  return <Text testID="settings-state">{JSON.stringify(settings)}</Text>;
}
const app = () => render(<SettingsProvider><SettingsScreen /><Probe /></SettingsProvider>);

beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); });

it("changes every control, saves it and restores it after remount", async () => {
  const screen = app();
  await waitFor(() => expect(screen.getByLabelText("1000 ms")).toBeEnabled());
  fireEvent.press(screen.getByLabelText("1000 ms"));
  fireEvent.press(screen.getByLabelText("5 seconds"));
  fireEvent(screen.getByLabelText("Reduce gauge motion"), "valueChange", true);
  fireEvent(screen.getByLabelText("Hide VIN by default"), "valueChange", false);
  const expected = { pollIntervalMs: 1000, staleAfterMs: 5000, reduceGaugeMotion: true, redactVin: false };
  await waitFor(() => expect(AsyncStorage.setItem).toHaveBeenLastCalledWith(SETTINGS_KEY, JSON.stringify(expected)));
  expect(screen.getByTestId("settings-state").props.children).toBe(JSON.stringify(expected));
  screen.unmount();
  const restored = app();
  await waitFor(() => expect(restored.getByLabelText("1000 ms")).toBeChecked());
  expect(restored.getByLabelText("Hide VIN by default").props.value).toBe(false);
});

it("resets only settings after confirmation and preserves other data", async () => {
  await AsyncStorage.setItem("vehicles", "keep me");
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, pollIntervalMs: 1000 }));
  const alert = jest.spyOn(Alert, "alert");
  const screen = app();
  await waitFor(() => expect(screen.getByLabelText("1000 ms")).toBeChecked());
  fireEvent.press(screen.getByText("Reset settings to defaults"));
  expect(JSON.parse((await AsyncStorage.getItem(SETTINGS_KEY))!).pollIntervalMs).toBe(1000);
  act(() => alert.mock.calls[0][2]?.find((button) => button.text === "Reset")?.onPress?.());
  await waitFor(() => expect(AsyncStorage.setItem).toHaveBeenLastCalledWith(SETTINGS_KEY, JSON.stringify(DEFAULT_SETTINGS)));
  expect(await AsyncStorage.getItem("vehicles")).toBe("keep me");
  alert.mockRestore();
});

it("rejects invalid values and loads defaults without overwriting corrupt data", async () => {
  expect(parseSettings('{"pollIntervalMs":1,"staleAfterMs":-1,"redactVin":"false"}')).toEqual(DEFAULT_SETTINGS);
  await AsyncStorage.setItem(SETTINGS_KEY, "{broken");
  jest.clearAllMocks();
  const screen = app();
  await waitFor(() => expect(screen.getByText(/Saved settings could not be loaded/)).toBeTruthy());
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  expect(screen.getByTestId("settings-state").props.children).toBe(JSON.stringify(DEFAULT_SETTINGS));
});

it("reports failed persistence while keeping the current selection usable", async () => {
  const screen = app();
  await waitFor(() => expect(screen.getByLabelText("200 ms")).toBeEnabled());
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error("disk full"));
  fireEvent.press(screen.getByLabelText("200 ms"));
  await waitFor(() => expect(screen.getByText(/Settings apply now but could not be saved/)).toBeTruthy());
  expect(screen.getByLabelText("200 ms")).toBeChecked();
  await act(async () => {
    fireEvent.press(screen.getByLabelText("500 ms"));
  });
  await waitFor(() => expect(screen.queryByText(/Settings apply now but could not be saved/)).toBeNull());
});

it("applies the selected freshness limit to a real gauge", async () => {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, staleAfterMs: 5000 }));
  const screen = render(<SettingsProvider><SettingsScreen />
    <GaugeWidget label="Speed" value={20} unit="km/h" min={0} max={200} isLive updatedAt={Date.now() - 10000} />
  </SettingsProvider>);
  await waitFor(() => expect(screen.getByText("STALE")).toBeTruthy());
  fireEvent.press(screen.getByLabelText("30 seconds"));
  await waitFor(() => expect(screen.queryByText("STALE")).toBeNull());
});

it("disables spring and pulse animations when reduced motion is selected", async () => {
  const screen = render(<SettingsProvider><SettingsScreen />
    <GaugeWidget label="Speed" value={20} unit="km/h" min={0} max={200} isLive updatedAt={Date.now()} />
  </SettingsProvider>);
  await waitFor(() => expect(screen.getByLabelText("Reduce gauge motion")).toBeEnabled());
  jest.clearAllMocks();
  fireEvent(screen.getByLabelText("Reduce gauge motion"), "valueChange", true);
  expect(withSpring).not.toHaveBeenCalled();
  expect(withRepeat).not.toHaveBeenCalled();
  fireEvent(screen.getByLabelText("Reduce gauge motion"), "valueChange", false);
  expect(withSpring).toHaveBeenCalled();
  expect(withRepeat).toHaveBeenCalled();
  await waitFor(() => expect(AsyncStorage.setItem).toHaveBeenCalled());
});
