import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons, Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useColors } from "@/hooks/useColors";
import { Vehicle } from "@/context/OBDContext";

interface VehicleCardProps {
  vehicle: Vehicle;
  isActive: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function VehicleCard({
  vehicle,
  isActive,
  onSelect,
  onEdit,
  onDelete,
}: VehicleCardProps) {
  const colors = useColors();

  const handleSelect = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onSelect();
  };

  return (
    <TouchableOpacity
      onPress={handleSelect}
      activeOpacity={0.8}
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: isActive ? colors.primary : colors.border,
          borderWidth: isActive ? 2 : 1,
        },
      ]}
    >
      <View style={styles.row}>
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: isActive
                ? colors.primary + "22"
                : colors.secondary,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="car-side"
            size={24}
            color={isActive ? colors.primary : colors.mutedForeground}
          />
        </View>
        <View style={styles.info}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, { color: colors.foreground }]}>
              {vehicle.year} {vehicle.make} {vehicle.model}
            </Text>
            {vehicle.manufacturer && vehicle.manufacturer !== "generic" && (
              <View
                style={[
                  styles.mfrBadge,
                  {
                    backgroundColor:
                      vehicle.manufacturer === "BMW" ? "#1C69D422" : "#3B7DD822",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.mfrText,
                    {
                      color: vehicle.manufacturer === "BMW" ? "#1C69D4" : "#3B7DD8",
                    },
                  ]}
                >
                  {vehicle.manufacturer}
                </Text>
              </View>
            )}
          </View>
          {vehicle.vin ? (
            <Text style={[styles.vin, { color: colors.mutedForeground }]}>
              VIN: {vehicle.vin}
            </Text>
          ) : null}
          {vehicle.engine ? (
            <Text style={[styles.engine, { color: colors.mutedForeground }]}>
              {vehicle.engine}
            </Text>
          ) : null}
        </View>
        <View style={styles.actions}>
          <TouchableOpacity onPress={onEdit} style={styles.actionBtn} hitSlop={8}>
            <Ionicons name="pencil-outline" size={18} color={colors.mutedForeground} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onDelete} style={styles.actionBtn} hitSlop={8}>
            <Ionicons name="trash-outline" size={18} color={colors.destructive} />
          </TouchableOpacity>
        </View>
      </View>
      {isActive && (
        <View style={[styles.activeBadge, { backgroundColor: colors.primary }]}>
          <Text style={[styles.activeText, { color: colors.primaryForeground }]}>
            ACTIVE
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    padding: 14,
    gap: 10,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconWrap: {
    width: 46,
    height: 46,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  info: {
    flex: 1,
    gap: 2,
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  name: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
  },
  mfrBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  mfrText: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 0.5 },
  vin: {
    fontFamily: "Inter_400Regular",
    fontSize: 11,
    letterSpacing: 0.3,
  },
  engine: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
  },
  actions: {
    flexDirection: "row",
    gap: 4,
  },
  actionBtn: {
    padding: 6,
  },
  activeBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  activeText: {
    fontFamily: "Inter_700Bold",
    fontSize: 9,
    letterSpacing: 0.8,
  },
});
