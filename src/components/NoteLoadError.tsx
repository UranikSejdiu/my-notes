import { View } from "react-native";
import { Button } from "./ui/Button";
import { Text } from "./ui/Typography";

/** Full-screen state for a note that could not be opened. Only a read error can be retried. */
export function NoteLoadError({ notFound, onRetry, onBack }: { notFound: boolean; onRetry: () => void; onBack: () => void }) {
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-background px-6">
      <Text accessibilityRole="alert" className="text-sm text-muted-foreground">{notFound ? "Note not found." : "Failed to load data."}</Text>
      {!notFound && <Button label="Try again" onPress={onRetry} />}
      <Button label="Back to notes" variant={notFound ? "primary" : "text"} onPress={onBack} />
    </View>
  );
}
