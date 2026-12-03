import { Button } from "./ui/Button";
import { AppAlerts } from "./AppAlerts";
import { Text } from "./ui/Typography";
import { Pressable, Modal, View, ScrollView } from "react-native";
import { useRef, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { toast } from "sonner-native";
import { useThemeVariables } from "../lib/theme";
import { usePageMargins } from "../lib/usePageMargins";

interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  error?: string | null;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Optional third action shown between Cancel and the primary action. */
  secondaryLabel?: string;
  secondaryDestructive?: boolean;
  onSecondary?: () => void | Promise<void>;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  visible,
  title,
  message,
  error,
  confirmLabel,
  cancelLabel,
  destructive = false,
  secondaryLabel,
  secondaryDestructive = false,
  onSecondary,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const themeVariables = useThemeVariables();
  const insets = useSafeAreaInsets();
  const { marginLeft, marginRight } = usePageMargins();
  const [isConfirming, setIsConfirming] = useState<"primary" | "secondary" | false>(false);
  const [confirmError, setConfirmError] = useState("");
  if (!visible && confirmError) setConfirmError("");
  const confirmingRef = useRef(false);

  const handleClose = () => {
    if (!confirmingRef.current) onClose();
  };

  const resolvedConfirmLabel = confirmLabel ?? "Confirm";
  const resolvedCancelLabel = cancelLabel ?? "Cancel";

  const handleConfirm = async (which: "primary" | "secondary" = "primary") => {
    const action = which === "secondary" ? onSecondary : onConfirm;
    if (confirmingRef.current || !action) return;
    confirmingRef.current = true;
    setIsConfirming(which);
    try {
      await action();
      setConfirmError("");
    } catch {
      setConfirmError("The action failed. Try again.");
      toast.error("Failed to save.");
    } finally {
      confirmingRef.current = false;
      setIsConfirming(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <Pressable
        className="flex-1 items-center justify-center bg-black/50"
        style={[themeVariables, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, paddingLeft: marginLeft, paddingRight: marginRight }]}
        onPress={handleClose}
        accessible={false}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          className="max-h-full w-full overflow-hidden rounded-[28px] bg-surface-container-high"
          accessible={false}
          accessibilityViewIsModal
        >
          <ScrollView className="min-h-0 grow-0 shrink" contentContainerClassName="p-6">
            <Text accessibilityRole="header" className="text-title-large font-medium text-foreground">
              {title}
            </Text>
            <Text className="mt-3 text-body-medium text-muted-foreground">{message}</Text>

            {(error || confirmError) && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" className="mt-2 text-sm text-destructive">{error || confirmError}</Text>}

            <View className="mt-5 flex-row flex-wrap items-center justify-end gap-2">
              <Button className="max-w-full shrink" label={resolvedCancelLabel} variant="text" disabled={isConfirming !== false} onPress={handleClose} />
              {secondaryLabel && onSecondary && <Button className="max-w-full shrink" label={secondaryLabel} variant={secondaryDestructive ? "destructive" : "secondary"}
                busy={isConfirming === "secondary"} disabled={isConfirming === "primary"} onPress={() => void handleConfirm("secondary")} />}
              <Button className="max-w-full shrink" label={resolvedConfirmLabel} variant={destructive ? "destructive" : "primary"}
                busy={isConfirming === "primary"} disabled={isConfirming === "secondary"} onPress={() => void handleConfirm()} />
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
      {visible && <AppAlerts />}
    </Modal>
  );
}
