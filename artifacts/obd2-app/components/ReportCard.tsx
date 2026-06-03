import React from "react";
import { Alert, Share, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons, Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useColors } from "@/hooks/useColors";
import { HealthReport, Vehicle } from "@/context/OBDContext";

interface ReportCardProps {
  report: HealthReport;
  vehicle?: Vehicle;
  onDelete: () => void;
}

export function ReportCard({ report, vehicle, onDelete }: ReportCardProps) {
  const colors = useColors();

  const criticalCount = report.dtcs.filter((d) => d.severity === "critical").length;
  const warningCount = report.dtcs.filter((d) => d.severity === "warning").length;

  const overallStatus =
    criticalCount > 0 ? "CRITICAL" : warningCount > 0 ? "WARNING" : "HEALTHY";

  const statusColor =
    overallStatus === "CRITICAL"
      ? colors.destructive
      : overallStatus === "WARNING"
      ? colors.warning
      : colors.success;

  const dateStr = new Date(report.generatedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const handleShare = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const payload = JSON.stringify(report.aiPayload, null, 2);
    const content = `OBD2 Health Report\n${"=".repeat(40)}\n\n${report.summary}\n\n--- AI Agent Payload ---\n\n${payload}`;
    try {
      await Share.share({ message: content, title: "Vehicle Health Report" });
    } catch {}
  };

  const handleDelete = () => {
    Alert.alert("Delete Report", "Remove this health report?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          onDelete();
        },
      },
    ]);
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <View>
            <Text style={[styles.vehicleName, { color: colors.foreground }]}>
              {vehicle
                ? `${vehicle.year} ${vehicle.make} ${vehicle.model}`
                : "Unknown Vehicle"}
            </Text>
            <Text style={[styles.date, { color: colors.mutedForeground }]}>{dateStr}</Text>
          </View>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: statusColor + "22" }]}>
          <Text style={[styles.statusText, { color: statusColor }]}>{overallStatus}</Text>
        </View>
      </View>

      <Text style={[styles.summary, { color: colors.secondaryForeground }]} numberOfLines={3}>
        {report.summary}
      </Text>

      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={[styles.statNum, { color: colors.destructive }]}>
            {criticalCount}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            Critical
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.stat}>
          <Text style={[styles.statNum, { color: colors.warning }]}>
            {warningCount}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            Warning
          </Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.stat}>
          <Text style={[styles.statNum, { color: colors.foreground }]}>
            {report.dtcs.length}
          </Text>
          <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
            Total DTCs
          </Text>
        </View>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          onPress={handleShare}
          style={[styles.actionBtn, { backgroundColor: colors.primary }]}
          activeOpacity={0.8}
        >
          <MaterialCommunityIcons name="share-variant" size={15} color={colors.primaryForeground} />
          <Text style={[styles.actionText, { color: colors.primaryForeground }]}>
            Share / Email
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleDelete}
          style={[styles.deleteBtn, { backgroundColor: colors.secondary }]}
          activeOpacity={0.8}
        >
          <Ionicons name="trash-outline" size={17} color={colors.destructive} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  vehicleName: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
  date: {
    fontFamily: "Inter_400Regular",
    fontSize: 11,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusText: {
    fontFamily: "Inter_700Bold",
    fontSize: 10,
    letterSpacing: 0.5,
  },
  summary: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    lineHeight: 18,
  },
  stats: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: 10,
    borderRadius: 8,
  },
  stat: {
    alignItems: "center",
    gap: 2,
  },
  statNum: {
    fontFamily: "Inter_700Bold",
    fontSize: 22,
  },
  statLabel: {
    fontFamily: "Inter_400Regular",
    fontSize: 10,
  },
  divider: {
    width: 1,
    height: 30,
  },
  actions: {
    flexDirection: "row",
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
  },
  actionText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 13,
  },
  deleteBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
});
