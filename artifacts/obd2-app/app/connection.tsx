import React, { useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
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
import { useOBD } from "@/context/OBDContext";
import { isWebBluetoothSupported } from "@/services/webBluetooth";

// ─── Simulated adapters (shown as fallback / demo) ────────────────────────────
const MOCK_ADAPTERS = [
  { id: "1", name: "OBDLink MX+", type: "bluetooth", signal: 4 },
  { id: "2", name: "BAFX BT OBD2", type: "bluetooth", signal: 3 },
  { id: "3", name: "Veepeak OBDCheck BLE", type: "bluetooth", signal: 5 },
  { id: "4", name: "ELM327 Wi-Fi", type: "wifi", signal: 4 },
];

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
    vehicles,
    activeVehicleId,
  } = useOBD();
  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const [btError, setBtError] = useState<string | null>(null);
  const [showSimList, setShowSimList] = useState(false);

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

  // ─── Simulation connect ─────────────────────────────────────────────────────
  const handleSimConnect = async (name: string) => {
    setBtError(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setShowSimList(false);
    await connect(name);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleDisconnect = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    disconnect();
    setBtError(null);
    setShowSimList(false);
  };

  const isConnecting = connectionStatus === "connecting";
  const isConnected = connectionStatus === "connected";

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

        {/* BT error */}
        {btError && (
          <View
            style={[
              styles.errorCard,
              { backgroundColor: colors.destructive + "18", borderColor: colors.destructive + "44" },
            ]}
          >
            <Ionicons name="alert-circle-outline" size={18} color={colors.destructive} />
            <Text style={[styles.errorText, { color: colors.destructive }]}>{btError}</Text>
          </View>
        )}

        {/* ── Primary action: real BLE (only when not connected) ── */}
        {!isConnected && !isConnecting && (
          <>
            {isWebBluetoothSupported ? (
              <TouchableOpacity
                onPress={handleBluetooth}
                activeOpacity={0.85}
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
              >
                <MaterialCommunityIcons
                  name="bluetooth-connect"
                  size={20}
                  color={colors.primaryForeground}
                />
                <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
                  Connect BLE OBD Adapter
                </Text>
              </TouchableOpacity>
            ) : (
              <View
                style={[
                  styles.browserNote,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Ionicons name="information-circle-outline" size={20} color={colors.warning} />
                <Text style={[styles.browserNoteText, { color: colors.mutedForeground }]}>
                  Real Bluetooth requires{" "}
                  <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold" }}>
                    Chrome on Android or desktop
                  </Text>
                  . Open this app in Chrome to connect your BLE OBD2 adapter.
                </Text>
              </View>
            )}

            {/* Supported protocols row */}
            <View
              style={[styles.infoRow, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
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

            {/* Simulation fallback */}
            <TouchableOpacity
              onPress={() => setShowSimList((v) => !v)}
              activeOpacity={0.75}
              style={[styles.simBtn, { borderColor: colors.border }]}
            >
              <MaterialCommunityIcons
                name="play-circle-outline"
                size={18}
                color={colors.mutedForeground}
              />
              <Text style={[styles.simBtnText, { color: colors.mutedForeground }]}>
                {showSimList ? "Hide" : "Run Simulation Instead"}
              </Text>
              <Ionicons
                name={showSimList ? "chevron-up" : "chevron-down"}
                size={16}
                color={colors.mutedForeground}
              />
            </TouchableOpacity>

            {showSimList && (
              <View style={styles.adapterList}>
                {MOCK_ADAPTERS.map((adapter) => (
                  <TouchableOpacity
                    key={adapter.id}
                    onPress={() => handleSimConnect(adapter.name)}
                    activeOpacity={0.8}
                    style={[
                      styles.adapterRow,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <View style={[styles.adapterIcon, { backgroundColor: colors.secondary }]}>
                      <MaterialCommunityIcons
                        name={adapter.type === "wifi" ? "wifi" : "bluetooth"}
                        size={20}
                        color={colors.primary}
                      />
                    </View>
                    <View style={styles.adapterInfo}>
                      <Text style={[styles.adapterName, { color: colors.foreground }]}>
                        {adapter.name}
                      </Text>
                      <Text style={[styles.adapterType, { color: colors.mutedForeground }]}>
                        {adapter.type === "wifi" ? "Wi-Fi" : "Bluetooth"} · OBD-II · Simulated
                      </Text>
                    </View>
                    <View style={styles.signalBars}>
                      {[1, 2, 3, 4, 5].map((i) => (
                        <View
                          key={i}
                          style={[
                            styles.bar,
                            {
                              height: 4 + i * 3,
                              backgroundColor: i <= adapter.signal ? colors.success : colors.border,
                            },
                          ]}
                        />
                      ))}
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={18} color={colors.mutedForeground} />
                  </TouchableOpacity>
                ))}
              </View>
            )}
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
            3. Make sure your BLE OBD adapter is powered on and discoverable{"\n\n"}
            4. Open this app in{" "}
            <Text style={{ color: colors.foreground }}>Chrome on Android or desktop</Text>, then tap{" "}
            <Text style={{ color: colors.foreground }}>Connect BLE OBD Adapter{"\n\n"}</Text>
            Compatible: Veepeak OBDCheck BLE, OBDLink MX+, KONNWEI KW902, BAFX 34t5, and most
            ELM327 BLE clones
          </Text>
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
  statusInfo: { flex: 1 },
  statusNameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusLabel: { fontFamily: "Inter_600SemiBold", fontSize: 15 },
  realBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 4 },
  realBadgeText: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 0.8 },
  statusSub: { fontFamily: "Inter_400Regular", fontSize: 12, marginTop: 3 },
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

  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 15,
    borderRadius: 13,
  },
  primaryBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 15 },

  browserNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  browserNoteText: { fontFamily: "Inter_400Regular", fontSize: 13, flex: 1, lineHeight: 19 },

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

  helpCard: { padding: 16, borderRadius: 12, borderWidth: 1, gap: 10 },
  helpTitle: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  helpText: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 20 },
});
