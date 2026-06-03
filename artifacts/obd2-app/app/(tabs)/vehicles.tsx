import React, { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useColors } from "@/hooks/useColors";
import { useOBD, Vehicle, Manufacturer } from "@/context/OBDContext";
import { VehicleCard } from "@/components/VehicleCard";

interface VehicleForm {
  year: string;
  make: string;
  model: string;
  vin: string;
  engine: string;
  color: string;
  notes: string;
  manufacturer: Manufacturer;
}

const EMPTY_FORM: VehicleForm = {
  year: new Date().getFullYear().toString(),
  make: "",
  model: "",
  vin: "",
  engine: "",
  color: "",
  notes: "",
  manufacturer: "VAG",
};

const MANUFACTURERS: { value: Manufacturer; label: string; sub: string; color: string }[] = [
  { value: "VAG", label: "VAG", sub: "VW · Audi · Skoda · Seat · Porsche", color: "#3B7DD8" },
  { value: "BMW", label: "BMW", sub: "BMW · Mini · Rolls-Royce", color: "#1C69D4" },
  { value: "generic", label: "Generic", sub: "All other OBD-II vehicles", color: "#6B7280" },
];

export default function VehiclesScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { vehicles, activeVehicleId, setActiveVehicleId, addVehicle, updateVehicle, deleteVehicle } = useOBD();
  const topPad = Platform.OS === "web" ? 67 : insets.top;

  const [modalVisible, setModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<VehicleForm>(EMPTY_FORM);

  const openAdd = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setModalVisible(true);
  };

  const openEdit = (vehicle: Vehicle) => {
    setForm({
      year: vehicle.year,
      make: vehicle.make,
      model: vehicle.model,
      vin: vehicle.vin,
      engine: vehicle.engine,
      color: vehicle.color,
      notes: vehicle.notes,
      manufacturer: vehicle.manufacturer ?? "generic",
    });
    setEditingId(vehicle.id);
    setModalVisible(true);
  };

  const handleSave = () => {
    if (!form.make.trim() || !form.model.trim()) {
      Alert.alert("Required Fields", "Please enter at least a make and model.");
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (editingId) {
      updateVehicle(editingId, form);
    } else {
      addVehicle(form);
    }
    setModalVisible(false);
  };

  const handleDelete = (id: string, name: string) => {
    Alert.alert("Delete Vehicle", `Remove "${name}" from your garage?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          deleteVehicle(id);
        },
      },
    ]);
  };

  const field = (
    key: keyof VehicleForm,
    placeholder: string,
    label: string,
    opts?: { keyboardType?: any; autoCapitalize?: any }
  ) => (
    <View style={styles.fieldWrap}>
      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label.toUpperCase()}</Text>
      <TextInput
        value={form[key] as string}
        onChangeText={(t) => setForm((f) => ({ ...f, [key]: t }))}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, { backgroundColor: colors.input, borderColor: colors.border, color: colors.foreground }]}
        keyboardType={opts?.keyboardType ?? "default"}
        autoCapitalize={opts?.autoCapitalize ?? "words"}
      />
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topPad + 10, paddingBottom: 12, borderBottomColor: colors.border }]}>
        <View>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>My Garage</Text>
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>
            {vehicles.length} vehicle{vehicles.length !== 1 ? "s" : ""}
          </Text>
        </View>
        <TouchableOpacity onPress={openAdd} style={[styles.addBtn, { backgroundColor: colors.primary }]}>
          <Ionicons name="add" size={20} color={colors.primaryForeground} />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {vehicles.length > 0 ? (
          vehicles.map((v) => (
            <VehicleCard
              key={v.id}
              vehicle={v}
              isActive={v.id === activeVehicleId}
              onSelect={() => setActiveVehicleId(v.id)}
              onEdit={() => openEdit(v)}
              onDelete={() => handleDelete(v.id, `${v.year} ${v.make} ${v.model}`)}
            />
          ))
        ) : (
          <View style={styles.empty}>
            <Ionicons name="car-outline" size={52} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No Vehicles</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Add your VAG or BMW vehicle to unlock manufacturer-specific diagnostics
            </Text>
            <TouchableOpacity onPress={openAdd} style={[styles.addFirstBtn, { backgroundColor: colors.primary }]}>
              <Text style={[styles.addFirstText, { color: colors.primaryForeground }]}>Add Vehicle</Text>
            </TouchableOpacity>
          </View>
        )}
        <View style={{ height: Platform.OS === "web" ? 34 : insets.bottom + 20 }} />
      </ScrollView>

      {/* Add / Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setModalVisible(false)}>
        <KeyboardAvoidingView
          style={[styles.modal, { backgroundColor: colors.background }]}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
            <TouchableOpacity onPress={() => setModalVisible(false)} hitSlop={8}>
              <Ionicons name="close" size={22} color={colors.foreground} />
            </TouchableOpacity>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {editingId ? "Edit Vehicle" : "Add Vehicle"}
            </Text>
            <TouchableOpacity onPress={handleSave}>
              <Text style={[styles.saveText, { color: colors.primary }]}>Save</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">
            {/* Manufacturer picker */}
            <View style={styles.fieldWrap}>
              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>MANUFACTURER GROUP</Text>
              <View style={styles.mfrPicker}>
                {MANUFACTURERS.map((m) => {
                  const active = form.manufacturer === m.value;
                  return (
                    <TouchableOpacity
                      key={m.value}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        setForm((f) => ({ ...f, manufacturer: m.value }));
                      }}
                      activeOpacity={0.8}
                      style={[
                        styles.mfrOption,
                        {
                          backgroundColor: active ? m.color + "22" : colors.card,
                          borderColor: active ? m.color : colors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.mfrOptionLabel, { color: active ? m.color : colors.foreground }]}>
                        {m.label}
                      </Text>
                      <Text style={[styles.mfrOptionSub, { color: active ? m.color + "BB" : colors.mutedForeground }]}>
                        {m.sub}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.formRow}>
              {field("year", "e.g. 2019", "Year", { keyboardType: "numeric", autoCapitalize: "none" })}
              {field("make", "e.g. Volkswagen", "Make")}
            </View>
            {field("model", "e.g. Golf GTI", "Model")}
            {field("engine", "e.g. 2.0L TFSI", "Engine (optional)")}
            {field("vin", "17-character VIN", "VIN (optional)", { autoCapitalize: "characters" })}
            {field("color", "e.g. Lapiz Blue", "Color (optional)")}

            <View style={styles.fieldWrap}>
              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>NOTES (OPTIONAL)</Text>
              <TextInput
                value={form.notes}
                onChangeText={(t) => setForm((f) => ({ ...f, notes: t }))}
                placeholder="Service history, tune stage, modifications..."
                placeholderTextColor={colors.mutedForeground}
                multiline
                numberOfLines={4}
                style={[styles.input, styles.textArea, { backgroundColor: colors.input, borderColor: colors.border, color: colors.foreground }]}
              />
            </View>
            <View style={{ height: 40 }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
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
  headerTitle: { fontFamily: "Inter_700Bold", fontSize: 22 },
  headerSub: { fontFamily: "Inter_400Regular", fontSize: 13, marginTop: 2 },
  addBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  scroll: { flex: 1 },
  content: { padding: 16, gap: 12 },
  empty: { alignItems: "center", gap: 12, paddingTop: 60, paddingHorizontal: 30 },
  emptyTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  emptyText: { fontFamily: "Inter_400Regular", fontSize: 14, textAlign: "center", lineHeight: 21 },
  addFirstBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10, marginTop: 8 },
  addFirstText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },

  modal: { flex: 1 },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  modalTitle: { fontFamily: "Inter_600SemiBold", fontSize: 16 },
  saveText: { fontFamily: "Inter_600SemiBold", fontSize: 16 },
  modalScroll: { flex: 1 },
  modalContent: { padding: 18, gap: 14 },

  mfrPicker: { gap: 8 },
  mfrOption: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 2,
    gap: 2,
  },
  mfrOptionLabel: { fontFamily: "Inter_700Bold", fontSize: 14 },
  mfrOptionSub: { fontFamily: "Inter_400Regular", fontSize: 11 },

  formRow: { flexDirection: "row", gap: 12 },
  fieldWrap: { flex: 1, gap: 6 },
  fieldLabel: { fontFamily: "Inter_600SemiBold", fontSize: 10, letterSpacing: 0.8 },
  input: { borderRadius: 10, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontFamily: "Inter_400Regular", fontSize: 14 },
  textArea: { height: 90, textAlignVertical: "top" },
});
