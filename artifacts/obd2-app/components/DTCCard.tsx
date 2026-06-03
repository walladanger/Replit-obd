import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons, Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { DTC } from "@/context/OBDContext";

interface DTCCardProps {
  dtc: DTC;
  showExtended?: boolean;
}

export function DTCCard({ dtc, showExtended = false }: DTCCardProps) {
  const colors = useColors();
  const [expanded, setExpanded] = useState(false);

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

  const internalCode = dtc.vagAddress
    ? String(dtc.vagAddress).padStart(5, "0")
    : dtc.bmwHexCode
    ? dtc.bmwHexCode
    : null;

  const hasFreezeFrame = !!dtc.freezeFrame;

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
      {/* Header row */}
      <View style={styles.header}>
        <View style={styles.codeRow}>
          <MaterialCommunityIcons name={severityIcon as any} size={16} color={severityColor} />
          <Text style={[styles.code, { color: colors.foreground }]}>{dtc.code}</Text>
          {internalCode && (
            <View style={[styles.internalBadge, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.internalText, { color: colors.primary }]}>
                {dtc.vagAddress ? `VAG ${internalCode}` : internalCode}
              </Text>
            </View>
          )}
          {dtc.pending && (
            <View style={[styles.pendingBadge, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.pendingText, { color: colors.mutedForeground }]}>PENDING</Text>
            </View>
          )}
        </View>
        <View style={styles.rightRow}>
          {dtc.frequency !== undefined && dtc.frequency > 0 && (
            <View style={[styles.freqBadge, { backgroundColor: severityColor + "22" }]}>
              <Text style={[styles.freqText, { color: severityColor }]}>×{dtc.frequency}</Text>
            </View>
          )}
          <View style={[styles.systemBadge, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.systemText, { color: colors.secondaryForeground }]}>{dtc.system}</Text>
          </View>
        </View>
      </View>

      <Text style={[styles.description, { color: colors.secondaryForeground }]}>
        {dtc.description}
      </Text>

      {/* ECU source label */}
      {showExtended && dtc.ecuName && (
        <View style={styles.ecuRow}>
          <MaterialCommunityIcons name="chip" size={11} color={colors.mutedForeground} />
          <Text style={[styles.ecuText, { color: colors.mutedForeground }]}>
            {dtc.ecuName} ({dtc.ecuAddress?.toUpperCase()})
          </Text>
        </View>
      )}

      {/* Freeze frame expand */}
      {showExtended && hasFreezeFrame && (
        <>
          <TouchableOpacity
            onPress={() => setExpanded((e) => !e)}
            style={styles.ffToggle}
            hitSlop={6}
          >
            <Text style={[styles.ffToggleText, { color: colors.primary }]}>
              Freeze Frame
            </Text>
            <Ionicons
              name={expanded ? "chevron-up" : "chevron-down"}
              size={13}
              color={colors.primary}
            />
          </TouchableOpacity>

          {expanded && dtc.freezeFrame && (
            <View style={[styles.ffGrid, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
              {[
                ["RPM", `${Math.round(dtc.freezeFrame.rpm)}`, "RPM"],
                ["Speed", `${Math.round(dtc.freezeFrame.speed)}`, "km/h"],
                ["Coolant", `${Math.round(dtc.freezeFrame.coolantTemp)}`, "°C"],
                ["Load", `${Math.round(dtc.freezeFrame.engineLoad)}`, "%"],
                ["Throttle", `${Math.round(dtc.freezeFrame.throttlePosition)}`, "%"],
                ["IAT", `${Math.round(dtc.freezeFrame.intakeAirTemp)}`, "°C"],
              ].map(([label, val, unit]) => (
                <View key={label} style={styles.ffCell}>
                  <Text style={[styles.ffLabel, { color: colors.mutedForeground }]}>{label}</Text>
                  <Text style={[styles.ffValue, { color: colors.foreground }]}>
                    {val}
                    <Text style={[styles.ffUnit, { color: colors.mutedForeground }]}> {unit}</Text>
                  </Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 3,
    padding: 14,
    gap: 7,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: 6,
  },
  codeRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  code: { fontFamily: "Inter_700Bold", fontSize: 16, letterSpacing: 0.5 },
  internalBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  internalText: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 0.5 },
  pendingBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  pendingText: { fontFamily: "Inter_600SemiBold", fontSize: 9, letterSpacing: 0.5 },
  rightRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  freqBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  freqText: { fontFamily: "Inter_700Bold", fontSize: 10 },
  systemBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  systemText: { fontFamily: "Inter_500Medium", fontSize: 11 },
  description: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19 },
  ecuRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 },
  ecuText: { fontFamily: "Inter_400Regular", fontSize: 10 },
  ffToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
    alignSelf: "flex-start",
  },
  ffToggleText: { fontFamily: "Inter_500Medium", fontSize: 11 },
  ffGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderRadius: 8,
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  ffCell: { width: "30%", gap: 2 },
  ffLabel: { fontFamily: "Inter_400Regular", fontSize: 9, letterSpacing: 0.4 },
  ffValue: { fontFamily: "Inter_700Bold", fontSize: 12 },
  ffUnit: { fontFamily: "Inter_400Regular", fontSize: 10 },
});
