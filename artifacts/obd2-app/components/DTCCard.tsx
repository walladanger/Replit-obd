import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { DTC } from "@/context/OBDContext";

interface DTCCardProps {
  dtc: DTC;
}

export function DTCCard({ dtc }: DTCCardProps) {
  const colors = useColors();

  const severityColor =
    dtc.severity === "critical"
      ? colors.destructive
      : dtc.severity === "warning"
      ? colors.warning
      : colors.primary;

  const severityIcon =
    dtc.severity === "critical"
      ? "alert-circle"
      : dtc.severity === "warning"
      ? "alert"
      : "information-outline";

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderLeftColor: severityColor,
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.codeRow}>
          <MaterialCommunityIcons
            name={severityIcon as any}
            size={16}
            color={severityColor}
          />
          <Text style={[styles.code, { color: colors.foreground }]}>
            {dtc.code}
          </Text>
          {dtc.pending && (
            <View style={[styles.pendingBadge, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.pendingText, { color: colors.mutedForeground }]}>
                PENDING
              </Text>
            </View>
          )}
        </View>
        <View style={[styles.systemBadge, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.systemText, { color: colors.secondaryForeground }]}>
            {dtc.system}
          </Text>
        </View>
      </View>
      <Text style={[styles.description, { color: colors.secondaryForeground }]}>
        {dtc.description}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 3,
    padding: 14,
    gap: 8,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  codeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  code: {
    fontFamily: "Inter_700Bold",
    fontSize: 16,
    letterSpacing: 0.5,
  },
  pendingBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  pendingText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 9,
    letterSpacing: 0.5,
  },
  systemBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  systemText: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
  },
  description: {
    fontFamily: "Inter_400Regular",
    fontSize: 13,
    lineHeight: 19,
  },
});
