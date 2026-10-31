import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { makeWifiAdapter, WIFI_DEFAULT_HOST, WIFI_DEFAULT_PORT } from "@/services/elm327";
import { router } from "expo-router";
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

// Scan for adapters and open the Wi-Fi host entry panel by tapping the Wi-Fi row.
async function openWifiEntry(screen: ReturnType<typeof render>, obd: ReturnType<typeof useOBD>) {
  fireEvent.press(screen.getByText("Scan for Adapters"));
  await waitFor(() => expect(obd.scanForAdapters).toHaveBeenCalled());
  const wifiAdapter = obd.discoveredAdapters[0];
  fireEvent.press(await screen.findByText(wifiAdapter.name));
  await screen.findByText("Connect via Wi-Fi");
}

describe("ConnectionScreen — Demo Mode", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("calls startDemo and navigates home when 'Try Demo Mode' is tapped", async () => {
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);

    fireEvent.press(screen.getByText("Try Demo Mode"));

    await waitFor(() => expect(obd.startDemo).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/"));

    // Demo Mode must not run a real adapter connect.
    expect(obd.connect).not.toHaveBeenCalled();
  }, 30000);

  it("surfaces an error and stays on screen when startDemo rejects", async () => {
    const obd = buildOBDValue({
      startDemo: jest.fn().mockRejectedValue(new Error("Demo blew up")),
    });
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);

    fireEvent.press(screen.getByText("Try Demo Mode"));

    expect(await screen.findByText("Demo blew up")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  }, 30000);
});

describe("ConnectionScreen — Bluetooth permission banner", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders the permission-denied banner with its message when permission is denied", () => {
    const obd = buildOBDValue({
      bluetoothPermission: "denied",
      bluetoothPermissionMessage: "Enable Bluetooth access in Settings to scan adapters.",
    });
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);

    expect(screen.getByText("Bluetooth Permission Required")).toBeTruthy();
    expect(
      screen.getByText("Enable Bluetooth access in Settings to scan adapters."),
    ).toBeTruthy();
    expect(screen.getByText("Open Settings")).toBeTruthy();
  }, 30000);

  it("does not render the permission banner when permission is granted", () => {
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);

    expect(screen.queryByText("Bluetooth Permission Required")).toBeNull();
  }, 30000);
});

describe("ConnectionScreen — simulated ELM327 fallback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("connects with the simulated adapter when the fallback row is tapped", async () => {
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);

    // The fallback row only appears after scanning.
    expect(screen.queryByText("Simulated ELM327")).toBeNull();

    fireEvent.press(screen.getByText("Scan for Adapters"));
    await waitFor(() => expect(obd.scanForAdapters).toHaveBeenCalled());

    fireEvent.press(await screen.findByText("Simulated ELM327"));

    await waitFor(() => expect(obd.connect).toHaveBeenCalledWith("Simulated ELM327"));
  }, 30000);
});

describe("ConnectionScreen — Wi-Fi presets & 'Last used' badge", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("updates the IP input when a preset chip is tapped", async () => {
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);
    await openWifiEntry(screen, obd);

    const input = screen.getByPlaceholderText("192.168.0.10");
    // Starts at the default host.
    expect(input.props.value).toBe(WIFI_DEFAULT_HOST);

    // Tap a preset different from the default.
    fireEvent.press(screen.getByText("192.168.4.1"));

    await waitFor(() => expect(input.props.value).toBe("192.168.4.1"));
  }, 30000);

  it("shows the 'Last used' badge for a previously saved host", async () => {
    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) =>
      key === "savedAdapters" ? null : "192.168.4.1"
    );
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);
    await openWifiEntry(screen, obd);

    // The saved host is restored into the input and tagged as last used.
    const input = screen.getByPlaceholderText("192.168.0.10");
    await waitFor(() => expect(input.props.value).toBe("192.168.4.1"));
    expect(screen.getByText("Last used")).toBeTruthy();
  }, 30000);
});

describe("ConnectionScreen — Connect via Wi-Fi", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("connects with a Wi-Fi adapter from the entered IP and persists it as last used", async () => {
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);
    await openWifiEntry(screen, obd);

    // Pick an IP different from the default so we prove the adapter is built
    // from the entered host, not a hard-coded constant.
    const input = screen.getByPlaceholderText("192.168.0.10");
    fireEvent.changeText(input, "192.168.4.1");
    await waitFor(() => expect(input.props.value).toBe("192.168.4.1"));

    fireEvent.press(screen.getByText("Connect via Wi-Fi"));

    // connect is called with the Wi-Fi adapter built from the entered IP.
    await waitFor(() =>
      expect(obd.connect).toHaveBeenCalledWith(
        makeWifiAdapter("192.168.4.1", WIFI_DEFAULT_PORT),
      ),
    );

    // The host is persisted so it returns as "Last used" next time.
    await waitFor(() =>
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        "wifiAdapterHost",
        "192.168.4.1",
      ),
    );
  }, 30000);

  it("falls back to the default host and persists it when the IP field is blank", async () => {
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);
    await openWifiEntry(screen, obd);

    const input = screen.getByPlaceholderText("192.168.0.10");
    fireEvent.changeText(input, "   ");

    fireEvent.press(screen.getByText("Connect via Wi-Fi"));

    await waitFor(() =>
      expect(obd.connect).toHaveBeenCalledWith(
        makeWifiAdapter(WIFI_DEFAULT_HOST, WIFI_DEFAULT_PORT),
      ),
    );
    await waitFor(() =>
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        "wifiAdapterHost",
        WIFI_DEFAULT_HOST,
      ),
    );
  }, 30000);
});

describe("ConnectionScreen — disconnect", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows Disconnect when connected and calls disconnect when tapped", () => {
    const obd = buildOBDValue({
      connectionStatus: "connected",
      adapterName: "OBD2 Wi-Fi (192.168.0.10)",
    });
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);

    const disconnectBtn = screen.getByText("Disconnect");
    expect(disconnectBtn).toBeTruthy();

    fireEvent.press(disconnectBtn);

    expect(obd.disconnect).toHaveBeenCalledTimes(1);
  }, 30000);

  it("does not show Disconnect when not connected", () => {
    const obd = buildOBDValue();
    mockedUseOBD.mockReturnValue(obd);

    const screen = render(<ConnectionScreen />);

    expect(screen.queryByText("Disconnect")).toBeNull();
  }, 30000);
});
