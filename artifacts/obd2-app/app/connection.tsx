import React, { useState, useEffect, useMemo } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Network from "expo-network";
import {
  ActivityIndicator,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons, Ionicons } from "@expo/vector-icons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { useOBD, DiscoveredAdapter } from "@/context/OBDContext";
import {
  makeWifiAdapter,
  WIFI_DEFAULT_HOST,
  WIFI_DEFAULT_PORT,
  suggestWifiHosts,
  wifiProbeCandidates,
  probeWifiCandidates,
} from "@/services/elm327";
import { isWebBluetoothSupported } from "@/services/webBluetooth";

const WIFI_HOST_STORAGE_KEY = "wifiAdapterHost";

// Most Wi-Fi ELM327 adapters ship on one of these well-known IPs.
const WIFI_HOST_PRESETS = ["192.168.0.10", "192.168.4.1", "192.168.1.5"];

export default function ConnectionScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    connectionStatus,
    adapterName,
    detectedProtocol,
    protocolSteps,
    isRealAdapter,
    connect,
    connectBluetooth,
    disconnect,
    connectionMode,
    wifiLatencyMs,
    connectionWarning,
    discoveredAdapters,
    isAdapterScanning,
    scanForAdapters,
    bleAvailable,
    bluetoothPermission,
    bluetoothPermissionMessage,
    vehicles,
    activeVehicleId,
    startDemo,
  } = useOBD();
  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const [btError, setBtError] = useState<string | null>(null);
  const [scanned, setScanned] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [wifiHost, setWifiHost] = useState(WIFI_DEFAULT_HOST);
  const [wifiPort, setWifiPort] = useState(String(WIFI_DEFAULT_PORT));
  const [savedAdapters, setSavedAdapters] = useState<DiscoveredAdapter[]>([]);
  const [discoveryAttempt, setDiscoveryAttempt] = useState(0);
  const [savedWifiHost, setSavedWifiHost] = useState<string | null>(null);
  const [showWifiEntry, setShowWifiEntry] = useState(false);
  const [demoStarting, setDemoStarting] = useState(false);
  const [deviceIp, setDeviceIp] = useState<string | null>(null);
  const [wifiProbing, setWifiProbing] = useState(false);
  const [autoFoundHost, setAutoFoundHost] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem("savedAdapters").then((value) => {
      if (value) setSavedAdapters(JSON.parse(value));
    }).catch(() => setConnectError("Saved adapters could not be loaded."));
    AsyncStorage.getItem(WIFI_HOST_STORAGE_KEY).then((stored) => {
      if (stored) {
        setSavedWifiHost(stored);
        setWifiHost(stored);
      }
    });
  }, []);

  // Once the Wi-Fi entry panel opens, read the phone's current IPv4 address so we
  // can suggest the adapter IP that matches the joined hotspot's subnet. Fails
  // gracefully on web preview / when network info is unavailable.
  useEffect(() => {
    if (!showWifiEntry) return;
    let cancelled = false;
    (async () => {
      try {
        const ip = await Network.getIpAddressAsync();
        if (!cancelled) setDeviceIp(ip ?? null);
      } catch {
        if (!cancelled) setDeviceIp(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showWifiEntry]);

  const wifiSuggestion = useMemo(
    () => suggestWifiHosts(deviceIp, WIFI_HOST_PRESETS),
    [deviceIp],
  );

  // When network info reveals a likely adapter IP and the user has no saved host
  // and hasn't touched the field, pre-fill the best guess so they rarely have to type.
  useEffect(() => {
    if (savedWifiHost) return;
    if (wifiHost !== WIFI_DEFAULT_HOST) return;
    const best = wifiSuggestion.matchedPreset ?? wifiSuggestion.suggestedGateway;
    if (best) setWifiHost(best);
  }, [wifiSuggestion, savedWifiHost, wifiHost]);

  // Actively confirm which candidate IP is the real adapter by attempting short
  // TCP connects, so the user doesn't have to pick. Runs only on native (TCP is
  // unavailable on web preview) and when there's no remembered host. The first
  // IP that responds is auto-selected; if nothing answers we silently fall back
  // to the static-preset chooser. Cancelled when the panel closes.
  useEffect(() => {
    if (!showWifiEntry) return;
    if (Platform.OS === "web") return;
    if (savedWifiHost && discoveryAttempt === 0) return;
    const candidates = wifiProbeCandidates(deviceIp, WIFI_HOST_PRESETS);
    if (candidates.length === 0) return;

    const controller = new AbortController();
    setAutoFoundHost(null);
    setWifiProbing(true);
    (async () => {
      try {
        const found = await probeWifiCandidates(candidates, {
          port: Number(wifiPort) || WIFI_DEFAULT_PORT,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (found) {
          setAutoFoundHost(found);
          setWifiHost(found);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
      } catch {
        // ignore — fall back to the static-preset chooser
      } finally {
        if (!controller.signal.aborted) setWifiProbing(false);
      }
    })();

    return () => {
      controller.abort();
      setWifiProbing(false);
    };
  }, [showWifiEntry, deviceIp, savedWifiHost, discoveryAttempt, wifiPort]);

  const rememberAdapter = async (adapter: DiscoveredAdapter) => {
    const next = [adapter, ...savedAdapters.filter((saved) => saved.id !== adapter.id)].slice(0, 10);
    setSavedAdapters(next);
    await AsyncStorage.setItem("savedAdapters", JSON.stringify(next));
  };

  const handleStartDemo = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setConnectError(null);
    setDemoStarting(true);
    try {
      await startDemo();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.push("/");
    } catch (err: any) {
      setConnectError(err?.message ?? "Demo failed to start");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setDemoStarting(false);
    }
  };

  const activeVehicle = vehicles.find((v) => v.id === activeVehicleId);
  const manufacturer = activeVehicle?.manufacturer ?? "generic";

  const manufacturerLabel =
    manufacturer === "VAG"
      ? "VAG (VW / Audi / Skoda / Seat / Porsche)"
      : manufacturer === "BMW"
      ? "BMW Group"
      : "Generic OBD-II";

  const manufacturerColor =
    manufacturer === "VAG"
      ? "#3B7DD8"
      : manufacturer === "BMW"
      ? "#1C69D4"
      : colors.mutedForeground;

  const handleScan = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setScanned(false);
    setConnectError(null);
    await scanForAdapters();
    setScanned(true);
  };

  const handleConnect = async (adapter: DiscoveredAdapter) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setConnectError(null);
    try {
      await connect(adapter);
      await rememberAdapter(adapter);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err: any) {
      setConnectError(err?.message ?? "Connection failed");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  const handleConnectSimulated = async (name: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setConnectError(null);
    await connect(name);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const openWifiSettings = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (Platform.OS === "android") {
        await Linking.sendIntent("android.settings.WIFI_SETTINGS");
      } else if (Platform.OS === "ios") {
        await Linking.openURL("App-prefs:WIFI");
      } else {
        await Linking.openSettings();
      }
    } catch {
      try {
        await Linking.openSettings();
      } catch {}
    }
  };

  const handleConnectWifi = async () => {
    const host = wifiHost.trim() || WIFI_DEFAULT_HOST;
    const port = Number(wifiPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setConnectError("Enter a port between 1 and 65535.");
      return;
    }
    const adapter = makeWifiAdapter(host, port);
    setShowWifiEntry(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setConnectError(null);
    try {
      await connect(adapter);
      await rememberAdapter(adapter);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await AsyncStorage.setItem(WIFI_HOST_STORAGE_KEY, host);
      setSavedWifiHost(host);
    } catch (err: any) {
      setConnectError(err?.message ?? "Connection failed");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  const statusColor =
    connectionStatus === "connected"
      ? colors.success
      : connectionStatus === "connecting"
      ? colors.warning
      : colors.mutedForeground;

  // ─── Real BLE connect ───────────────────────────────────────────────────────
  const handleBluetooth = async () => {
    setBtError(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await connectBluetooth();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err: any) {
      // User cancelled the picker — no error message needed
      if (err?.message?.includes("cancelled") || err?.name === "NotFoundError") return;
      setBtError(err?.message ?? "Bluetooth connection failed");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  const handleDisconnect = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    disconnect();
    setScanned(false);
    setConnectError(null);
    setBtError(null);
  };

  const isConnecting = connectionStatus === "connecting";
  const isConnected = connectionStatus === "connected";

  const signalStrength = (rssi?: number): number => {
    if (rssi === undefined) return 3;
    if (rssi > -55) return 5;
    if (rssi > -65) return 4;
    if (rssi > -75) return 3;
    if (rssi > -85) return 2;
    return 1;
  };

  // Colour-coded Wi-Fi connection quality from ATI ping round-trip time.
  const latencyQuality = (ms: number): { color: string; label: string } => {
    if (ms < 50) return { color: colors.success, label: "Excellent" };
    if (ms <= 150) return { color: colors.warning, label: "Fair" };
    return { color: colors.destructive, label: "Poor" };
  };

  const noBleOnPlatform = Platform.OS === "web" || !bleAvailable;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View
        style={[
          styles.header,
          { paddingTop: topPad + 10, paddingBottom: 12, borderBottomColor: colors.border },
        ]}
      >
        <TouchableOpacity onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>OBD2 Adapter</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Platform.OS === "web" ? 34 : insets.bottom + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Active vehicle */}
        {activeVehicle && (
          <View
            style={[styles.mfrCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <View style={[styles.mfrDot, { backgroundColor: manufacturerColor }]} />
            <View style={styles.mfrInfo}>
              <Text style={[styles.mfrLabel, { color: colors.mutedForeground }]}>
                ACTIVE VEHICLE
              </Text>
              <Text style={[styles.mfrName, { color: colors.foreground }]}>
                {activeVehicle.year} {activeVehicle.make} {activeVehicle.model}
              </Text>
              <Text style={[styles.mfrProtocol, { color: manufacturerColor }]}>
                {manufacturerLabel}
              </Text>
            </View>
          </View>
        )}

        {/* Connection status card */}
        <View
          style={[styles.statusCard, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <View style={[styles.statusIconWrap, { backgroundColor: statusColor + "22" }]}>
            <MaterialCommunityIcons
              name={
                isConnected
                  ? "bluetooth-connect"
                  : isConnecting
                  ? "bluetooth-audio"
                  : "bluetooth-off"
              }
              size={32}
              color={statusColor}
            />
          </View>
          <View style={styles.statusInfo}>
            <View style={styles.statusNameRow}>
              <Text style={[styles.statusLabel, { color: colors.foreground }]}>
                {isConnected
                  ? adapterName ?? "Connected"
                  : isConnecting
                  ? "Connecting…"
                  : "Not Connected"}
              </Text>
              {isConnected && isRealAdapter && (
                <View style={[styles.realBadge, { backgroundColor: colors.success + "22" }]}>
                  <Text style={[styles.realBadgeText, { color: colors.success }]}>LIVE</Text>
                </View>
              )}
              {isConnected && !isRealAdapter && (
                <View style={[styles.realBadge, { backgroundColor: colors.warning + "22" }]}>
                  <Text style={[styles.realBadgeText, { color: colors.warning }]}>SIM</Text>
                </View>
              )}
            </View>
            <Text style={[styles.statusSub, { color: colors.mutedForeground }]}>
              {isConnected && detectedProtocol
                ? detectedProtocol
                : isConnecting
                ? "Running protocol handshake…"
                : isWebBluetoothSupported
                ? "Tap Connect to pair your BLE OBD adapter"
                : "Use Chrome for real BLE · or run a simulation below"}
            </Text>
            {connectionWarning && isConnected && (
              <Text accessibilityRole="alert" style={{ color: colors.warning }}>{connectionWarning}</Text>
            )}
            {connectionStatus === "connected" && (
              <View style={styles.badgeRow}>
                <View style={[styles.modeBadge, { backgroundColor: connectionMode === "real" ? colors.success + "22" : colors.warning + "22" }]}>
                  <View style={[styles.modeDot, { backgroundColor: connectionMode === "real" ? colors.success : colors.warning }]} />
                  <Text style={[styles.modeText, { color: connectionMode === "real" ? colors.success : colors.warning }]}>
                    {connectionMode === "real" ? "Live adapter" : "Simulated"}
                  </Text>
                </View>
                {wifiLatencyMs !== null && (
                  <View style={[styles.qualityBadge, { backgroundColor: latencyQuality(wifiLatencyMs).color + "22" }]}>
                    <MaterialCommunityIcons
                      name="signal"
                      size={11}
                      color={latencyQuality(wifiLatencyMs).color}
                    />
                    <Text style={[styles.qualityText, { color: latencyQuality(wifiLatencyMs).color }]}>
                      {latencyQuality(wifiLatencyMs).label} · {Math.round(wifiLatencyMs)} ms
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
          {isConnected && (
            <TouchableOpacity
              onPress={handleDisconnect}
              style={[styles.disconnectBtn, { borderColor: colors.border }]}
            >
              <Text style={[styles.disconnectText, { color: colors.destructive }]}>
                Disconnect
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Protocol handshake log */}
        {(isConnecting || (isConnected && protocolSteps.length > 0)) && (
          <View
            style={[styles.logCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Text style={[styles.logTitle, { color: colors.mutedForeground }]}>
              PROTOCOL HANDSHAKE
            </Text>
            {protocolSteps.map((step) => (
              <ProtocolStepRow key={step.id} step={step} />
            ))}
          </View>
        )}

        {/* BT error (Web Bluetooth) */}
        {btError && (
          <View style={[styles.errorCard, { backgroundColor: colors.destructive + "18", borderColor: colors.destructive + "44" }]}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.destructive} />
            <Text style={[styles.errorText, { color: colors.destructive }]}>{btError}</Text>
          </View>
        )}

        {/* Web Bluetooth direct connect (Chrome on Android/desktop) */}
        {!isConnected && !isConnecting && isWebBluetoothSupported && (
          <TouchableOpacity
            onPress={handleBluetooth}
            activeOpacity={0.85}
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          >
            <MaterialCommunityIcons name="bluetooth-connect" size={20} color={colors.primaryForeground} />
            <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
              Connect BLE OBD Adapter (Web)
            </Text>
          </TouchableOpacity>
        )}

        {/* Error banner */}
        {connectError && (
          <View style={[styles.errorCard, { backgroundColor: colors.destructive + "18", borderColor: colors.destructive + "44" }]}>
            <Ionicons name="alert-circle" size={16} color={colors.destructive} />
            <Text style={[styles.errorText, { color: colors.destructive }]}>{connectError}</Text>
          </View>
        )}

        {/* Bluetooth permission denied banner */}
        {bluetoothPermission === "denied" && bluetoothPermissionMessage && (
          <View style={[styles.permissionCard, { backgroundColor: colors.warning + "18", borderColor: colors.warning + "44" }]}>
            <View style={styles.permissionHeader}>
              <Ionicons name="bluetooth-outline" size={18} color={colors.warning} />
              <Text style={[styles.permissionTitle, { color: colors.warning }]}>
                Bluetooth Permission Required
              </Text>
            </View>
            <Text style={[styles.permissionMessage, { color: colors.mutedForeground }]}>
              {bluetoothPermissionMessage}
            </Text>
            <TouchableOpacity
              onPress={() => Linking.openSettings()}
              style={[styles.permissionBtn, { backgroundColor: colors.warning }]}
              activeOpacity={0.85}
            >
              <Ionicons name="settings-outline" size={14} color="#fff" />
              <Text style={styles.permissionBtnText}>Open Settings</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Supported protocols */}
        {connectionStatus !== "connecting" && (
          <View style={[styles.infoRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {[
              ["CAN", "ISO 15765-4"],
              ["KWP", "ISO 14230-4"],
              ["UDS", "ISO 14229"],
            ].map(([short, proto]) => (
              <View key={proto} style={styles.protoItem}>
                <Text style={[styles.protoShort, { color: colors.primary }]}>{short}</Text>
                <Text style={[styles.protoName, { color: colors.mutedForeground }]}>{proto}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Scan button */}
        {connectionStatus !== "connected" && connectionStatus !== "connecting" && (
          <TouchableOpacity
            onPress={handleScan}
            disabled={isAdapterScanning}
            activeOpacity={0.85}
            style={[styles.scanBtn, { backgroundColor: isAdapterScanning ? colors.secondary : colors.primary }]}
          >
            {isAdapterScanning ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons name="bluetooth-connect" size={20} color={colors.primaryForeground} />
            )}
            <Text style={[styles.scanBtnText, { color: isAdapterScanning ? colors.foreground : colors.primaryForeground }]}>
              {isAdapterScanning ? "Scanning for Adapters..." : "Scan for Adapters"}
            </Text>
          </TouchableOpacity>
        )}

        {/* Demo mode — populate the whole app with simulated data in one tap */}
        {connectionStatus !== "connected" && connectionStatus !== "connecting" && (
          <TouchableOpacity
            onPress={handleStartDemo}
            disabled={demoStarting}
            activeOpacity={0.85}
            style={[styles.demoBtn, { borderColor: colors.primary, backgroundColor: colors.primary + "12" }]}
          >
            {demoStarting ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons name="play-circle-outline" size={20} color={colors.primary} />
            )}
            <View style={{ flex: 1 }}>
              <Text style={[styles.demoBtnText, { color: colors.primary }]}>
                {demoStarting ? "Starting Demo…" : "Try Demo Mode"}
              </Text>
              <Text style={[styles.demoBtnSub, { color: colors.mutedForeground }]}>
                Loads a sample VW Golf GTI with live data & faults — no adapter needed
              </Text>
            </View>
          </TouchableOpacity>
        )}

        {/* BLE not available notice */}
        {noBleOnPlatform && connectionStatus !== "connected" && connectionStatus !== "connecting" && (
          <View style={[styles.noticeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Ionicons name="information-circle-outline" size={16} color={colors.mutedForeground} />
            <Text style={[styles.noticeText, { color: colors.mutedForeground }]}>
              {Platform.OS === "web"
                ? "Bluetooth is not available in the web preview. Use a physical device with the Expo app to scan real adapters."
                : "Bluetooth unavailable. Build the app with EAS Build (custom dev client) to enable BLE adapter scanning."}
            </Text>
          </View>
        )}

        {/* Adapter list */}
        {scanned && connectionStatus !== "connected" && connectionStatus !== "connecting" && (
          <>
            <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
              {discoveredAdapters.filter((a) => a.type === "ble").length > 0
                ? "NEARBY ADAPTERS"
                : "NO BLUETOOTH ADAPTERS FOUND"}
            </Text>
            <View style={styles.adapterList}>
              {discoveredAdapters.map((adapter) => (
                <TouchableOpacity
                  key={adapter.id}
                  onPress={() => adapter.type === "wifi" ? setShowWifiEntry(true) : handleConnect(adapter)}
                  activeOpacity={0.8}
                  style={[styles.adapterRow, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <View style={[styles.adapterIcon, { backgroundColor: colors.secondary }]}>
                    <MaterialCommunityIcons
                      name={adapter.type === "wifi" ? "wifi" : "bluetooth"}
                      size={20}
                      color={colors.primary}
                    />
                  </View>
                  <View style={styles.adapterInfo}>
                    <Text style={[styles.adapterName, { color: colors.foreground }]}>{adapter.name}</Text>
                    <Text style={[styles.adapterType, { color: colors.mutedForeground }]}>
                      {adapter.type === "wifi" ? "Wi-Fi TCP" : "Bluetooth LE"} · OBD-II ELM327
                      {adapter.rssi !== undefined ? ` · ${adapter.rssi} dBm` : ""}
                    </Text>
                  </View>
                  {adapter.type === "ble" && (
                    <View style={styles.signalBars}>
                      {[1, 2, 3, 4, 5].map((i) => (
                        <View
                          key={i}
                          style={[styles.bar, { height: 4 + i * 3, backgroundColor: i <= signalStrength(adapter.rssi) ? colors.success : colors.border }]}
                        />
                      ))}
                    </View>
                  )}
                  <MaterialCommunityIcons name="chevron-right" size={18} color={colors.mutedForeground} />
                </TouchableOpacity>
              ))}
            </View>

            {/* Wi-Fi host entry */}
            {showWifiEntry && (
              <View style={[styles.wifiEntry, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.wifiGuide, { backgroundColor: colors.primary + "10", borderColor: colors.primary + "33" }]}>
                  <View style={styles.wifiGuideHeader}>
                    <MaterialCommunityIcons name="wifi-cog" size={16} color={colors.primary} />
                    <Text style={[styles.wifiGuideTitle, { color: colors.primary }]}>
                      Connect to the adapter's Wi-Fi first
                    </Text>
                  </View>
                  {[
                    "Open your phone's Wi-Fi settings",
                    "Join the adapter's network (e.g. \"OBDII\", \"OBDLink\", \"WiFi_OBDII\")",
                    "Return here and tap Connect below",
                  ].map((text, i) => (
                    <View key={i} style={styles.wifiStep}>
                      <View style={[styles.wifiStepNum, { backgroundColor: colors.primary + "22" }]}>
                        <Text style={[styles.wifiStepNumText, { color: colors.primary }]}>{i + 1}</Text>
                      </View>
                      <Text style={[styles.wifiStepText, { color: colors.foreground }]}>{text}</Text>
                    </View>
                  ))}
                  {Platform.OS !== "web" && (
                    <TouchableOpacity
                      onPress={openWifiSettings}
                      activeOpacity={0.85}
                      style={[styles.wifiSettingsBtn, { borderColor: colors.primary + "55" }]}
                    >
                      <Ionicons name="wifi" size={15} color={colors.primary} />
                      <Text style={[styles.wifiSettingsBtnText, { color: colors.primary }]}>
                        Open Wi-Fi Settings
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
                {wifiProbing && (
                  <View style={[styles.wifiProbeRow, { backgroundColor: colors.primary + "12", borderColor: colors.primary + "33" }]}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.wifiProbeText, { color: colors.primary }]}>
                      Searching your network for the adapter…
                    </Text>
                  </View>
                )}
                {!wifiProbing && autoFoundHost && (
                  <View style={[styles.wifiProbeRow, { backgroundColor: colors.success + "14", borderColor: colors.success + "44" }]}>
                    <MaterialCommunityIcons name="check-circle" size={15} color={colors.success} />
                    <Text style={[styles.wifiProbeText, { color: colors.success }]}>
                      Found your adapter at {autoFoundHost} — tap Connect below
                    </Text>
                  </View>
                )}
                <View style={styles.wifiLabelRow}>
                  <Text style={[styles.wifiLabel, { color: colors.foreground }]}>Wi-Fi Adapter IP</Text>
                  {savedWifiHost && wifiHost.trim() === savedWifiHost && (
                    <View style={[styles.lastUsedBadge, { backgroundColor: colors.primary + "1A" }]}>
                      <MaterialCommunityIcons name="history" size={11} color={colors.primary} />
                      <Text style={[styles.lastUsedText, { color: colors.primary }]}>Last used</Text>
                    </View>
                  )}
                </View>
                <View style={styles.wifiPresetRow}>
                  {wifiSuggestion.suggestedGateway && (
                    <TouchableOpacity
                      key={wifiSuggestion.suggestedGateway}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setWifiHost(wifiSuggestion.suggestedGateway!);
                      }}
                      activeOpacity={0.8}
                      style={[
                        styles.wifiPresetChip,
                        {
                          backgroundColor:
                            wifiHost.trim() === wifiSuggestion.suggestedGateway
                              ? colors.primary
                              : colors.success + "1A",
                          borderColor:
                            wifiHost.trim() === wifiSuggestion.suggestedGateway
                              ? colors.primary
                              : colors.success + "66",
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="router-wireless"
                        size={12}
                        color={
                          wifiHost.trim() === wifiSuggestion.suggestedGateway
                            ? colors.primaryForeground
                            : colors.success
                        }
                      />
                      <Text
                        style={[
                          styles.wifiPresetText,
                          {
                            color:
                              wifiHost.trim() === wifiSuggestion.suggestedGateway
                                ? colors.primaryForeground
                                : colors.success,
                          },
                        ]}
                      >
                        {wifiSuggestion.suggestedGateway}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {wifiSuggestion.presets.map((preset) => {
                    const active = wifiHost.trim() === preset;
                    const matchesNetwork = preset === wifiSuggestion.matchedPreset;
                    return (
                      <TouchableOpacity
                        key={preset}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setWifiHost(preset);
                        }}
                        activeOpacity={0.8}
                        style={[
                          styles.wifiPresetChip,
                          {
                            backgroundColor: active
                              ? colors.primary
                              : matchesNetwork
                              ? colors.success + "1A"
                              : colors.secondary,
                            borderColor: active
                              ? colors.primary
                              : matchesNetwork
                              ? colors.success + "66"
                              : colors.border,
                          },
                        ]}
                      >
                        {matchesNetwork && (
                          <MaterialCommunityIcons
                            name="check-circle"
                            size={12}
                            color={active ? colors.primaryForeground : colors.success}
                          />
                        )}
                        <Text
                          style={[
                            styles.wifiPresetText,
                            {
                              color: active
                                ? colors.primaryForeground
                                : matchesNetwork
                                ? colors.success
                                : colors.foreground,
                            },
                          ]}
                        >
                          {preset}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {wifiSuggestion.subnet && (wifiSuggestion.matchedPreset || wifiSuggestion.suggestedGateway) && (
                  <View style={styles.wifiSuggestHintRow}>
                    <MaterialCommunityIcons name="lan-connect" size={12} color={colors.success} />
                    <Text style={[styles.wifiSuggestHint, { color: colors.success }]}>
                      {wifiSuggestion.matchedPreset
                        ? `Matched to your network (${wifiSuggestion.subnet}.x)`
                        : `Suggested gateway for your network (${wifiSuggestion.subnet}.x)`}
                    </Text>
                  </View>
                )}
                <TextInput
                  value={wifiHost}
                  onChangeText={setWifiHost}
                  keyboardType="decimal-pad"
                  placeholder="192.168.0.10"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.wifiInput, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.secondary }]}
                />
                <Text style={[styles.wifiLabel, { color: colors.foreground }]}>Adapter port</Text>
                <TextInput
                  accessibilityLabel="Wi-Fi adapter port"
                  testID="wifi-port"
                  value={wifiPort}
                  onChangeText={setWifiPort}
                  keyboardType="number-pad"
                  style={[styles.wifiInput, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.secondary }]}
                />
                {Platform.OS !== "web" && (
                  <TouchableOpacity disabled={wifiProbing} onPress={() => setDiscoveryAttempt((value) => value + 1)}>
                    <Text style={[styles.wifiHint, { color: colors.primary }]}>Search network again</Text>
                  </TouchableOpacity>
                )}
                <Text style={[styles.wifiHint, { color: colors.mutedForeground }]}>Connect to your adapter's Wi-Fi first</Text>
                <TouchableOpacity
                  onPress={handleConnectWifi}
                  style={[styles.wifiConnectBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={[styles.wifiConnectText, { color: colors.primaryForeground }]}>Connect via Wi-Fi</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Simulate option as fallback */}
            {savedAdapters.length > 0 && (
              <View style={styles.simulateSection}>
                <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>SAVED ADAPTERS</Text>
                {savedAdapters.map((adapter) => (
                  <View key={adapter.id}>
                    <TouchableOpacity onPress={() => handleConnect(adapter)} style={styles.adapterRow}>
                      <Text style={{ color: colors.foreground }}>Reconnect: {adapter.name}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityLabel={`Forget ${adapter.name}`} onPress={async () => {
                      const next = savedAdapters.filter((saved) => saved.id !== adapter.id);
                      try {
                        await AsyncStorage.setItem("savedAdapters", JSON.stringify(next));
                        setSavedAdapters(next);
                      } catch { setConnectError("Could not forget this adapter."); }
                    }}>
                      <Text style={{ color: colors.mutedForeground }}>Forget adapter</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
            <View style={[styles.simulateSection, { borderTopColor: colors.border }]}>
              <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>DEVELOPMENT</Text>
              <TouchableOpacity
                onPress={() => handleConnectSimulated("Simulated ELM327")}
                activeOpacity={0.8}
                style={[styles.adapterRow, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={[styles.adapterIcon, { backgroundColor: colors.secondary }]}>
                  <MaterialCommunityIcons name="cpu-64-bit" size={20} color={colors.mutedForeground} />
                </View>
                <View style={styles.adapterInfo}>
                  <Text style={[styles.adapterName, { color: colors.foreground }]}>Simulated ELM327</Text>
                  <Text style={[styles.adapterType, { color: colors.mutedForeground }]}>Demo mode — generated data</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* Help */}
        <View
          style={[styles.helpCard, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Text style={[styles.helpTitle, { color: colors.foreground }]}>
            Connecting a Physical Adapter
          </Text>
          <Text style={[styles.helpText, { color: colors.mutedForeground }]}>
            1. Plug your OBD2 adapter into the vehicle's DLC port (under the dash, driver's
            side){"\n\n"}
            2. Turn ignition to ON (engine optional){"\n\n"}
            3. For Bluetooth — pair the adapter in device Settings first{"\n"}
               For Wi-Fi — join the adapter's hotspot network{"\n\n"}
            4. Tap Scan — the app discovers nearby ELM327 adapters automatically{"\n\n"}
            5. Tap the adapter to connect and run the protocol handshake{"\n\n"}
            On{" "}
            <Text style={{ color: colors.foreground }}>Chrome (Android or desktop)</Text> you can also tap{" "}
            <Text style={{ color: colors.foreground }}>Connect BLE OBD Adapter (Web){"\n\n"}</Text>
            Compatible: Veepeak OBDCheck BLE, OBDLink MX+, KONNWEI KW902, BAFX 34t5, and most
            ELM327 BLE clones
          </Text>
          {noBleOnPlatform && (
            <View style={[styles.devClientNote, { backgroundColor: colors.warning + "18", borderColor: colors.warning + "44" }]}>
              <Text style={[styles.devClientNoteText, { color: colors.warning }]}>
                BLE requires a custom Expo dev client built with EAS Build. The simulator and web preview use simulated data.
              </Text>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

// ─── Protocol step row ─────────────────────────────────────────────────────────

function ProtocolStepRow({
  step,
}: {
  step: { id: string; text: string; status: string };
}) {
  const colors = useColors();
  const opacity = useSharedValue(1);

  React.useEffect(() => {
    if (step.status === "running") {
      opacity.value = withRepeat(
        withTiming(0.3, { duration: 500, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      );
    } else {
      opacity.value = withTiming(1, { duration: 200 });
    }
  }, [step.status]);

  const dotStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  const dotColor =
    step.status === "done"
      ? colors.success
      : step.status === "running"
      ? colors.warning
      : step.status === "error"
      ? colors.destructive
      : colors.border;

  return (
    <View style={styles.stepRow}>
      <Animated.View style={[styles.stepDot, { backgroundColor: dotColor }, dotStyle]} />
      <Ionicons
        name={
          step.status === "done"
            ? "checkmark"
            : step.status === "error"
            ? "close"
            : "remove"
        }
        size={12}
        color={step.status === "pending" ? colors.border : dotColor}
        style={styles.stepIcon}
      />
      <Text
        style={[
          styles.stepText,
          {
            color:
              step.status === "pending"
                ? colors.mutedForeground
                : step.status === "done"
                ? colors.foreground
                : step.status === "error"
                ? colors.destructive
                : colors.warning,
            fontFamily: "Inter_400Regular",
          },
        ]}
      >
        {step.text}
      </Text>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingHorizontal: 18,
    borderBottomWidth: 1,
  },
  headerTitle: { fontFamily: "Inter_600SemiBold", fontSize: 17 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 14 },

  mfrCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  mfrDot: { width: 10, height: 10, borderRadius: 5 },
  mfrInfo: { gap: 2 },
  mfrLabel: { fontFamily: "Inter_600SemiBold", fontSize: 9, letterSpacing: 0.8 },
  mfrName: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  mfrProtocol: { fontFamily: "Inter_500Medium", fontSize: 11 },

  statusCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
  },
  statusIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  statusInfo: { flex: 1, gap: 4 },
  statusNameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusLabel: { fontFamily: "Inter_600SemiBold", fontSize: 15 },
  realBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 4 },
  realBadgeText: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 0.8 },
  statusSub: { fontFamily: "Inter_400Regular", fontSize: 12 },
  badgeRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 6 },
  modeBadge: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: "flex-start" },
  modeDot: { width: 6, height: 6, borderRadius: 3 },
  modeText: { fontFamily: "Inter_600SemiBold", fontSize: 10 },
  qualityBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: "flex-start" },
  qualityText: { fontFamily: "Inter_600SemiBold", fontSize: 10 },
  disconnectBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  disconnectText: { fontFamily: "Inter_600SemiBold", fontSize: 13 },

  logCard: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 8 },
  logTitle: { fontFamily: "Inter_600SemiBold", fontSize: 10, letterSpacing: 0.8, marginBottom: 2 },
  stepRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepDot: { width: 6, height: 6, borderRadius: 3 },
  stepIcon: { marginRight: -2 },
  stepText: { fontFamily: "Inter_400Regular", fontSize: 12, flex: 1 },

  errorCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  errorText: { fontFamily: "Inter_400Regular", fontSize: 13, flex: 1, lineHeight: 19 },

  permissionCard: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  permissionHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  permissionTitle: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  permissionMessage: { fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18 },
  permissionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
  },
  permissionBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 13, color: "#fff" },

  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 15,
    borderRadius: 13,
  },
  primaryBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 15 },

  scanBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 15,
    borderRadius: 13,
  },
  scanBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 15 },

  demoBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 13,
    borderWidth: 1,
  },
  demoBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  demoBtnSub: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 2 },

  sectionTitle: { fontFamily: "Inter_600SemiBold", fontSize: 10, letterSpacing: 0.8 },

  browserNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  browserNoteText: { fontFamily: "Inter_400Regular", fontSize: 13, flex: 1, lineHeight: 19 },

  noticeCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  noticeText: { fontFamily: "Inter_400Regular", fontSize: 12, flex: 1, lineHeight: 17 },

  infoRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  protoItem: { alignItems: "center", gap: 3 },
  protoShort: { fontFamily: "Inter_700Bold", fontSize: 13 },
  protoName: { fontFamily: "Inter_400Regular", fontSize: 10 },

  simBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  simBtnText: { fontFamily: "Inter_500Medium", fontSize: 13, flex: 1, textAlign: "center" },

  adapterList: { gap: 10 },
  adapterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  adapterIcon: { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  adapterInfo: { flex: 1 },
  adapterName: { fontFamily: "Inter_500Medium", fontSize: 14 },
  adapterType: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 2 },
  signalBars: { flexDirection: "row", alignItems: "flex-end", gap: 2 },
  bar: { width: 4, borderRadius: 2 },

  wifiEntry: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  wifiGuide: { padding: 12, borderRadius: 10, borderWidth: 1, gap: 8 },
  wifiGuideHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 },
  wifiGuideTitle: { fontFamily: "Inter_600SemiBold", fontSize: 12 },
  wifiStep: { flexDirection: "row", alignItems: "center", gap: 9 },
  wifiStepNum: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  wifiStepNumText: { fontFamily: "Inter_700Bold", fontSize: 10 },
  wifiStepText: { fontFamily: "Inter_400Regular", fontSize: 12, flex: 1, lineHeight: 17 },
  wifiSettingsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
  },
  wifiSettingsBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  wifiLabelRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  wifiLabel: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  lastUsedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  lastUsedText: { fontFamily: "Inter_600SemiBold", fontSize: 10 },
  wifiInput: {
    fontFamily: "Inter_400Regular",
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  wifiProbeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  wifiProbeText: { fontFamily: "Inter_500Medium", fontSize: 12, flex: 1 },
  wifiPresetRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  wifiPresetChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  wifiPresetText: { fontFamily: "Inter_500Medium", fontSize: 12 },
  wifiSuggestHintRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: -2 },
  wifiSuggestHint: { fontFamily: "Inter_500Medium", fontSize: 11, flex: 1 },
  wifiHint: { fontFamily: "Inter_400Regular", fontSize: 11 },
  wifiConnectBtn: {
    paddingVertical: 11,
    borderRadius: 9,
    alignItems: "center",
  },
  wifiConnectText: { fontFamily: "Inter_600SemiBold", fontSize: 13 },

  simulateSection: { paddingTop: 14, borderTopWidth: 1, gap: 10 },

  helpCard: { padding: 16, borderRadius: 12, borderWidth: 1, gap: 10 },
  helpTitle: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  helpText: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 20 },
  devClientNote: { padding: 10, borderRadius: 8, borderWidth: 1, marginTop: 4 },
  devClientNoteText: { fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 16 },
});
