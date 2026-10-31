import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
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
import { useOBD, EcuScanEntry } from "@/context/OBDContext";
import { ConnectionBadge } from "@/components/ConnectionBadge";
import { ECUDetailSheet } from "@/components/ECUDetailSheet";

const SYSTEM_ICONS: Record<string, string> = {
  Powertrain: "engine",
  Chassis: "car-cog",
  Body: "car-door",
  Safety: "shield-car",
  Network: "network",
  Security: "lock-outline",
  Infotainment: "radio",
  Drivetrain: "car-shift-pattern",
};

function EcuRow({
  ecu,
  onPress,
}: {
  ecu: EcuScanEntry;
  onPress: () => void;
}) {
  const colors = useColors();
  const pulse = useSharedValue(1);

  React.useEffect(() => {
    if (ecu.status === "scanning") {
      pulse.value = withRepeat(
        withTiming(0.3, { duration: 600, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      );
    } else {
      pulse.value = withTiming(1);
    }
  }, [ecu.status]);

  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  const isFound = ecu.status === "found";
  const isNotFound = ecu.status === "not_found";
  const isScanning = ecu.status === "scanning";
  const hasFaults = ecu.faultCount > 0;

  const faultColor = hasFaults
    ? ecu.dtcs.some((d) => d.severity === "critical")
      ? colors.destructive
      : colors.warning
    : colors.success;

  const statusDotColor = isFound
    ? hasFaults ? faultColor : colors.success
    : isScanning
    ? colors.warning
    : colors.border;

  return (
    <TouchableOpacity
      onPress={isFound ? onPress : undefined}
      activeOpacity={isFound ? 0.75 : 1}
      style={[
        styles.ecuRow,
        {
          backgroundColor: colors.card,
          borderColor: isFound && hasFaults ? faultColor + "44" : colors.border,
          opacity: isNotFound ? 0.45 : 1,
        },
      ]}
    >
      {/* System icon */}
      <View
        style={[
          styles.ecuIcon,
          {
            backgroundColor: isFound
              ? hasFaults ? faultColor + "22" : colors.success + "22"
              : colors.secondary,
          },
        ]}
      >
        <MaterialCommunityIcons
          name={(SYSTEM_ICONS[ecu.system] ?? "chip") as any}
          size={18}
          color={isFound ? (hasFaults ? faultColor : colors.success) : colors.mutedForeground}
        />
      </View>

      {/* Name + address */}
      <View style={styles.ecuInfo}>
        <View style={styles.ecuNameRow}>
          <Text style={[styles.ecuName, { color: isNotFound ? colors.mutedForeground : colors.foreground }]}>
            {ecu.shortName}
          </Text>
          <View style={[styles.addrBadge, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.addrText, { color: colors.primary }]}>
              {ecu.address.toUpperCase()}
            </Text>
          </View>
        </View>
        <Text style={[styles.ecuFullName, { color: colors.mutedForeground }]} numberOfLines={1}>
          {isScanning ? "Querying..." : isNotFound ? (ecu.scanError ? "Read incomplete" : "Not responding") : ecu.name}
        </Text>
        {ecu.scanError && (
          <Text style={[styles.ecuFullName, { color: colors.mutedForeground }]}>
            {ecu.scanError}
          </Text>
        )}
      </View>

      {/* Status indicator */}
      {isScanning ? (
        <Animated.View style={[styles.scanDot, { backgroundColor: colors.warning }, pulseStyle]} />
      ) : isNotFound ? (
        <MaterialCommunityIcons name="minus" size={16} color={colors.border} />
      ) : hasFaults ? (
        <View style={[styles.faultBadge, { backgroundColor: faultColor }]}>
          <Text style={[styles.faultCount, { color: "#fff" }]}>{ecu.faultCount}</Text>
        </View>
      ) : (
        <MaterialCommunityIcons name="check-circle" size={20} color={colors.success} />
      )}

      {isFound && (
        <MaterialCommunityIcons name="chevron-right" size={16} color={colors.mutedForeground} />
      )}
    </TouchableOpacity>
  );
}

export default function FaultsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { ecuScanResults, isSystemScanning, scanAllECUs, cancelScan, clearAllECUs, clearEngineCodes, connectionMode, connectionStatus, vehicles, activeVehicleId } = useOBD();
  const [clearing, setClearing] = useState(false);
  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const [selectedEcu, setSelectedEcu] = useState<EcuScanEntry | null>(null);

  const activeVehicle = vehicles.find((v) => v.id === activeVehicleId);
  const manufacturer = activeVehicle?.manufacturer ?? "generic";

  const scanned = ecuScanResults.length > 0;
  const foundEcus = ecuScanResults.filter((e) => e.status === "found");
  const totalFaults = ecuScanResults.reduce((sum, e) => sum + e.faultCount, 0);
  const criticalCount = ecuScanResults.flatMap((e) => e.dtcs).filter((d) => d.severity === "critical").length;
  const warningCount = ecuScanResults.flatMap((e) => e.dtcs).filter((d) => d.severity === "warning").length;

  const handleScan = async () => {
    if (connectionStatus !== "connected") {
      router.push("/connection");
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await scanAllECUs();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      Alert.alert("Scan incomplete", error instanceof Error ? error.message : "The scan failed. Reconnect and try again.");
    }
  };

  const handleClear = () => {
    if (totalFaults === 0) return;
    Alert.alert(
      "Remove Saved Fault Results",
      "This only removes results saved in the app. It does not clear codes from the vehicle, repair faults, or turn off the check-engine light.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove Results",
          style: "destructive",
          onPress: async () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            await clearAllECUs();
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          },
        },
      ]
    );
  };

  const mfrLabel =
    manufacturer === "VAG" ? "VAG"
    : manufacturer === "BMW" ? "BMW"
    : "OBD-II";

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 10, paddingBottom: 12, borderBottomColor: colors.border }]}>
        <View>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>System Scan</Text>
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>
            {scanned
              ? `${foundEcus.length} ECUs · ${totalFaults} fault${totalFaults !== 1 ? "s" : ""}`
              : `${mfrLabel} multi-ECU diagnostics`}
          </Text>
        </View>
        <ConnectionBadge />
      </View>

      {/* Summary bar */}
      {scanned && !isSystemScanning && totalFaults > 0 && (
        <View style={[styles.summaryBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryNum, { color: colors.destructive }]}>{criticalCount}</Text>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>Critical</Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryNum, { color: colors.warning }]}>{warningCount}</Text>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>Warning</Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryNum, { color: colors.foreground }]}>{foundEcus.length}</Text>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>ECUs Found</Text>
          </View>
        </View>
      )}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {isSystemScanning && !clearing && (
          <TouchableOpacity onPress={cancelScan}>
            <Text style={{ color: colors.primary, marginBottom: 12 }}>Cancel scan after current response</Text>
          </TouchableOpacity>
        )}
        {connectionMode === "real" && connectionStatus === "connected" && (
          <TouchableOpacity disabled={isSystemScanning || clearing} onPress={() => Alert.alert(
            "Clear engine fault codes?",
            "This sends OBD-II Mode 04 to the vehicle. It may erase stored engine faults and freeze-frame evidence and reset emissions readiness. It does not repair faults or clear every control module. A report is saved first. Only proceed while parked with the engine off and ignition on.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Clear engine codes", style: "destructive", onPress: async () => {
                setClearing(true);
                try {
                  await clearEngineCodes();
                  Alert.alert("Clear request acknowledged", "The engine ECU acknowledged the request and a rescan completed. Review the results; faults can return.");
                } catch (error) {
                  Alert.alert("Clearing not verified", error instanceof Error ? error.message : "Reconnect and rescan before drawing conclusions.");
                } finally { setClearing(false); }
              } },
            ],
          )}>
            <Text style={{ color: colors.destructive, marginBottom: 12 }}>{clearing ? "Clearing and rescanning…" : "Clear engine codes on vehicle"}</Text>
          </TouchableOpacity>
        )}
        <Text style={{ color: colors.mutedForeground, marginBottom: 12 }}>
          {manufacturer === "VAG" && Platform.OS !== "web"
            ? "Coverage: supported VAG CAN/UDS modules. Older or unsupported modules may not respond."
            : "Coverage: generic engine OBD-II only. ABS, airbags, body modules and manufacturer-specific BMW diagnostics are not supported by this connection."}
          {"\n"}BLE adapters only; Bluetooth Classic/SPP is not supported. Wi-Fi requires the native app.
        </Text>
        {/* Action row */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={handleScan}
            disabled={isSystemScanning}
            activeOpacity={0.85}
            style={[styles.scanBtn, { backgroundColor: isSystemScanning ? colors.secondary : colors.primary }]}
          >
            {isSystemScanning ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons name="magnify-scan" size={18} color={colors.primaryForeground} />
            )}
            <Text style={[styles.scanBtnText, { color: isSystemScanning ? colors.foreground : colors.primaryForeground }]}>
              {isSystemScanning
                ? "Scanning ECUs..."
                : connectionStatus === "connected"
                ? `Scan All ${mfrLabel} Systems`
                : "Connect to Scan"}
            </Text>
          </TouchableOpacity>

          {scanned && totalFaults > 0 && !isSystemScanning && (
            <TouchableOpacity
              onPress={handleClear}
              accessibilityLabel="Remove saved results only"
              activeOpacity={0.8}
              style={[styles.clearBtn, { backgroundColor: colors.secondary }]}
            >
              <MaterialCommunityIcons name="delete-sweep-outline" size={18} color={colors.destructive} />
            </TouchableOpacity>
          )}
        </View>

        {/* ECU list */}
        {scanned ? (
          <View style={styles.ecuList}>
            {ecuScanResults.map((ecu) => (
              <EcuRow
                key={ecu.address}
                ecu={ecu}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setSelectedEcu(ecu);
                }}
              />
            ))}
          </View>
        ) : !isSystemScanning ? (
          <View style={styles.empty}>
            <MaterialCommunityIcons name="car-search-outline" size={52} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No Scan Data</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {connectionStatus === "connected"
                ? `Tap Scan All ${mfrLabel} Systems to query every ECU in your vehicle`
                : "Connect an OBD2 adapter to begin a full system scan"}
            </Text>
          </View>
        ) : null}

        <View style={{ height: Platform.OS === "web" ? 34 : insets.bottom + 20 }} />
      </ScrollView>

      <ECUDetailSheet
        ecu={selectedEcu}
        manufacturer={manufacturer}
        onClose={() => setSelectedEcu(null)}
      />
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
  headerTitle: { fontFamily: "Inter_700Bold", fontSize: 22 },
  headerSub: { fontFamily: "Inter_400Regular", fontSize: 13, marginTop: 2 },
  summaryBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  summaryItem: { alignItems: "center", gap: 2 },
  summaryNum: { fontFamily: "Inter_700Bold", fontSize: 20 },
  summaryLabel: { fontFamily: "Inter_400Regular", fontSize: 11 },
  summaryDivider: { width: 1, height: 28 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 12 },
  actionRow: { flexDirection: "row", gap: 10 },
  scanBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 13,
    borderRadius: 12,
  },
  scanBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  clearBtn: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  ecuList: { gap: 8 },
  ecuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  ecuIcon: { width: 38, height: 38, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  ecuInfo: { flex: 1, gap: 2 },
  ecuNameRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  ecuName: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  addrBadge: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4 },
  addrText: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 0.5 },
  ecuFullName: { fontFamily: "Inter_400Regular", fontSize: 11 },
  scanDot: { width: 10, height: 10, borderRadius: 5 },
  faultBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  faultCount: { fontFamily: "Inter_700Bold", fontSize: 11 },
  empty: { alignItems: "center", gap: 12, paddingTop: 60, paddingHorizontal: 30 },
  emptyTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  emptyText: { fontFamily: "Inter_400Regular", fontSize: 14, textAlign: "center", lineHeight: 21 },
});
