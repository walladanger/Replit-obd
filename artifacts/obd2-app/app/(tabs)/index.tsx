import React, { useEffect } from "react";
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons, Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { useOBD } from "@/context/OBDContext";
import { GaugeWidget } from "@/components/GaugeWidget";
import { ConnectionBadge } from "@/components/ConnectionBadge";

export default function DashboardScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { connectionStatus, liveData, isLiveStreaming, startLiveStream, stopLiveStream, vehicles, activeVehicleId } = useOBD();

  const activeVehicle = vehicles.find((v) => v.id === activeVehicleId);

  const handleToggleStream = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (isLiveStreaming) stopLiveStream();
    else if (connectionStatus === "connected") startLiveStream();
    else router.push("/connection");
  };

  const topPad = Platform.OS === "web" ? 67 : insets.top;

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
            {activeVehicle
              ? `${activeVehicle.year} ${activeVehicle.make}`
              : "Dashboard"}
          </Text>
          {activeVehicle && (
            <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>
              {activeVehicle.model}
              {activeVehicle.engine ? ` · ${activeVehicle.engine}` : ""}
            </Text>
          )}
        </View>
        <ConnectionBadge />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Live stream toggle */}
        <TouchableOpacity
          onPress={handleToggleStream}
          activeOpacity={0.85}
          style={[
            styles.streamBtn,
            {
              backgroundColor: isLiveStreaming
                ? colors.primary
                : colors.secondary,
            },
          ]}
        >
          <MaterialCommunityIcons
            name={isLiveStreaming ? "pause-circle" : "play-circle"}
            size={22}
            color={isLiveStreaming ? colors.primaryForeground : colors.primary}
          />
          <Text
            style={[
              styles.streamBtnText,
              {
                color: isLiveStreaming
                  ? colors.primaryForeground
                  : colors.foreground,
              },
            ]}
          >
            {isLiveStreaming
              ? "Live — Tap to Pause"
              : connectionStatus === "connected"
              ? "Start Live Data"
              : "Connect Adapter to Start"}
          </Text>
          {isLiveStreaming && (
            <View style={[styles.liveDot, { backgroundColor: colors.primaryForeground }]} />
          )}
        </TouchableOpacity>

        {liveData ? (
          <>
            {/* Big RPM gauge */}
            <GaugeWidget
              label="Engine RPM"
              value={liveData.rpm}
              unit="RPM"
              min={0}
              max={7000}
              warningThreshold={5000}
              criticalThreshold={6500}
              size="large"
            />

            <View style={styles.grid}>
              <View style={styles.col}>
                <GaugeWidget
                  label="Speed"
                  value={liveData.speed}
                  unit="km/h"
                  min={0}
                  max={200}
                  warningThreshold={150}
                />
                <GaugeWidget
                  label="Engine Load"
                  value={liveData.engineLoad}
                  unit="%"
                  min={0}
                  max={100}
                  warningThreshold={80}
                  criticalThreshold={95}
                />
                <GaugeWidget
                  label="Short Fuel Trim"
                  value={liveData.fuelTrimShortTerm}
                  unit="%"
                  min={-25}
                  max={25}
                  warningThreshold={15}
                  criticalThreshold={20}
                  decimalPlaces={1}
                />
                <GaugeWidget
                  label="Timing Advance"
                  value={liveData.timingAdvance}
                  unit="°"
                  min={-15}
                  max={40}
                  decimalPlaces={1}
                />
              </View>
              <View style={styles.col}>
                <GaugeWidget
                  label="Coolant Temp"
                  value={liveData.coolantTemp}
                  unit="°C"
                  min={0}
                  max={120}
                  warningThreshold={100}
                  criticalThreshold={110}
                />
                <GaugeWidget
                  label="Throttle"
                  value={liveData.throttlePosition}
                  unit="%"
                  min={0}
                  max={100}
                />
                <GaugeWidget
                  label="Battery"
                  value={liveData.batteryVoltage}
                  unit="V"
                  min={10}
                  max={16}
                  warningThreshold={14.5}
                  decimalPlaces={1}
                />
                <GaugeWidget
                  label="O2 Sensor"
                  value={liveData.oxygenSensor}
                  unit="V"
                  min={0}
                  max={1}
                  decimalPlaces={2}
                />
              </View>
            </View>

            {/* MAP & MAF */}
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <GaugeWidget
                  label="Manifold Pressure"
                  value={liveData.intakeManifoldPressure}
                  unit="kPa"
                  min={0}
                  max={255}
                />
              </View>
              <View style={{ flex: 1 }}>
                <GaugeWidget
                  label="Air Flow Rate"
                  value={liveData.airflowRate}
                  unit="g/s"
                  min={0}
                  max={50}
                  decimalPlaces={1}
                />
              </View>
            </View>
          </>
        ) : (
          <View style={styles.empty}>
            <MaterialCommunityIcons
              name="car-connected"
              size={52}
              color={colors.border}
            />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No Live Data
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {connectionStatus === "connected"
                ? "Tap Start Live Data to begin streaming sensor values"
                : "Connect an OBD2 adapter to view real-time vehicle data"}
            </Text>
            <TouchableOpacity
              onPress={() => router.push("/connection")}
              style={[styles.connectBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.connectBtnText, { color: colors.primaryForeground }]}>
                Connect Adapter
              </Text>
            </TouchableOpacity>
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
  content: { padding: 16, gap: 10 },
  streamBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    marginBottom: 2,
  },
  streamBtnText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
    flex: 1,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  grid: {
    flexDirection: "row",
    gap: 10,
  },
  col: { flex: 1, gap: 10 },
  row: { flexDirection: "row", gap: 10 },
  empty: {
    alignItems: "center",
    justifyContent: "center",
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
  connectBtn: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 8,
  },
  connectBtnText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
});
