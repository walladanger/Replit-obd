import React, { useEffect } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from "react-native-reanimated";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useOBD, ConnectionStatus } from "@/context/OBDContext";
import { router } from "expo-router";

export function ConnectionBadge() {
  const colors = useColors();
  const { connectionStatus, adapterName } = useOBD();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (connectionStatus === "connecting") {
      opacity.value = withRepeat(
        withTiming(0.3, { duration: 600, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      );
    } else {
      opacity.value = withTiming(1, { duration: 200 });
    }
  }, [connectionStatus]);

  const dotStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  const dotColor =
    connectionStatus === "connected"
      ? colors.success
      : connectionStatus === "connecting"
      ? colors.warning
      : colors.mutedForeground;

  const label =
    connectionStatus === "connected"
      ? adapterName ?? "Connected"
      : connectionStatus === "connecting"
      ? "Connecting..."
      : "No Adapter";

  return (
    <TouchableOpacity
      onPress={() => router.push("/connection")}
      style={[styles.badge, { backgroundColor: colors.secondary }]}
    >
      <Animated.View style={[styles.dot, { backgroundColor: dotColor }, dotStyle]} />
      <MaterialCommunityIcons
        name="bluetooth"
        size={13}
        color={colors.mutedForeground}
      />
      <Text style={[styles.label, { color: colors.secondaryForeground }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  label: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
  },
});
