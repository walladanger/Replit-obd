import React from "react";
import {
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
import { ReportCard } from "@/components/ReportCard";
import { ConnectionBadge } from "@/components/ConnectionBadge";

export default function ReportsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { reports, generateReport, deleteReport, vehicles, activeVehicleId } = useOBD();
  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const handleGenerate = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const report = generateReport();
    if (report) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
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
            Health Reports
          </Text>
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>
            {reports.length > 0
              ? `${reports.length} report${reports.length !== 1 ? "s" : ""} saved`
              : "AI-formatted vehicle diagnostics"}
          </Text>
        </View>
        <ConnectionBadge />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Generate button */}
        <TouchableOpacity
          onPress={handleGenerate}
          activeOpacity={0.85}
          disabled={!activeVehicleId}
          style={[
            styles.generateBtn,
            {
              backgroundColor: activeVehicleId ? colors.primary : colors.secondary,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="robot-outline"
            size={20}
            color={activeVehicleId ? colors.primaryForeground : colors.mutedForeground}
          />
          <View style={styles.generateBtnContent}>
            <Text
              style={[
                styles.generateBtnTitle,
                {
                  color: activeVehicleId
                    ? colors.primaryForeground
                    : colors.mutedForeground,
                },
              ]}
            >
              Generate AI Health Report
            </Text>
            <Text
              style={[
                styles.generateBtnSub,
                {
                  color: activeVehicleId
                    ? colors.primaryForeground + "BB"
                    : colors.mutedForeground,
                },
              ]}
            >
              {activeVehicleId
                ? "Creates structured JSON payload for AI agents"
                : "Select a vehicle first"}
            </Text>
          </View>
          <MaterialCommunityIcons
            name="chevron-right"
            size={20}
            color={activeVehicleId ? colors.primaryForeground : colors.mutedForeground}
          />
        </TouchableOpacity>

        {/* AI agent info card */}
        <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="information-outline" size={16} color={colors.primary} />
          <Text style={[styles.infoText, { color: colors.secondaryForeground }]}>
            Reports include a structured JSON payload optimized for AI agent consumption — covering DTCs, live sensor data, vehicle metadata, and automated recommendations.
          </Text>
        </View>

        {reports.length > 0 ? (
          <View style={styles.reportList}>
            {reports.map((r, index) => (
              <ReportCard
                key={r.id}
                report={r}
                previous={reports.slice(index + 1).find((older) =>
                  older.vehicleId === r.vehicleId &&
                  (older.aiPayload as { connection_mode?: string }).connection_mode ===
                  (r.aiPayload as { connection_mode?: string }).connection_mode)}
                vehicle={vehicles.find((v) => v.id === r.vehicleId)}
                onDelete={() => deleteReport(r.id)}
              />
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <MaterialCommunityIcons
              name="file-document-outline"
              size={52}
              color={colors.border}
            />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No Reports Yet
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Generate a report after scanning for fault codes to create a comprehensive vehicle health assessment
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
  scroll: { flex: 1 },
  content: { padding: 16, gap: 12 },
  generateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 14,
  },
  generateBtnContent: { flex: 1 },
  generateBtnTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  generateBtnSub: {
    fontFamily: "Inter_400Regular",
    fontSize: 11,
    marginTop: 2,
  },
  infoCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  infoText: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    lineHeight: 18,
    flex: 1,
  },
  reportList: { gap: 12 },
  empty: {
    alignItems: "center",
    gap: 12,
    paddingTop: 40,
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
