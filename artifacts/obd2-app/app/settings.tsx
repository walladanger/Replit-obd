import React from "react";
import { Alert, Platform, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSettings } from "@/context/SettingsContext";
import { useColors } from "@/hooks/useColors";

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { settings, ready, error, updateSettings, resetSettings } = useSettings();
  const text = { color: colors.foreground };
  const muted = { color: colors.mutedForeground };
  const choice = (label: string, selected: boolean, action: () => void) => (
    <TouchableOpacity key={label} accessibilityRole="radio" accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled: !ready }} disabled={!ready}
      onPress={action} style={[styles.choice, { borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.secondary : colors.card }]}>
      <Text style={[styles.label, { color: selected ? colors.primary : colors.foreground }]}>{label}</Text>
    </TouchableOpacity>
  );
  return <ScrollView style={{ flex: 1, backgroundColor: colors.background }}
    contentContainerStyle={[styles.content, { paddingTop: Platform.OS === "web" ? 55 : insets.top + 16, paddingBottom: insets.bottom + 30 }]}>
    <TouchableOpacity accessibilityRole="button" onPress={() => router.canGoBack() ? router.back() : router.replace("/")}>
      <Text style={[styles.label, { color: colors.primary }]}>Back to dashboard</Text>
    </TouchableOpacity>
    <Text style={[styles.title, text]}>Settings</Text>
    <Text style={muted}>Changes apply immediately and are saved on this device.</Text>
    {!ready && <Text style={muted}>Loading settings…</Text>}
    {error && <Text accessibilityRole="alert" style={{ color: colors.destructive }}>{error}</Text>}
    <View style={styles.section}>
      <Text style={[styles.heading, text]}>Live-data refresh</Text>
      <Text style={muted}>Time between polling cycles. Actual speed depends on your adapter and supported sensors. Slower polling reduces adapter traffic.</Text>
      <View style={styles.options}>{([200, 500, 1000] as const).map((ms) =>
        choice(`${ms} ms`, settings.pollIntervalMs === ms, () => updateSettings({ pollIntervalMs: ms })))}</View>
    </View>
    <View style={styles.section}>
      <Text style={[styles.heading, text]}>Reading freshness</Text>
      <Text style={muted}>Mark live gauges STALE after this long without a new reading. Recording freshness checks use the same limit.</Text>
      <View style={styles.options}>{([5000, 15000, 30000] as const).map((ms) =>
        choice(`${ms / 1000} seconds`, settings.staleAfterMs === ms, () => updateSettings({ staleAfterMs: ms })))}</View>
    </View>
    <View style={styles.section}>
      <View style={styles.row}>
        <Text style={[styles.heading, text]}>Reduce gauge motion</Text>
        <Switch accessibilityLabel="Reduce gauge motion" disabled={!ready} value={settings.reduceGaugeMotion}
          onValueChange={(reduceGaugeMotion) => updateSettings({ reduceGaugeMotion })} />
      </View>
      <Text style={muted}>Stop pulsing gauge dots and update gauge bars without animation. Values still update normally.</Text>
    </View>
    <View style={styles.section}>
      <View style={styles.row}>
        <Text style={[styles.heading, text]}>Hide VIN by default</Text>
        <Switch accessibilityLabel="Hide VIN by default" disabled={!ready} value={settings.redactVin}
          onValueChange={(redactVin) => updateSettings({ redactVin })} />
      </View>
      <Text style={muted}>Redact the VIN in shared summaries, JSON and PDF exports. You can override this for an individual report. Saved reports are unchanged.</Text>
    </View>
    <TouchableOpacity accessibilityRole="button" disabled={!ready}
      onPress={() => Alert.alert("Reset settings?", "Restore the four settings on this screen. Vehicles, reports, recordings, saved adapters and dashboard layout will not be deleted.", [
        { text: "Cancel", style: "cancel" }, { text: "Reset", onPress: resetSettings },
      ])} style={[styles.choice, { borderColor: colors.border }]}>
      <Text style={[styles.label, text]}>Reset settings to defaults</Text>
    </TouchableOpacity>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 16 },
  title: { fontFamily: "Inter_700Bold", fontSize: 28 },
  heading: { fontFamily: "Inter_600SemiBold", fontSize: 16, flexShrink: 1 },
  label: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  section: { gap: 12, paddingVertical: 12 },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { padding: 13, borderRadius: 10, borderWidth: 1 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
});
