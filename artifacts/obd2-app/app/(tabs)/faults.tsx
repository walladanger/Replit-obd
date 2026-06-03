import React from "react";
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
import * as Haptics from "expo-haptics";
import { useColors } from "@/hooks/useColors";
import { useOBD } from "@/context/OBDContext";
import { DTCCard } from "@/components/DTCCard";
import { ConnectionBadge } from "@/components/ConnectionBadge";

export default function FaultsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { dtcs, scanDTCs, clearDTCs, isScanning, connectionStatus } = useOBD();
  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const criticalCount = dtcs.filter((d) => d.severity === "critical").length;
  const warningCount = dtcs.filter((d) => d.severity === "warning").length;

  const handleScan = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await scanDTCs();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleClear = () => {
    if (dtcs.length === 0) return;
    Alert.alert(
      "Clear Fault Codes",
      "This will erase all stored and pending DTCs. The check engine light will turn off. Are you sure?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear All",
          style: "destructive",
          onPress: async () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
            await clearDTCs();
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          },
        },
      ]
    );
  };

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
        <View>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>
            Fault Codes
          </Text>
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>
            {dtcs.length > 0
              ? `${dtcs.length} code${dtcs.length !== 1 ? "s" : ""} found`
              : "No codes stored"}
          </Text>
        </View>
        <ConnectionBadge />
      </View>

      {/* Summary bar */}
      {dtcs.length > 0 && (
        <View
          style={[styles.summaryBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}
        >
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryNum, { color: colors.destructive }]}>
              {criticalCount}
            </Text>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
              Critical
            </Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryNum, { color: colors.warning }]}>
              {warningCount}
            </Text>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
              Warning
            </Text>
          </View>
          <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryNum, { color: colors.foreground }]}>
              {dtcs.filter((d) => d.pending).length}
            </Text>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
              Pending
            </Text>
          </View>
        </View>
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Actions */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={handleScan}
            disabled={isScanning}
            activeOpacity={0.8}
            style={[styles.scanBtn, { backgroundColor: colors.primary }]}
          >
            {isScanning ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <MaterialCommunityIcons
                name="magnify-scan"
                size={18}
                color={colors.primaryForeground}
              />
            )}
            <Text style={[styles.scanBtnText, { color: colors.primaryForeground }]}>
              {isScanning ? "Scanning..." : "Scan for Codes"}
            </Text>
          </TouchableOpacity>

          {dtcs.length > 0 && (
            <TouchableOpacity
              onPress={handleClear}
              disabled={isScanning}
              activeOpacity={0.8}
              style={[styles.clearBtn, { backgroundColor: colors.secondary }]}
            >
              <MaterialCommunityIcons
                name="delete-sweep-outline"
                size={18}
                color={colors.destructive}
              />
              <Text style={[styles.clearBtnText, { color: colors.destructive }]}>
                Clear
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {isScanning ? (
          <View style={styles.scanningState}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.scanningText, { color: colors.foreground }]}>
              Reading fault codes...
            </Text>
            <Text style={[styles.scanningSubText, { color: colors.mutedForeground }]}>
              Querying OBD-II modes 03 and 07
            </Text>
          </View>
        ) : dtcs.length > 0 ? (
          <View style={styles.dtcList}>
            {dtcs.map((dtc) => (
              <DTCCard key={dtc.code} dtc={dtc} />
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <MaterialCommunityIcons
              name="check-circle-outline"
              size={52}
              color={colors.success}
            />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No Fault Codes
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {connectionStatus === "connected"
                ? "Tap Scan to read codes from the vehicle's ECU"
                : "Connect an OBD2 adapter to read fault codes"}
            </Text>
          </View>
        )}

        <View style={{ height: Platform.OS === "web" ? 34 : insets.bottom + 20 }} />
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
  headerTitle: {
    fontFamily: "Inter_700Bold",
    fontSize: 22,
  },
  headerSub: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    marginTop: 2,
  },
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
  scanBtnText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  clearBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 12,
  },
  clearBtnText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  scanningState: {
    alignItems: "center",
    gap: 12,
    paddingTop: 60,
  },
  scanningText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 16,
  },
  scanningSubText: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
  },
  dtcList: { gap: 10 },
  empty: {
    alignItems: "center",
    gap: 12,
    paddingTop: 60,
    paddingHorizontal: 30,
  },
  emptyTitle: {
    fontFamily: "Inter_700Bold",
    fontSize: 18,
  },
  emptyText: {
    fontFamily: "Inter_400Regular",
    fontSize: 14,
    textAlign: "center",
    lineHeight: 21,
  },
});
