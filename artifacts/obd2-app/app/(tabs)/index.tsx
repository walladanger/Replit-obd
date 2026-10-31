import React, { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SessionRecorder } from "@/components/SessionRecorder";
import {
  Platform,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useColors } from "@/hooks/useColors";
import { useOBD, LiveData, Manufacturer } from "@/context/OBDContext";
import { GaugeWidget } from "@/components/GaugeWidget";
import { ConnectionBadge } from "@/components/ConnectionBadge";

interface PidDef {
  label: string;
  key: keyof LiveData;
  unit: string;
  min: number;
  max: number;
  warning?: number;
  critical?: number;
  dec?: number;
  size?: "small" | "large";
}

function getPidDefs(manufacturer: Manufacturer): { left: PidDef[]; right: PidDef[]; bottom: [PidDef, PidDef] } {
  if (manufacturer === "VAG") {
    return {
      left: [
        { label: "Fahrzeuggeschw.", key: "speed", unit: "km/h", min: 0, max: 250, warning: 200 },
        { label: "Motorlast", key: "engineLoad", unit: "%", min: 0, max: 100, warning: 80, critical: 95 },
        { label: "KF Trim B1", key: "fuelTrimShortTerm", unit: "%", min: -25, max: 25, warning: 15, critical: 20, dec: 1 },
        { label: "Zündwinkel", key: "timingAdvance", unit: "°", min: -15, max: 45, dec: 1 },
      ],
      right: [
        { label: "Kühlmitteltemp.", key: "coolantTemp", unit: "°C", min: 0, max: 120, warning: 100, critical: 110 },
        { label: "Drosselklappe", key: "throttlePosition", unit: "%", min: 0, max: 100 },
        { label: "Bordspannung", key: "batteryVoltage", unit: "V", min: 10, max: 16, warning: 14.5, dec: 1 },
        { label: "Lambda B1 S1", key: "oxygenSensor", unit: "V", min: 0, max: 1, dec: 2 },
      ],
      bottom: [
        { label: "Saugrohrdruck", key: "intakeManifoldPressure", unit: "kPa", min: 0, max: 255 },
        { label: "Luftmassenstrom", key: "airflowRate", unit: "g/s", min: 0, max: 50, dec: 1 },
      ],
    };
  }

  if (manufacturer === "BMW") {
    return {
      left: [
        { label: "Vehicle Speed", key: "speed", unit: "km/h", min: 0, max: 280, warning: 220 },
        { label: "Engine Load", key: "engineLoad", unit: "%", min: 0, max: 100, warning: 80, critical: 95 },
        { label: "LT Fuel Trim B1", key: "fuelTrimLongTerm", unit: "%", min: -25, max: 25, warning: 15, critical: 20, dec: 1 },
        { label: "VANOS / Timing", key: "timingAdvance", unit: "°", min: -15, max: 45, dec: 1 },
      ],
      right: [
        { label: "Coolant Temp", key: "coolantTemp", unit: "°C", min: 0, max: 120, warning: 100, critical: 118 },
        { label: "Throttle Position", key: "throttlePosition", unit: "%", min: 0, max: 100 },
        { label: "Battery Voltage", key: "batteryVoltage", unit: "V", min: 10, max: 16, warning: 14.5, dec: 1 },
        { label: "Lambda B1 S1", key: "oxygenSensor", unit: "λ", min: 0.7, max: 1.3, dec: 3 },
      ],
      bottom: [
        { label: "Boost Pressure", key: "boostPressure", unit: "bar", min: 0.7, max: 2.2, warning: 1.9, critical: 2.1, dec: 2 },
        { label: "Air Flow (MAF)", key: "airflowRate", unit: "g/s", min: 0, max: 50, dec: 1 },
      ],
    };
  }

  // Generic
  return {
    left: [
      { label: "Speed", key: "speed", unit: "km/h", min: 0, max: 200, warning: 150 },
      { label: "Engine Load", key: "engineLoad", unit: "%", min: 0, max: 100, warning: 80, critical: 95 },
      { label: "Short Fuel Trim", key: "fuelTrimShortTerm", unit: "%", min: -25, max: 25, warning: 15, critical: 20, dec: 1 },
      { label: "Timing Advance", key: "timingAdvance", unit: "°", min: -15, max: 40, dec: 1 },
    ],
    right: [
      { label: "Coolant Temp", key: "coolantTemp", unit: "°C", min: 0, max: 120, warning: 100, critical: 110 },
      { label: "Throttle", key: "throttlePosition", unit: "%", min: 0, max: 100 },
      { label: "Battery", key: "batteryVoltage", unit: "V", min: 10, max: 16, warning: 14.5, dec: 1 },
      { label: "O2 Sensor", key: "oxygenSensor", unit: "V", min: 0, max: 1, dec: 2 },
    ],
    bottom: [
      { label: "Manifold Pressure", key: "intakeManifoldPressure", unit: "kPa", min: 0, max: 255 },
      { label: "Air Flow Rate", key: "airflowRate", unit: "g/s", min: 0, max: 50, dec: 1 },
    ],
  };
}

const INTERVAL_OPTIONS: Array<{ label: string; value: 200 | 500 | 1000 }> = [
  { label: "200ms", value: 200 },
  { label: "500ms", value: 500 },
  { label: "1s", value: 1000 },
];

export default function DashboardScreen() {
  const colors = useColors();
  const [preferences, setPreferences] = useState<{ imperial: boolean; hidden: string[] }>({ imperial: false, hidden: [] });
  const [customizing, setCustomizing] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem("dashboardPreferences").then((saved) => {
      if (saved) setPreferences(JSON.parse(saved));
    }).catch(() => Alert.alert("Settings unavailable", "Dashboard preferences could not be loaded."));
  }, []);
  const savePreferences = (next: typeof preferences) => {
    setPreferences(next);
    void AsyncStorage.setItem("dashboardPreferences", JSON.stringify(next))
      .catch(() => Alert.alert("Settings not saved", "Your changes apply now but could not be saved."));
  };
  const insets = useSafeAreaInsets();
  const {
    connectionStatus,
    connectionMode,
    connectionWarning,
    liveData,
    rawPidData,
    sensorUpdatedAt,
    isLiveStreaming,
    isRealAdapter,
    startLiveStream,
    stopLiveStream,
    vehicles,
    activeVehicleId,
    pollIntervalMs,
    setPollIntervalMs,
    startDemo,
  } = useOBD();

  const activeVehicle = vehicles.find((v) => v.id === activeVehicleId);
  const manufacturer = activeVehicle?.manufacturer ?? "generic";
  const pids = getPidDefs(manufacturer);
  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const handleToggleStream = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (isLiveStreaming) stopLiveStream();
    else if (connectionStatus === "connected") startLiveStream();
    else router.push("/connection");
  };

  const mfrBadge =
    manufacturer === "VAG" ? { label: "VAG", color: "#3B7DD8" }
    : manufacturer === "BMW" ? { label: "BMW", color: "#1C69D4" }
    : null;

  /** Returns true when a PID key is unsupported by the connected vehicle. */
  const isUnsupported = (key: keyof LiveData): boolean => {
    if (!isRealAdapter || !rawPidData) return false;
    return rawPidData[key] === undefined;
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: topPad + 10, paddingBottom: 12, borderBottomColor: colors.border }]}>
        <View>
          <View style={styles.titleRow}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>
              {activeVehicle ? `${activeVehicle.year} ${activeVehicle.make}` : "Dashboard"}
            </Text>
            {mfrBadge && (
              <View style={[styles.mfrBadge, { backgroundColor: mfrBadge.color + "22" }]}>
                <Text style={[styles.mfrBadgeText, { color: mfrBadge.color }]}>{mfrBadge.label}</Text>
              </View>
            )}
          </View>
          {activeVehicle && (
            <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>
              {activeVehicle.model}{activeVehicle.engine ? ` · ${activeVehicle.engine}` : ""}
            </Text>
          )}
        </View>
        <ConnectionBadge />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Open settings" onPress={() => router.push("/settings")}>
          <Text style={{ color: colors.primary, fontFamily: "Inter_600SemiBold", paddingVertical: 12 }}>Settings</Text>
        </TouchableOpacity>
        {/* Live stream toggle */}
        <TouchableOpacity
          onPress={handleToggleStream}
          activeOpacity={0.85}
          style={[styles.streamBtn, { backgroundColor: isLiveStreaming ? colors.primary : colors.secondary }]}
        >
          <MaterialCommunityIcons
            name={isLiveStreaming ? "pause-circle" : "play-circle"}
            size={22}
            color={isLiveStreaming ? colors.primaryForeground : colors.primary}
          />
          <Text style={[styles.streamBtnText, { color: isLiveStreaming ? colors.primaryForeground : colors.foreground }]}>
            {isLiveStreaming
              ? isRealAdapter ? "Live Adapter — Tap to Pause" : "Live — Tap to Pause"
              : connectionStatus === "connected"
              ? "Start Live Data"
              : "Connect Adapter to Start"}
          </Text>
          {isLiveStreaming && (
            <View style={styles.livePill}>
              <View style={[styles.liveDot, { backgroundColor: isRealAdapter ? "#22c55e" : colors.primaryForeground }]} />
              <Text style={[styles.livePillText, { color: isRealAdapter ? "#22c55e" : colors.primaryForeground }]}>
                {isRealAdapter ? "REAL" : "SIM"}
              </Text>
            </View>
          )}
        </TouchableOpacity>

        {/* Poll interval selector — only shown while streaming from a real adapter */}
        {isLiveStreaming && isRealAdapter && (
          <View style={[styles.intervalRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <MaterialCommunityIcons name="timer-outline" size={14} color={colors.mutedForeground} />
            <Text style={[styles.intervalLabel, { color: colors.mutedForeground }]}>Poll Interval:</Text>
            {INTERVAL_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.value}
                onPress={() => setPollIntervalMs(opt.value)}
                style={[
                  styles.intervalBtn,
                  {
                    backgroundColor: pollIntervalMs === opt.value ? colors.primary : colors.secondary,
                    borderColor: pollIntervalMs === opt.value ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.intervalBtnText,
                    { color: pollIntervalMs === opt.value ? colors.primaryForeground : colors.foreground },
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        <SessionRecorder />
        {connectionStatus === "connected" && connectionWarning && (
          <Text accessibilityRole="alert" style={{ color: colors.warning, marginVertical: 12 }}>{connectionWarning}</Text>
        )}
        <Text style={{ color: colors.mutedForeground, marginVertical: 8 }}>
          {activeVehicle ? `${activeVehicle.year} ${activeVehicle.make} ${activeVehicle.model}` : "No vehicle selected"}
          {" · "}{connectionStatus === "connected" ? connectionMode === "real" ? "REAL ADAPTER" : "DEMO DATA" : "DISCONNECTED"}
        </Text>
        <TouchableOpacity onPress={() => setCustomizing(!customizing)}>
          <Text style={{ color: colors.primary, marginVertical: 12 }}>Customize gauges and units</Text>
        </TouchableOpacity>
        {customizing && (
          <View style={{ gap: 12, marginBottom: 16 }}>
            <TouchableOpacity onPress={() => savePreferences({ ...preferences, imperial: !preferences.imperial })}>
              <Text style={{ color: colors.foreground }}>Units: {preferences.imperial ? "mph / °F" : "km/h / °C"} · tap to change</Text>
            </TouchableOpacity>
            {[...pids.left, ...pids.right, ...pids.bottom].map((pid) => (
              <TouchableOpacity key={pid.key} accessibilityRole="checkbox"
                accessibilityState={{ checked: !preferences.hidden.includes(pid.key) }}
                onPress={() => savePreferences({
                  ...preferences,
                  hidden: preferences.hidden.includes(pid.key)
                    ? preferences.hidden.filter((key) => key !== pid.key)
                    : [...preferences.hidden, pid.key],
                })}>
                <Text style={{ color: colors.foreground }}>{preferences.hidden.includes(pid.key) ? "Show" : "Hide"} {pid.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        {liveData ? (
          <>
            {/* Hero RPM gauge */}
            <GaugeWidget
              label="Engine RPM"
              value={liveData.rpm}
              unit="RPM"
              min={0}
              max={manufacturer === "BMW" ? 7500 : 7000}
              warningThreshold={manufacturer === "BMW" ? 6000 : 5500}
              criticalThreshold={manufacturer === "BMW" ? 7000 : 6500}
              size="large"
              isLive={isRealAdapter}
              isUnsupported={isUnsupported("rpm")}
              updatedAt={sensorUpdatedAt?.rpm}
              imperial={preferences.imperial}
            />

            <View style={styles.grid}>
              <View style={styles.col}>
                {pids.left.filter((p) => !preferences.hidden.includes(p.key)).map((p) => (
                  <GaugeWidget
                    key={p.key}
                    label={p.label}
                    value={(liveData[p.key] as number) ?? 0}
                    unit={p.unit}
                    min={p.min}
                    max={p.max}
                    warningThreshold={p.warning}
                    criticalThreshold={p.critical}
                    decimalPlaces={p.dec ?? 0}
                    isLive={isRealAdapter}
                    isUnsupported={isUnsupported(p.key)}
                    updatedAt={sensorUpdatedAt?.[p.key]}
                    imperial={preferences.imperial}
                  />
                ))}
              </View>
              <View style={styles.col}>
                {pids.right.filter((p) => !preferences.hidden.includes(p.key)).map((p) => (
                  <GaugeWidget
                    key={p.key}
                    label={p.label}
                    value={(liveData[p.key] as number) ?? 0}
                    unit={p.unit}
                    min={p.min}
                    max={p.max}
                    warningThreshold={p.warning}
                    criticalThreshold={p.critical}
                    decimalPlaces={p.dec ?? 0}
                    isLive={isRealAdapter}
                    isUnsupported={isUnsupported(p.key)}
                    updatedAt={sensorUpdatedAt?.[p.key]}
                    imperial={preferences.imperial}
                  />
                ))}
              </View>
            </View>

            <View style={styles.row}>
              {pids.bottom.filter((p) => !preferences.hidden.includes(p.key)).map((p) => (
                <View key={p.key} style={{ flex: 1 }}>
                  <GaugeWidget
                    label={p.label}
                    value={(liveData[p.key] as number) ?? 0}
                    unit={p.unit}
                    min={p.min}
                    max={p.max}
                    warningThreshold={p.warning}
                    criticalThreshold={p.critical}
                    decimalPlaces={p.dec ?? 0}
                    isLive={isRealAdapter}
                    isUnsupported={isUnsupported(p.key)}
                    updatedAt={sensorUpdatedAt?.[p.key]}
                    imperial={preferences.imperial}
                  />
                </View>
              ))}
            </View>

            {/* Extra VAG/BMW-specific gauges */}
            {(manufacturer === "VAG" || manufacturer === "BMW") && liveData.intakeAirTemp !== undefined && (
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <GaugeWidget
                    label={manufacturer === "VAG" ? "Ansauglufttemp." : "Intake Air Temp"}
                    value={liveData.intakeAirTemp}
                    unit="°C"
                    min={-20}
                    max={80}
                    warningThreshold={60}
                    isLive={isRealAdapter}
                    isUnsupported={isUnsupported("intakeAirTemp")}
                    updatedAt={sensorUpdatedAt?.intakeAirTemp}
                    imperial={preferences.imperial}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <GaugeWidget
                    label={manufacturer === "VAG" ? "Öltemperatur" : "Engine Oil Temp"}
                    value={liveData.oilTemp ?? 95}
                    unit="°C"
                    min={50}
                    max={160}
                    warningThreshold={140}
                    criticalThreshold={155}
                    isLive={isRealAdapter}
                    isUnsupported={isUnsupported("oilTemp")}
                    updatedAt={sensorUpdatedAt?.oilTemp}
                    imperial={preferences.imperial}
                  />
                </View>
              </View>
            )}
          </>
        ) : (
          <View style={styles.empty}>
            <MaterialCommunityIcons name="car-connected" size={52} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No Live Data</Text>
            <TouchableOpacity onPress={() => router.push("/vehicles")}>
              <Text style={{ color: colors.primary, marginVertical: 8 }}>1. Select your vehicle in the Garage</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.push("/connection")}>
              <Text style={{ color: colors.primary, marginVertical: 8 }}>2. Connect a compatible adapter</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.push("/faults")}>
              <Text style={{ color: colors.primary, marginVertical: 8 }}>3. Scan for fault codes</Text>
            </TouchableOpacity>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              {connectionStatus === "connected"
                ? "Tap Start Live Data to begin streaming sensor values"
                : "Connect an OBD2 adapter to view real-time vehicle data"}
            </Text>
            <TouchableOpacity
              onPress={() => router.push("/connection")}
              style={[styles.connectBtn, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.connectBtnText, { color: colors.primaryForeground }]}>Connect Adapter</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                startDemo();
              }}
              style={styles.demoLink}
            >
              <MaterialCommunityIcons name="play-circle-outline" size={16} color={colors.primary} />
              <Text style={[styles.demoLinkText, { color: colors.primary }]}>Or try Demo Mode</Text>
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
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerTitle: { fontFamily: "Inter_700Bold", fontSize: 22 },
  mfrBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
  mfrBadgeText: { fontFamily: "Inter_700Bold", fontSize: 10, letterSpacing: 0.5 },
  headerSub: { fontFamily: "Inter_400Regular", fontSize: 13, marginTop: 2 },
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
  streamBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 14, flex: 1 },
  livePill: { flexDirection: "row", alignItems: "center", gap: 4 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  livePillText: { fontFamily: "Inter_700Bold", fontSize: 10, letterSpacing: 0.5 },
  intervalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 2,
  },
  intervalLabel: { fontFamily: "Inter_500Medium", fontSize: 12, flex: 1 },
  intervalBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
  },
  intervalBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 11 },
  grid: { flexDirection: "row", gap: 10 },
  col: { flex: 1, gap: 10 },
  row: { flexDirection: "row", gap: 10 },
  empty: { alignItems: "center", justifyContent: "center", gap: 12, paddingTop: 60, paddingHorizontal: 30 },
  emptyTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  emptyText: { fontFamily: "Inter_400Regular", fontSize: 14, textAlign: "center", lineHeight: 21 },
  connectBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10, marginTop: 8 },
  connectBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  demoLink: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, paddingVertical: 6 },
  demoLinkText: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
});
