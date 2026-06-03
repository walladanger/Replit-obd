import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useColors } from "@/hooks/useColors";

interface GaugeWidgetProps {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  warningThreshold?: number;
  criticalThreshold?: number;
  decimalPlaces?: number;
  size?: "small" | "large";
}

export function GaugeWidget({
  label,
  value,
  unit,
  min,
  max,
  warningThreshold,
  criticalThreshold,
  decimalPlaces = 0,
  size = "small",
}: GaugeWidgetProps) {
  const colors = useColors();
  const progress = useSharedValue(0);

  const pct = Math.max(0, Math.min(1, (value - min) / (max - min)));

  useEffect(() => {
    progress.value = withSpring(pct, { damping: 15, stiffness: 100 });
  }, [pct]);

  const barStyle = useAnimatedStyle(() => ({
    width: `${progress.value * 100}%`,
  }));

  const isLarge = size === "large";

  const isCritical =
    criticalThreshold !== undefined && value >= criticalThreshold;
  const isWarning =
    !isCritical && warningThreshold !== undefined && value >= warningThreshold;

  const valueColor = isCritical
    ? colors.destructive
    : isWarning
    ? colors.warning
    : colors.primary;

  const barColor = isCritical
    ? colors.destructive
    : isWarning
    ? colors.warning
    : colors.primary;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          padding: isLarge ? 20 : 14,
        },
      ]}
    >
      <Text
        style={[
          styles.label,
          { color: colors.mutedForeground, fontSize: isLarge ? 12 : 10 },
        ]}
      >
        {label.toUpperCase()}
      </Text>
      <View style={styles.valueRow}>
        <Text
          style={[
            styles.value,
            { color: valueColor, fontSize: isLarge ? 36 : 24 },
          ]}
        >
          {value.toFixed(decimalPlaces)}
        </Text>
        <Text style={[styles.unit, { color: colors.mutedForeground }]}>
          {unit}
        </Text>
      </View>
      <View
        style={[styles.barTrack, { backgroundColor: colors.secondary }]}
      >
        <Animated.View
          style={[styles.barFill, barStyle, { backgroundColor: barColor }]}
        />
      </View>
      <View style={styles.rangeRow}>
        <Text style={[styles.rangeText, { color: colors.mutedForeground }]}>
          {min}
        </Text>
        <Text style={[styles.rangeText, { color: colors.mutedForeground }]}>
          {max}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 12,
    borderWidth: 1,
  },
  label: {
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  valueRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 4,
    marginBottom: 10,
  },
  value: {
    fontFamily: "Inter_700Bold",
    lineHeight: 44,
  },
  unit: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
    marginBottom: 6,
  },
  barTrack: {
    height: 4,
    borderRadius: 2,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 2,
  },
  rangeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
  },
  rangeText: {
    fontFamily: "Inter_400Regular",
    fontSize: 9,
  },
});
