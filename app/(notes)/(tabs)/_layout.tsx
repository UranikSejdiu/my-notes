import { Tabs } from "expo-router";
import { Easing } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { NavigationBar } from "../../../src/components/NavigationBar";
import { NOTES_TABS } from "../../../src/hub/tabs";
import { useThemeColors } from "../../../src/lib/theme";

export default function NotesTabsLayout() {
  const colors = useThemeColors();
  const reducedMotion = useReducedMotion();

  return (
    <Tabs
      screenOptions={() => ({
        headerShown: false,
        animation: reducedMotion ? "none" : "shift",
        transitionSpec: {
          animation: "timing",
          config: { duration: reducedMotion ? 0 : 200, easing: Easing.bezier(0.2, 0, 0, 1) },
        },
        sceneStyle: { backgroundColor: colors.background },
        // Keep the same short path when focus changes or a transition reverses.
        // Opacity and translation run on the navigator's native animation driver.
        sceneStyleInterpolator: reducedMotion ? undefined : ({ current }) => ({
          sceneStyle: {
            opacity: current.progress.interpolate({
              inputRange: [-1, 0, 1],
              outputRange: [0, 1, 0],
              extrapolate: "clamp",
            }),
            transform: [{
              translateX: current.progress.interpolate({
                inputRange: [-1, 0, 1],
                outputRange: [-16, 0, 16],
                extrapolate: "clamp",
              }),
            }],
          },
        }),
      })}
      tabBar={({ state, emitter, navigateToTab }) => {
        const routeName = state.routes[state.index].name;
        return (
          <NavigationBar
            tabs={NOTES_TABS}
            activeTabId={routeName}
            gutter={12}
            onTabPress={(tabId) => {
              const index = state.routes.findIndex((r) => r.name === tabId);
              if (index !== -1) {
                const route = state.routes[index];
                const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                if (!event.defaultPrevented && state.index !== index) navigateToTab(route.key);
              }
            }}
          />
        );
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Notes" }} />
      <Tabs.Screen name="archive" options={{ title: "Archive" }} />
      <Tabs.Screen name="settings" options={{ title: "Settings" }} />
    </Tabs>
  );
}
