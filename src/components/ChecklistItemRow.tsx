import { Text, TextInput } from "./ui/Typography";
import { memo, useEffect, useRef } from "react";
import { Pressable, View, type TextInputInstance as TextInputType } from "react-native";
import Sortable from "react-native-sortables";
import { GripVertical, X } from "./AppIcons";
import { Checkbox } from "./ui/Checkbox";
import { cn } from "../lib/utils";
import { useThemeColors } from "../lib/theme";

/** A checklist item in the editor's local, reorderable form. */
export interface ChecklistEntry {
  key: string;
  text: string;
  checked: boolean;
}

interface ChecklistItemRowProps {
  item: ChecklistEntry;
  disabled?: boolean;
  readOnly?: boolean;
  grouped?: boolean;
  onToggle: (key: string) => void;
  onChangeText: (key: string, text: string) => void;
  onRemove: (key: string) => void;
  registerInput: (key: string, ref: TextInputType | null) => void;
}

export const ChecklistItemRow = memo(function ChecklistItemRow({
  item,
  disabled = false,
  readOnly = false,
  grouped = false,
  onToggle,
  onChangeText,
  onRemove,
  registerInput,
}: ChecklistItemRowProps) {
  const colors = useThemeColors();
  const inputRef = useRef<TextInputType>(null);

  useEffect(() => {
    if (readOnly) return;
    registerInput(item.key, inputRef.current);
    return () => registerInput(item.key, null);
  }, [item.key, readOnly, registerInput]);

  if (readOnly) {
    return (
      <View className={cn("min-h-[64px] flex-row items-start gap-3 px-4 py-2", grouped && "border-b border-border/60")}
        accessible accessibilityRole="checkbox"
        accessibilityLabel={item.text || "List item"}
        accessibilityState={{ checked: item.checked, disabled: true }}>
        <View className="pt-0.5"><Checkbox displayOnly checked={item.checked} /></View>
        <Text selectable className={cn("min-w-0 flex-1 text-sm", item.checked ? "text-muted-foreground line-through" : "text-foreground")}>
          {item.text || "List item"}
        </Text>
      </View>
    );
  }

  return (
    // Opaque, so a dragged row covers the one it passes over.
    <View className={cn("min-h-[64px] flex-row items-start gap-1 bg-background px-2 py-2", grouped && "border-b border-border/60")}>
      <Sortable.Handle>
        <View
          className="h-12 w-12 items-center justify-center rounded-full"
          accessible
          accessibilityRole="button"
          accessibilityLabel="Drag to reorder"
          accessibilityState={{ disabled }}
        >
          <GripVertical size={18} color={colors.mutedForeground} />
        </View>
      </Sortable.Handle>

      <Checkbox checked={item.checked}
        onPress={() => onToggle(item.key)}
        disabled={disabled}
        className="h-12 w-12 items-center justify-center rounded-full active:bg-muted"
        accessibilityLabel={item.text || "List item"}
      />

      <TextInput
        ref={inputRef}
        value={item.text}
        editable={!disabled}
        onChangeText={(text) => onChangeText(item.key, text)}
        // Only while empty: on Android a label replaces the typed text for TalkBack.
        accessibilityLabel={item.text ? undefined : "List item"}
        placeholder="List item"
        placeholderTextColor={colors.mutedForeground}
        multiline
        scrollEnabled={false}
        className="min-h-[48px] min-w-0 flex-1 py-2 text-base text-foreground"
      />

      <Pressable
        onPress={() => onRemove(item.key)}
        disabled={disabled}
        className="h-12 w-12 items-center justify-center rounded-full active:bg-muted"
        accessible
        accessibilityRole="button"
        accessibilityLabel="Delete item"
        accessibilityState={{ disabled }}
      >
        <X size={18} color={colors.mutedForeground} />
      </Pressable>
    </View>
  );
});
