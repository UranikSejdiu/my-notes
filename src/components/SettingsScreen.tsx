import { actionErrorOptions } from "../lib/actionErrorOptions";
import { useCallback, useRef, useState } from "react";
import { BackHandler, Linking, Pressable, ScrollView, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { ChevronRight, Settings } from "./AppIcons";
import * as DocumentPicker from "expo-document-picker";
import { toast } from "sonner-native";
import { Text } from "./ui/Typography";
import { Button } from "./ui/Button";
import { ConfirmDialog } from "./ConfirmDialog";
import { UpdateCard } from "./UpdateCard";
import { useNavigationBarSpace } from "../lib/navigationBarSpace";
import { useTheme, useThemeColors } from "../lib/theme";
import { usePageMargins } from "../lib/usePageMargins";
import { PreferenceChoices } from "./PreferenceChoices";
import { estimateBackupBytes, estimateCloudBytes, exportBackupToFile, importBackup, previewBackup, readBackupFile, turnOnWeeklyExport } from "../lib/backup";
import { BackupStatus } from "./BackupStatus";
import { backupSizeMessage, cloudBackupWarning } from "../lib/backupSize";
import identity from "../appIdentity.json";

export default function SettingsScreen() {
  const { preference, setTheme } = useTheme();
  const colors = useThemeColors();
  const navigationSpace = useNavigationBarSpace();
  const pageMargins = usePageMargins();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [pending, setPending] = useState<{ json: string; summary: string } | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [backupSize, setBackupSize] = useState<ReturnType<typeof backupSizeMessage> | null>(null);
  const [cloudWarning, setCloudWarning] = useState<string | null>(null);
  const refreshBackupSize = useCallback(() => {
    estimateCloudBytes().then(bytes => setCloudWarning(cloudBackupWarning(bytes)), () => setCloudWarning(null));
    estimateBackupBytes().then(bytes => setBackupSize(backupSizeMessage(bytes)), () => setBackupSize(null));
  }, []);
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => locked.current);
    refreshBackupSize();
    return () => listener.remove();
  }, [refreshBackupSize]));

  const run = async (action: () => Promise<unknown>, message?: string) => {
    if (locked.current) return;
    locked.current = true; setBusy(true);
    setActionError(null);
    try {
      const result = await action();
      if (result !== null && message) toast.success(message);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally { locked.current = false; setBusy(false); refreshBackupSize(); }
  };
  const pick = () => run(async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (result.canceled) return null;
    const json = await readBackupFile(result.assets[0].uri);
    setPending({ json, summary: previewBackup(json) });
  });
  const confirmImport = () => run(async () => {
    if (!pending) return;
    const result = await importBackup(pending.json);
    setPending(null);
    setReceipt(pending.summary);
    if (result.preferences?.theme && result.preferencesRestored) setTheme(result.preferences.theme);
    toast.success(result.preferencesRestored ? "Backup imported" : "Records imported. Some appearance settings could not be restored.");
  });

  return <>
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ paddingBottom: navigationSpace }}>
      <View className="gap-4 pt-4" style={pageMargins}>
        <View className="min-h-[48px] flex-row items-center gap-2">
          <Text accessibilityRole="header" className="min-w-0 flex-1 text-2xl font-semibold text-foreground">Settings</Text>
        </View>
        <View className="gap-3 rounded-[24px] border border-border bg-surface p-4">
          <Text accessibilityRole="header" className="text-base font-semibold text-foreground">Appearance</Text>
          <PreferenceChoices label="Appearance" value={preference} options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}
            disabled={busy} onChange={setTheme} />
        </View>
        <View className="gap-3 rounded-[24px] border border-border bg-surface p-4">
          <Text accessibilityRole="header" className="text-base font-semibold text-foreground">Backup &amp; restore</Text>
          <View className="flex-row flex-wrap gap-2">
            <Button className="min-w-[104px] flex-1" label="Export" disabled={busy} onPress={() => void run(exportBackupToFile, "Backup saved")} />
            <Button className="min-w-[104px] flex-1" label="Import" variant="secondary" disabled={busy} onPress={() => void pick()} />
          </View>
          <BackupStatus disabled={busy} onTurnOn={turnOnWeeklyExport} />
          {cloudWarning && <Text accessibilityRole="alert" className="text-sm font-medium text-foreground">{cloudWarning}</Text>}
          {backupSize && <Text accessibilityRole={backupSize.status === "ok" ? undefined : "alert"}
            className={backupSize.status === "over" ? "text-sm text-destructive" : backupSize.status === "near" ? "text-sm font-medium text-foreground" : "text-sm text-muted-foreground"}>
            {backupSize.text}
          </Text>}
          {receipt && <Text accessibilityRole="alert" className="text-sm text-foreground">Imported records: {receipt}.</Text>}
          {actionError && !pending && <Text accessibilityRole="alert" className="text-sm text-destructive">{actionError}</Text>}
        </View>
        <Pressable disabled={busy} accessibilityState={{ disabled: busy }}
          className="min-h-[56px] flex-row items-center gap-3 rounded-[24px] border border-border bg-surface px-4 py-2 active:opacity-60"
          accessible accessibilityRole="button" accessibilityLabel="Manage app permissions" onPress={() => {
            if (locked.current) return;
            void Linking.openSettings().catch(() => toast.error("Could not open app settings. Open your phone's Settings and select My Notes.", actionErrorOptions));
          }}>
          <View className="h-9 w-9 items-center justify-center rounded-xl bg-muted">
            <Settings size={18} color={colors.foreground} />
          </View>
          <Text className="min-w-0 flex-1 text-[15px] font-medium text-foreground">Manage app permissions</Text>
          <ChevronRight size={18} color={colors.mutedForeground} />
        </Pressable>
        <UpdateCard />
        <View className="gap-3 rounded-[24px] border border-border bg-surface p-4">
          <Text accessibilityRole="header" className="text-base font-semibold text-foreground">About</Text>
          <Text className="text-body-medium text-foreground">Uranik Sejdiu</Text>
          <Button variant="secondary" label="GitHub · UranikSejdiu ↗" accessibilityRole="link" disabled={busy}
            onPress={() => { void Linking.openURL("https://github.com/UranikSejdiu").catch(() => toast.error("Could not open GitHub.", actionErrorOptions)); }} />
        </View>
      </View>
    </ScrollView>
    <ConfirmDialog visible={pending !== null} title={`Import ${identity.title} data?`} message={`${pending?.summary ?? ""}\nThis replaces the current records in ${identity.title}.`} error={actionError} confirmLabel="Import" cancelLabel="Cancel" destructive onClose={() => { if (!locked.current) setPending(null); }} onConfirm={confirmImport} />
  </>;
}
