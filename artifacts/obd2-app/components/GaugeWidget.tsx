import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useColors } from "@/hooks/useColors";
import { useSettings } from "@/context/SettingsContext";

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
  isLive?: boolean;
  isUnsupported?: boolean;
  updatedAt?: number;
  imperial?: boolean;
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
  isLive = false,
  isUnsupported = false,
  updatedAt,
  imperial = false,
}: GaugeWidgetProps) {
  const { settings } = useSettings();
  if (imperial && (unit === "°C" || unit === "km/h")) {
    const convert = (number: number) => unit === "°C" ? number * 9 / 5 + 32 : number / 1.609344;
    value = convert(value);
    min = convert(min);
    max = convert(max);
    if (warningThreshold !== undefined) warningThreshold = convert(warningThreshold);
    if (criticalThreshold !== undefined) criticalThreshold = convert(criticalThreshold);
    unit = unit === "°C" ? "°F" : "mph";
  }
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isLive) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isLive]);
  const stale = isLive && !!updatedAt && now - updatedAt > settings.staleAfterMs;
  isUnsupported = isUnsupported || !Number.isFinite(value);
  isUnsupported = isUnsupported || stale;
  const colors = useColors();
  const progress = useSharedValue(0);
  const dotOpacity = useSharedValue(1);

  const pct = isUnsupported ? 0 : Math.max(0, Math.min(1, (value - min) / (max - min)));

  useEffect(() => {
    progress.value = settings.reduceGaugeMotion ? pct : withSpring(pct, { damping: 15, stiffness: 100 });
  }, [pct, settings.reduceGaugeMotion]);

  useEffect(() => {
    if (isLive && !isUnsupported && !settings.reduceGaugeMotion) {
      dotOpacity.value = withRepeat(
        withSequence(
          withTiming(0.2, { duration: 700 }),
          withTiming(1, { duration: 700 }),
        ),
        -1,
        false,
      );
    } else {
      dotOpacity.value = settings.reduceGaugeMotion ? 1 : withTiming(1, { duration: 200 });
    }
  }, [isLive, isUnsupported, settings.reduceGaugeMotion]);

  const barStyle = useAnimatedStyle(() => ({
    width: `${progress.value * 100}%`,
  }));

  const liveDotStyle = useAnimatedStyle(() => ({
    opacity: dotOpacity.value,
  }));

  const isLarge = size === "large";

  const isCritical =
    !isUnsupported && criticalThreshold !== undefined && value >= criticalThreshold;
  const isWarning =
    !isUnsupported && !isCritical && warningThreshold !== undefined && value >= warningThreshold;

  const valueColor = isUnsupported
    ? colors.mutedForeground
    : isCritical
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
          backgroundColor: isUnsupported ? colors.card + "88" : colors.card,
          borderColor: isUnsupported ? colors.border + "55" : colors.border,
          padding: isLarge ? 20 : 14,
          opacity: isUnsupported ? 0.55 : 1,
        },
      ]}
    >
      <View style={styles.labelRow}>
        <Text
          style={[
            styles.label,
            { color: colors.mutedForeground, fontSize: isLarge ? 12 : 10 },
          ]}
          numberOfLines={1}
        >
          {label.toUpperCase()}
        </Text>
        {isLive && !isUnsupported && (
          <Animated.View style={[styles.liveDot, liveDotStyle, { backgroundColor: "#22c55e" }]} />
        )}
        {isUnsupported && (
          <View style={[styles.naBadge, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.naBadgeText, { color: colors.mutedForeground }]}>{stale ? "STALE" : "NO DATA"}</Text>
          </View>
        )}
      </View>
      <View style={styles.valueRow}>
        <Text
          style={[
            styles.value,
            { color: valueColor, fontSize: isLarge ? 36 : 24 },
          ]}
        >
          {isUnsupported ? "—" : value.toFixed(decimalPlaces)}
        </Text>
        {!isUnsupported && (
          <Text style={[styles.unit, { color: colors.mutedForeground }]}>
            {unit}
          </Text>
        )}
      </View>
      <View
        style={[styles.barTrack, { backgroundColor: colors.secondary }]}
      >
        {!isUnsupported && (
          <Animated.View
            style={[styles.barFill, barStyle, { backgroundColor: barColor }]}
          />
        )}
      </View>
      <View style={styles.rangeRow}>
        <Text style={[styles.rangeText, { color: colors.mutedForeground }]}>
          {isUnsupported ? "" : min}
        </Text>
        <Text style={[styles.rangeText, { color: colors.mutedForeground }]}>
          {isUnsupported ? "NO DATA" : max}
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
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  label: {
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.8,
    flex: 1,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginLeft: 4,
  },
  naBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginLeft: 4,
  },
  naBadgeText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 8,
    letterSpacing: 0.5,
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
