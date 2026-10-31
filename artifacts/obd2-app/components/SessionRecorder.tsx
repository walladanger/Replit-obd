import React, { useEffect, useRef, useState } from "react";
import { Alert, Share, Text, TouchableOpacity, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Polyline } from "react-native-svg";
import { useOBD } from "@/context/OBDContext";
import { useColors } from "@/hooks/useColors";
import { useSettings } from "@/context/SettingsContext";

type Sample = { time: number; rpm: number | null; speed: number | null; coolant: number | null };
type Session = { id: string; started: number; mode: string; samples: Sample[] };

export function SessionRecorder() {
  const { settings } = useSettings();
  const colors = useColors();
  const { activeVehicleId, connectionMode, liveData, rawPidData, isLiveStreaming, sensorUpdatedAt } = useOBD();
  const key = `recordings:${activeVehicleId}:${connectionMode}`;
  const [sessions, setSessions] = useState<Session[]>([]);
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sampleCount, setSampleCount] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const draft = useRef<Session | null>(null);
  const loadedKey = useRef(key);
  const sessionsRef = useRef<Session[]>([]);

  const persist = async (next: Session[], storageKey = key) => {
    await AsyncStorage.setItem(storageKey, JSON.stringify(next));
    if (loadedKey.current === storageKey) {
      sessionsRef.current = next;
      setSessions(next);
    }
  };

  const save = async () => {
    const current = draft.current;
    if (!current || saving) return;
    setSaving(true);
    setRecording(false);
    try {
      await persist([current, ...sessionsRef.current]);
      if (draft.current?.id === current.id) draft.current = null;
      setSelected(current.id);
    } catch {
      Alert.alert("Recording not saved", "Your recording is still in memory. Tap Save recording to retry.");
    } finally { setSaving(false); }
  };

  useEffect(() => {
    let cancelled = false;
    loadedKey.current = key;
    setReady(false);
    setRecording(false);
    setSessions([]);
    sessionsRef.current = [];
    draft.current = null;
    AsyncStorage.getItem(key).then((value) => {
      if (cancelled) return;
      const saved = value ? JSON.parse(value) as Session[] : [];
      sessionsRef.current = saved;
      setSessions(saved);
      setReady(true);
    }).catch(() => {
      if (!cancelled) Alert.alert("History unavailable", "Recordings could not be loaded.");
    });
    return () => {
      cancelled = true;
      const pending = draft.current;
      if (pending) {
        AsyncStorage.setItem(key, JSON.stringify([pending, ...sessionsRef.current]))
          .catch(() => Alert.alert("Recording not saved", "The interrupted recording could not be saved."));
      }
    };
  }, [key]);

  useEffect(() => {
    if (!recording || !draft.current) return;
    if (!isLiveStreaming) { void save(); return; }
    const now = Date.now();
    const samples = draft.current.samples;
    if (samples.length && now - samples[samples.length - 1].time < 1000) return;
    const value = (field: "rpm" | "speed" | "coolantTemp") => {
      const number = liveData?.[field];
      if (connectionMode === "real" &&
          (rawPidData?.[field] === undefined || now - (sensorUpdatedAt[field] ?? 0) > settings.staleAfterMs)) return null;
      return typeof number === "number" && Number.isFinite(number) ? number : null;
    };
    samples.push({ time: now, rpm: value("rpm"), speed: value("speed"), coolant: value("coolantTemp") });
    setSampleCount(samples.length);
    if (samples.length >= 1800) {
      void save();
      Alert.alert("Recording limit reached", "Recording stopped at 1,800 samples.");
    }
  }, [recording, liveData, isLiveStreaming, settings.staleAfterMs]);

  if (!activeVehicleId) return null;
  return (
    <View style={{ backgroundColor: colors.card, borderRadius: 12, padding: 16, gap: 12, marginVertical: 12 }}>
      <Text style={{ color: colors.foreground, fontSize: 16 }}>Sensor recordings · {connectionMode}</Text>
      <TouchableOpacity disabled={saving || !ready || (!recording && !draft.current && !isLiveStreaming)} onPress={() => {
        if (draft.current) { void save(); return; }
        const now = Date.now();
        draft.current = { id: String(now), started: now, mode: connectionMode, samples: [] };
        setSampleCount(0);
        setRecording(true);
      }}>
        <Text style={{ color: colors.primary }}>
          {recording || draft.current ? `Save recording (${sampleCount} samples)` : isLiveStreaming ? "Start recording" : "Start live data to record"}
        </Text>
      </TouchableOpacity>
      {sessions.map((session) => {
        const expanded = selected === session.id;
        const readings = session.samples.map((sample) => sample.rpm).filter((value): value is number => value !== null);
        const max = Math.max(1, ...readings);
        const start = session.samples[0]?.time ?? session.started;
        const duration = Math.max(1, (session.samples.at(-1)?.time ?? start) - start);
        const segments: string[][] = [[]];
        for (const sample of session.samples) {
          if (sample.rpm === null) { segments.push([]); continue; }
          segments[segments.length - 1].push(`${(sample.time - start) / duration * 300},${90 - sample.rpm / max * 80}`);
        }
        return (
          <View key={session.id} style={{ gap: 8 }}>
            <TouchableOpacity onPress={() => setSelected(expanded ? null : session.id)}>
              <Text style={{ color: colors.foreground }}>{new Date(session.started).toLocaleString()} · {session.samples.length} samples</Text>
            </TouchableOpacity>
            {expanded && <>
              <Text style={{ color: colors.mutedForeground }}>RPM over {Math.round(duration / 1000)} seconds · scale 0–{Math.ceil(max)} RPM</Text>
              <Svg width="100%" height={100} viewBox="0 0 300 100" accessibilityLabel="Recorded RPM trend; gaps indicate missing data">
                {segments.filter((segment) => segment.length > 1).map((segment, index) =>
                  <Polyline key={index} points={segment.join(" ")} fill="none" stroke={colors.primary} strokeWidth={2} />)}
              </Svg>
              <TouchableOpacity onPress={async () => {
                try {
                  const csv = "timestamp,rpm,speed_kmh,coolant_c\n" + session.samples.map((sample) =>
                    [new Date(sample.time).toISOString(), sample.rpm ?? "", sample.speed ?? "", sample.coolant ?? ""].join(",")).join("\n");
                  await Share.share({ title: "Sensor recording CSV", message: csv });
                } catch { Alert.alert("Export failed", "The recording is still saved."); }
              }}><Text style={{ color: colors.primary }}>Share CSV</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => Alert.alert("Delete recording?", "This removes the saved sensor history.", [
                { text: "Cancel", style: "cancel" },
                { text: "Delete", style: "destructive", onPress: () => {
                  void persist(sessions.filter((item) => item.id !== session.id))
                    .catch(() => Alert.alert("Delete failed", "The recording was not removed."));
                } },
              ])}><Text style={{ color: colors.destructive }}>Delete recording</Text></TouchableOpacity>
            </>}
          </View>
        );
      })}
    </View>
  );
}
