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
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { useOBD } from "@/context/OBDContext";

const MOCK_ADAPTERS = [
  { id: "1", name: "OBDLink MX+", type: "bluetooth", signal: 4 },
  { id: "2", name: "BAFX BT OBD2", type: "bluetooth", signal: 3 },
  { id: "3", name: "Veepeak OBDCheck", type: "bluetooth", signal: 5 },
  { id: "4", name: "OBD2 WiFi 192.168.0.10", type: "wifi", signal: 4 },
];

export default function ConnectionScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { connectionStatus, adapterName, connect, disconnect } = useOBD();
  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState(false);

  const handleScan = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setScanning(true);
    setScanned(false);
    await new Promise((r) => setTimeout(r, 2000));
    setScanning(false);
    setScanned(true);
  };

  const handleConnect = async (name: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await connect(name);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleDisconnect = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    disconnect();
    setScanned(false);
  };

  const statusColor =
    connectionStatus === "connected"
      ? colors.success
      : connectionStatus === "connecting"
      ? colors.warning
      : colors.mutedForeground;

  const statusLabel =
    connectionStatus === "connected"
      ? `Connected to ${adapterName}`
      : connectionStatus === "connecting"
      ? "Connecting..."
      : "Not Connected";

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: topPad + 10,
            paddingBottom: 12,
            borderBottomColor: colors.border,
            backgroundColor: colors.background,
          },
        ]}
      >
        <TouchableOpacity onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>
          OBD2 Adapter
        </Text>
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
        {/* Status card */}
        <View
          style={[
            styles.statusCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={[styles.statusIconWrap, { backgroundColor: statusColor + "22" }]}>
            <MaterialCommunityIcons
              name={connectionStatus === "connected" ? "bluetooth-connect" : "bluetooth-off"}
              size={32}
              color={statusColor}
            />
          </View>
          <View style={styles.statusInfo}>
            <Text style={[styles.statusLabel, { color: colors.foreground }]}>
              {statusLabel}
            </Text>
            <Text style={[styles.statusSub, { color: colors.mutedForeground }]}>
              {connectionStatus === "connected"
                ? "OBD-II protocol active"
                : "Scan to discover nearby adapters"}
            </Text>
          </View>
          {connectionStatus === "connected" && (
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

        {/* Protocol info */}
        <View style={[styles.infoRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {[
            ["ISO 15765-4", "CAN"],
            ["ISO 14230-4", "KWP"],
            ["SAE J1850", "PWM/VPW"],
          ].map(([proto, short]) => (
            <View key={proto} style={styles.protoItem}>
              <Text style={[styles.protoShort, { color: colors.primary }]}>{short}</Text>
              <Text style={[styles.protoName, { color: colors.mutedForeground }]}>{proto}</Text>
            </View>
          ))}
        </View>

        {/* Scan button */}
        {connectionStatus !== "connected" && (
          <TouchableOpacity
            onPress={handleScan}
            disabled={scanning || connectionStatus === "connecting"}
            activeOpacity={0.85}
            style={[
              styles.scanBtn,
              { backgroundColor: scanning ? colors.secondary : colors.primary },
            ]}
          >
            {scanning ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons
                name="bluetooth-search"
                size={20}
                color={colors.primaryForeground}
              />
            )}
            <Text
              style={[
                styles.scanBtnText,
                {
                  color: scanning
                    ? colors.foreground
                    : colors.primaryForeground,
                },
              ]}
            >
              {scanning ? "Scanning for Adapters..." : "Scan for Adapters"}
            </Text>
          </TouchableOpacity>
        )}

        {/* Adapter list */}
        {scanned && connectionStatus !== "connected" && (
          <>
            <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
              NEARBY ADAPTERS
            </Text>
            <View style={styles.adapterList}>
              {MOCK_ADAPTERS.map((adapter) => (
                <TouchableOpacity
                  key={adapter.id}
                  onPress={() => handleConnect(adapter.name)}
                  activeOpacity={0.8}
                  style={[
                    styles.adapterRow,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                    },
                  ]}
                  disabled={connectionStatus === "connecting"}
                >
                  <View
                    style={[
                      styles.adapterIcon,
                      { backgroundColor: colors.secondary },
                    ]}
                  >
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
                      {adapter.type === "wifi" ? "Wi-Fi" : "Bluetooth"} · OBD-II
                    </Text>
                  </View>
                  {/* Signal bars */}
                  <View style={styles.signalBars}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <View
                        key={i}
                        style={[
                          styles.bar,
                          {
                            height: 4 + i * 3,
                            backgroundColor:
                              i <= adapter.signal
                                ? colors.success
                                : colors.border,
                          },
                        ]}
                      />
                    ))}
                  </View>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={18}
                    color={colors.mutedForeground}
                  />
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}

        {/* Help text */}
        <View style={[styles.helpCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.helpTitle, { color: colors.foreground }]}>
            Connecting a Physical Adapter
          </Text>
          <Text style={[styles.helpText, { color: colors.mutedForeground }]}>
            1. Plug your OBD2 adapter into the vehicle's DLC port (usually under the dash, driver's side){"\n\n"}
            2. Turn ignition to ON or start the engine{"\n\n"}
            3. Pair via Bluetooth in your device Settings (for BT adapters), or connect to the adapter's Wi-Fi network{"\n\n"}
            4. Return here and tap Scan — your adapter will appear in the list
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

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
  statusLabel: { fontFamily: "Inter_600SemiBold", fontSize: 15 },
  statusSub: { fontFamily: "Inter_400Regular", fontSize: 12, marginTop: 2 },
  disconnectBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  disconnectText: { fontFamily: "Inter_600SemiBold", fontSize: 13 },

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

  scanBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
  scanBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },

  sectionTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: 4,
  },
  adapterList: { gap: 10 },
  adapterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  adapterIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  adapterInfo: { flex: 1 },
  adapterName: { fontFamily: "Inter_500Medium", fontSize: 14 },
  adapterType: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 2 },
  signalBars: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 2,
  },
  bar: { width: 4, borderRadius: 2 },

  helpCard: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  helpTitle: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  helpText: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 20 },
});
