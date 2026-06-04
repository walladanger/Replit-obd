import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { makeWifiAdapter, WIFI_DEFAULT_HOST, WIFI_DEFAULT_PORT } from "@/services/elm327";
import { useOBD } from "@/context/OBDContext";
import ConnectionScreen from "@/app/connection";

jest.mock("@/context/OBDContext", () => ({
  useOBD: jest.fn(),
}));

jest.mock("@/services/webBluetooth", () => ({
  isWebBluetoothSupported: false,
}));

jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("@expo/vector-icons", () => ({
  MaterialCommunityIcons: "MaterialCommunityIcons",
  Ionicons: "Ionicons",
}));

jest.mock("react-native-reanimated", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: { View },
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: unknown) => ({ value }),
    withRepeat: (value: unknown) => value,
    withTiming: (value: unknown) => value,
    Easing: { inOut: () => () => {}, ease: () => {} },
  };
});

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  selectionAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success", Error: "error" },
}));

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), push: jest.fn() },
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("expo-network", () => ({
  getIpAddressAsync: jest.fn().mockResolvedValue("0.0.0.0"),
}));

const mockedUseOBD = useOBD as jest.MockedFunction<typeof useOBD>;

function buildOBDValue(overrides: Partial<ReturnType<typeof useOBD>> = {}) {
  const wifiAdapter = makeWifiAdapter(WIFI_DEFAULT_HOST, WIFI_DEFAULT_PORT);
  return {
    connectionStatus: "disconnected",
    adapterName: null,
    detectedProtocol: null,
    protocolSteps: [],
    isRealAdapter: false,
    connect: jest.fn().mockResolvedValue(undefined),
    connectBluetooth: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn(),
    connectionMode: "real",
    wifiLatencyMs: null,
    discoveredAdapters: [wifiAdapter],
    isAdapterScanning: false,
    scanForAdapters: jest.fn().mockResolvedValue(undefined),
    bleAvailable: true,
    bluetoothPermission: "granted",
    bluetoothPermissionMessage: null,
    vehicles: [],
    activeVehicleId: null,
    startDemo: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as ReturnType<typeof useOBD>;
}

describe("Wi-Fi setup guide regression", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows the Wi-Fi guide after scanning and tapping the Wi-Fi adapter row, before any connection", async () => {
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);

    // The guide must not be present before scanning + selecting the adapter.
    expect(screen.queryByText("Connect to the adapter's Wi-Fi first")).toBeNull();

    // Scan for adapters.
    fireEvent.press(screen.getByText("Scan for Adapters"));
    await waitFor(() => expect(obd.scanForAdapters).toHaveBeenCalled());

    // Tap the discovered Wi-Fi adapter row.
    const wifiAdapter = obd.discoveredAdapters[0];
    fireEvent.press(await screen.findByText(wifiAdapter.name));

    // Guide panel: heading.
    expect(screen.getByText("Connect to the adapter's Wi-Fi first")).toBeTruthy();

    // Guide panel: numbered steps (number badges + step text).
    expect(screen.getByText("1")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("Open your phone's Wi-Fi settings")).toBeTruthy();
    expect(
      screen.getByText('Join the adapter\'s network (e.g. "OBDII", "OBDLink", "WiFi_OBDII")')
    ).toBeTruthy();
    expect(screen.getByText("Return here and tap Connect below")).toBeTruthy();

    // Guide panel: IP input.
    expect(screen.getByText("Wi-Fi Adapter IP")).toBeTruthy();
    expect(screen.getByPlaceholderText("192.168.0.10")).toBeTruthy();

    // Guide panel: Connect button.
    expect(screen.getByText("Connect via Wi-Fi")).toBeTruthy();

    // Crucially, no connection should have been attempted yet.
    expect(obd.connect).not.toHaveBeenCalled();
  }, 30000);
});
