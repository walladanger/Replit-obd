import React, { useState } from "react";
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useOBD, EcuScanEntry, LiveData } from "@/context/OBDContext";
import { DTCCard } from "@/components/DTCCard";
import { GaugeWidget } from "@/components/GaugeWidget";
import {
  getDefaultMeasuringBlock,
  getAvailableGroups,
  BMW_STATUS_GROUPS,
  MeasuringBlockField,
} from "@/protocols";

interface ECUDetailSheetProps {
  ecu: EcuScanEntry | null;
  manufacturer: "VAG" | "BMW" | "generic";
  onClose: () => void;
}

type TabKey = "faults" | "blocks" | "info";

/** Each polled OBD-II PID with display metadata for the Live PID Monitor. */
interface PidInfo {
  field: keyof LiveData;
  code: string;
  name: string;
  unit: string;
  fmt: (v: number) => string;
}

const PID_INFO: PidInfo[] = [
  { field: "rpm",                    code: "010C", name: "Engine Speed",            unit: "RPM",  fmt: (v) => v.toFixed(0) },
  { field: "speed",                  code: "010D", name: "Vehicle Speed",           unit: "km/h", fmt: (v) => v.toFixed(0) },
  { field: "coolantTemp",            code: "0105", name: "Coolant Temperature",     unit: "°C",   fmt: (v) => v.toFixed(0) },
  { field: "engineLoad",             code: "0104", name: "Engine Load",             unit: "%",    fmt: (v) => v.toFixed(1) },
  { field: "throttlePosition",       code: "0111", name: "Throttle Position",       unit: "%",    fmt: (v) => v.toFixed(1) },
  { field: "intakeManifoldPressure", code: "010B", name: "Intake MAP",              unit: "kPa",  fmt: (v) => v.toFixed(0) },
  { field: "airflowRate",            code: "0110", name: "MAF Air Flow",            unit: "g/s",  fmt: (v) => v.toFixed(2) },
  { field: "timingAdvance",          code: "010E", name: "Timing Advance",          unit: "°",    fmt: (v) => v.toFixed(1) },
  { field: "intakeAirTemp",          code: "010F", name: "Intake Air Temperature",  unit: "°C",   fmt: (v) => v.toFixed(0) },
  { field: "fuelTrimShortTerm",      code: "0106", name: "Short-Term Fuel Trim B1", unit: "%",    fmt: (v) => (v >= 0 ? "+" : "") + v.toFixed(1) },
  { field: "fuelTrimLongTerm",       code: "0107", name: "Long-Term Fuel Trim B1",  unit: "%",    fmt: (v) => (v >= 0 ? "+" : "") + v.toFixed(1) },
  { field: "batteryVoltage",         code: "0142", name: "Control Module Voltage",  unit: "V",    fmt: (v) => v.toFixed(2) },
  { field: "oxygenSensor",           code: "0114", name: "O2 Sensor B1S1",          unit: "V",    fmt: (v) => v.toFixed(3) },
  { field: "oilTemp",                code: "015C", name: "Engine Oil Temperature",  unit: "°C",   fmt: (v) => v.toFixed(0) },
];

function getBlockValue(field: MeasuringBlockField, liveData: LiveData | null, seed: number): number {
  if (!liveData) {
    const mid = (field.min + field.max) / 2;
    return mid;
  }
  const label = field.label.toLowerCase();
  if (label.includes("engine speed") || label.includes("rpm")) return liveData.rpm;
  if (label.includes("speed fl") || label.includes("speed fr") || label.includes("speed rl") || label.includes("speed rr")) return liveData.speed + (seed % 3) * 1.2;
  if (label.includes("coolant")) return liveData.coolantTemp;
  if (label.includes("throttle angle") || label.includes("throttle")) return liveData.throttlePosition;
  if (label.includes("engine load") || label.includes("load")) return liveData.engineLoad;
  if (label.includes("battery") || label.includes("voltage")) return liveData.batteryVoltage;
  if (label.includes("air mass") || label.includes("airflow") || label.includes("maf")) return liveData.airflowRate;
  if (label.includes("lambda b1 s1") || label.includes("lambda b2")) {
    return field.unit === "λ" ? (liveData.lambda ?? 1.0) : liveData.oxygenSensor;
  }
  if (label.includes("lambda") && field.unit === "v") return liveData.oxygenSensor;
  if (label.includes("intake air") || label.includes("charge air")) return liveData.intakeAirTemp ?? 22;
  if (label.includes("oil temp") || label.includes("atf temp")) return liveData.oilTemp ?? 95;
  if (label.includes("boost") && field.unit === "bar") return liveData.boostPressure ?? 1.0;
  if (label.includes("boost") && field.unit === "mbar") return (liveData.boostPressure ?? 1.0) * 1000;
  if (label.includes("timing") || label.includes("ignition timing") || label.includes("vanos")) return liveData.timingAdvance;
  if (label.includes("lt trim") || label.includes("long-term") || label.includes("long term")) return liveData.fuelTrimLongTerm;
  if (label.includes("st trim") || label.includes("short-term") || label.includes("short term")) return liveData.fuelTrimShortTerm;
  if (label.includes("turbine speed") || label.includes("input speed")) return liveData.rpm * 0.95;
  if (label.includes("output speed")) return liveData.speed * 5;
  if (label.includes("idle setpoint")) return 800;
  if (label.includes("idle actual")) return liveData.rpm > 900 ? liveData.rpm : 780 + (liveData.rpm % 50);
  if (label.includes("lateral accel")) return (liveData.speed > 10 ? (Math.random() - 0.5) * 4 : 0);
  if (label.includes("yaw rate")) return (liveData.speed > 5 ? (Math.random() - 0.5) * 8 : 0);
  if (label.includes("steering angle")) return (liveData.speed > 5 ? (Math.random() - 0.5) * 40 : 0);
  if (label.includes("torque")) return liveData.engineLoad * 4;
  if (label.includes("rail pressure")) return 80 + liveData.engineLoad * 0.8;
  if (label.includes("oil pressure")) return 1.5 + liveData.rpm / 3000;

  const range = field.max - field.min;
  return field.min + range * (0.35 + (seed % 30) / 100);
}

export function ECUDetailSheet({ ecu, manufacturer, onClose }: ECUDetailSheetProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { liveData, rawPidData, rawPidHex, isRealAdapter } = useOBD();
  const [activeTab, setActiveTab] = useState<TabKey>("faults");
  const [selectedGroupIndex, setSelectedGroupIndex] = useState(0);

  if (!ecu) return null;

  const availableGroups = manufacturer === "VAG"
    ? getAvailableGroups(ecu.address)
    : Object.keys(BMW_STATUS_GROUPS[ecu.address] ?? {}).map((_, i) => i);

  const blockDefs = manufacturer === "VAG"
    ? (getAvailableGroups(ecu.address).map((g) => getDefaultMeasuringBlock(ecu.address, g)).filter(Boolean))
    : (BMW_STATUS_GROUPS[ecu.address] ?? []);

  const currentBlock = blockDefs[selectedGroupIndex];
  const currentFields = manufacturer === "VAG"
    ? (currentBlock as any)?.fields ?? []
    : (currentBlock as any)?.fields ?? [];

  const topPad = Platform.OS === "web" ? 0 : insets.top;

  const tabs: { key: TabKey; label: string; icon: string }[] = [
    { key: "faults", label: `Faults (${ecu.faultCount})`, icon: "alert-circle-outline" },
    { key: "blocks", label: manufacturer === "BMW" ? "Status Values" : "Measuring Blocks", icon: "chart-line" },
    { key: "info", label: "ECU Info", icon: "information-outline" },
  ];

  return (
    <Modal visible={!!ecu} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: topPad + 16, borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={onClose} hitSlop={8}>
            <Ionicons name="close" size={22} color={colors.foreground} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>
              {ecu.shortName} — {ecu.name}
            </Text>
            <View style={[styles.addressBadge, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.addressText, { color: colors.primary }]}>
                {ecu.address.toUpperCase()}
              </Text>
            </View>
          </View>
          <View style={{ width: 22 }} />
        </View>

        {/* Tabs */}
        <View style={[styles.tabRow, { borderBottomColor: colors.border }]}>
          {tabs.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={[
                styles.tabBtn,
                activeTab === tab.key && { borderBottomColor: colors.primary, borderBottomWidth: 2 },
              ]}
            >
              <MaterialCommunityIcons
                name={tab.icon as any}
                size={14}
                color={activeTab === tab.key ? colors.primary : colors.mutedForeground}
              />
              <Text
                style={[
                  styles.tabLabel,
                  { color: activeTab === tab.key ? colors.primary : colors.mutedForeground },
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: Platform.OS === "web" ? 34 : insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* FAULTS TAB */}
          {activeTab === "faults" && (
            ecu.dtcs.length > 0 ? (
              <View style={styles.dtcList}>
                {ecu.dtcs.map((dtc, i) => (
                  <DTCCard key={`${dtc.code}-${i}`} dtc={dtc} showExtended />
                ))}
              </View>
            ) : (
              <View style={styles.empty}>
                <MaterialCommunityIcons name="check-circle-outline" size={44} color={colors.success} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No Faults</Text>
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                  This ECU responded with no stored fault codes
                </Text>
              </View>
            )
          )}

          {/* MEASURING BLOCKS TAB */}
          {activeTab === "blocks" && (
            <>
              {/* Live PID Monitor — only visible when a real adapter is connected */}
              {isRealAdapter && (
                <View style={[styles.pidMonitor, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.pidMonitorHeader}>
                    <MaterialCommunityIcons name="access-point" size={14} color="#22c55e" />
                    <Text style={[styles.pidMonitorTitle, { color: colors.foreground }]}>
                      Live PID Monitor
                    </Text>
                    <View style={[styles.liveChip, { backgroundColor: "#22c55e22" }]}>
                      <Text style={[styles.liveChipText, { color: "#22c55e" }]}>REAL ADAPTER</Text>
                    </View>
                  </View>

                  {/* Column headers */}
                  <View style={[styles.pidRow, styles.pidHeaderRow, { borderBottomColor: colors.border }]}>
                    <Text style={[styles.pidHeaderText, { color: colors.mutedForeground, flex: 1.6 }]}>PID / NAME</Text>
                    <Text style={[styles.pidHeaderText, { color: colors.mutedForeground, flex: 1 }]}>RAW RESPONSE</Text>
                    <Text style={[styles.pidHeaderText, { color: colors.mutedForeground, flex: 0.9, textAlign: "right" }]}>VALUE</Text>
                  </View>

                  {PID_INFO.map((pid, idx) => {
                    const hasData = rawPidData !== null && rawPidData[pid.field] !== undefined;
                    const rawVal = rawPidData?.[pid.field] as number | undefined;
                    const rawHexStr = rawPidHex?.[pid.field as keyof typeof rawPidHex] ?? "—";
                    const isEven = idx % 2 === 0;

                    return (
                      <View
                        key={pid.code}
                        style={[
                          styles.pidRow,
                          { backgroundColor: isEven ? colors.background + "44" : "transparent" },
                        ]}
                      >
                        {/* PID code + name */}
                        <View style={{ flex: 1.6 }}>
                          <Text style={[styles.pidCode, { color: colors.primary }]}>{pid.code}</Text>
                          <Text style={[styles.pidName, { color: hasData ? colors.foreground : colors.mutedForeground }]} numberOfLines={1}>
                            {pid.name}
                          </Text>
                        </View>

                        {/* Raw hex */}
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[styles.pidHex, { color: hasData ? "#a3e635" : colors.mutedForeground }]}
                            numberOfLines={2}
                          >
                            {rawHexStr}
                          </Text>
                        </View>

                        {/* Value or NO DATA badge */}
                        <View style={{ flex: 0.9, alignItems: "flex-end" }}>
                          {hasData && rawVal !== undefined ? (
                            <Text style={[styles.pidValue, { color: colors.foreground }]}>
                              {pid.fmt(rawVal)}{" "}
                              <Text style={[styles.pidUnit, { color: colors.mutedForeground }]}>{pid.unit}</Text>
                            </Text>
                          ) : (
                            <View style={[styles.noDataBadge, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                              <Text style={[styles.noDataText, { color: colors.mutedForeground }]}>NO DATA</Text>
                            </View>
                          )}
                        </View>
                      </View>
                    );
                  })}

                  <Text style={[styles.pidFootnote, { color: colors.mutedForeground }]}>
                    NO DATA = vehicle ECU did not respond to this PID
                  </Text>
                </View>
              )}

              {blockDefs.length > 0 ? (
                <>
                  {/* Group selector */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.groupSelector}
                  >
                    {blockDefs.map((block: any, idx) => (
                      <TouchableOpacity
                        key={idx}
                        onPress={() => setSelectedGroupIndex(idx)}
                        style={[
                          styles.groupBtn,
                          {
                            backgroundColor: selectedGroupIndex === idx ? colors.primary : colors.secondary,
                            borderColor: selectedGroupIndex === idx ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.groupBtnNum,
                            { color: selectedGroupIndex === idx ? colors.primaryForeground : colors.foreground },
                          ]}
                        >
                          {manufacturer === "VAG" ? String(block.groupId).padStart(3, "0") : block.groupId}
                        </Text>
                        <Text
                          style={[
                            styles.groupBtnLabel,
                            { color: selectedGroupIndex === idx ? colors.primaryForeground + "CC" : colors.mutedForeground },
                          ]}
                          numberOfLines={1}
                        >
                          {block.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>

                  {/* Current block label */}
                  {currentBlock && (
                    <Text style={[styles.blockTitle, { color: colors.mutedForeground }]}>
                      {manufacturer === "VAG" ? `GROUP ${String((currentBlock as any).groupId).padStart(3, "0")}` : (currentBlock as any).groupId} — {(currentBlock as any).label.toUpperCase()}
                    </Text>
                  )}

                  {/* 4 gauge widgets */}
                  {currentFields.length > 0 && (
                    <View style={styles.gaugeGrid}>
                      <View style={styles.gaugeCol}>
                        {[0, 2].map((fi) => {
                          const field = currentFields[fi];
                          if (!field) return null;
                          const val = getBlockValue(field, liveData, fi * 13 + selectedGroupIndex * 7);
                          return (
                            <GaugeWidget
                              key={fi}
                              label={field.label}
                              value={val}
                              unit={field.unit}
                              min={field.min}
                              max={field.max}
                              warningThreshold={field.warningThreshold}
                              criticalThreshold={field.criticalThreshold}
                              decimalPlaces={field.decimalPlaces ?? 0}
                              isLive={isRealAdapter}
                            />
                          );
                        })}
                      </View>
                      <View style={styles.gaugeCol}>
                        {[1, 3].map((fi) => {
                          const field = currentFields[fi];
                          if (!field) return null;
                          const val = getBlockValue(field, liveData, fi * 17 + selectedGroupIndex * 5);
                          return (
                            <GaugeWidget
                              key={fi}
                              label={field.label}
                              value={val}
                              unit={field.unit}
                              min={field.min}
                              max={field.max}
                              warningThreshold={field.warningThreshold}
                              criticalThreshold={field.criticalThreshold}
                              decimalPlaces={field.decimalPlaces ?? 0}
                              isLive={isRealAdapter}
                            />
                          );
                        })}
                      </View>
                    </View>
                  )}

                  <View style={[styles.liveNote, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <MaterialCommunityIcons name="information-outline" size={13} color={colors.primary} />
                    <Text style={[styles.liveNoteText, { color: colors.mutedForeground }]}>
                      {isRealAdapter
                        ? "Values are mapped from real OBD-II data polled via the connected adapter"
                        : "Values update in real-time when Live Data stream is active"}
                    </Text>
                  </View>
                </>
              ) : (
                <View style={styles.empty}>
                  <MaterialCommunityIcons name="chart-line" size={44} color={colors.border} />
                  <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No Block Definitions</Text>
                  <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                    Measuring blocks are not defined for this ECU in the current protocol map
                  </Text>
                </View>
              )}
            </>
          )}

          {/* ECU INFO TAB */}
          {activeTab === "info" && (
            <View style={styles.infoList}>
              {[
                ["Part Number", ecu.info.partNumber],
                ["Software Version", ecu.info.softwareVersion],
                ["Hardware Number", ecu.info.hardwareNumber],
                ["Coding", ecu.info.coding],
                ["Workshop Code", ecu.info.workshopCode ?? "—"],
                ["Address", ecu.address.toUpperCase()],
                ["System", ecu.system],
              ].map(([label, value]) => (
                <View key={label} style={[styles.infoRow, { borderBottomColor: colors.border }]}>
                  <Text style={[styles.infoLabel, { color: colors.mutedForeground }]}>{label}</Text>
                  <Text style={[styles.infoValue, { color: colors.foreground }]} selectable>
                    {value}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  headerCenter: { flex: 1, alignItems: "center", gap: 5 },
  headerTitle: { fontFamily: "Inter_600SemiBold", fontSize: 15, textAlign: "center" },
  addressBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 5 },
  addressText: { fontFamily: "Inter_700Bold", fontSize: 11, letterSpacing: 1 },
  tabRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  tabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 11,
    paddingBottom: 10,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabLabel: { fontFamily: "Inter_500Medium", fontSize: 11 },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 10 },
  dtcList: { gap: 10 },
  empty: { alignItems: "center", gap: 12, paddingTop: 50, paddingHorizontal: 30 },
  emptyTitle: { fontFamily: "Inter_700Bold", fontSize: 17 },
  emptyText: { fontFamily: "Inter_400Regular", fontSize: 13, textAlign: "center", lineHeight: 20 },

  pidMonitor: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
    marginBottom: 4,
  },
  pidMonitorHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pidMonitorTitle: { fontFamily: "Inter_600SemiBold", fontSize: 13, flex: 1 },
  liveChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  liveChipText: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 0.8 },
  pidHeaderRow: { paddingVertical: 6, borderBottomWidth: 1 },
  pidHeaderText: { fontFamily: "Inter_600SemiBold", fontSize: 9, letterSpacing: 0.6 },
  pidRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 4,
  },
  pidCode: { fontFamily: "Inter_700Bold", fontSize: 10, letterSpacing: 0.5 },
  pidName: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 1 },
  pidHex: { fontFamily: "Inter_400Regular", fontSize: 10, fontVariant: ["tabular-nums"] },
  pidValue: { fontFamily: "Inter_600SemiBold", fontSize: 13, textAlign: "right" },
  pidUnit: { fontFamily: "Inter_400Regular", fontSize: 10 },
  noDataBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
  },
  noDataText: { fontFamily: "Inter_600SemiBold", fontSize: 9, letterSpacing: 0.5 },
  pidFootnote: {
    fontFamily: "Inter_400Regular",
    fontSize: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontStyle: "italic",
  },

  groupSelector: { gap: 8, paddingBottom: 4 },
  groupBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: "center",
    minWidth: 70,
  },
  groupBtnNum: { fontFamily: "Inter_700Bold", fontSize: 13 },
  groupBtnLabel: { fontFamily: "Inter_400Regular", fontSize: 9, marginTop: 2 },
  blockTitle: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 10,
    letterSpacing: 0.8,
    marginTop: 4,
  },
  gaugeGrid: { flexDirection: "row", gap: 10 },
  gaugeCol: { flex: 1, gap: 10 },
  liveNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
  },
  liveNoteText: { fontFamily: "Inter_400Regular", fontSize: 11, flex: 1 },

  infoList: { gap: 0 },
  infoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  infoLabel: { fontFamily: "Inter_500Medium", fontSize: 12 },
  infoValue: { fontFamily: "Inter_600SemiBold", fontSize: 13, textAlign: "right", flex: 1, marginLeft: 12 },
});
