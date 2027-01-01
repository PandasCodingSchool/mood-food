import { Stack } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ThemeProvider } from '../src/context/ThemeContext';
import { LiveMoodProvider } from '../src/context/LiveMood';
import { usePhonePortrait } from '../src/hooks/usePhonePortrait';
import { usePushNotifications } from '../src/hooks/usePushNotifications';
import { Component, type ReactNode } from "react";
import { View, Text } from "react-native";
import {
  useFonts,
  Nunito_400Regular,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
  Nunito_900Black,
} from "@expo-google-fonts/nunito";
import { moodfoodFonts, WebAppFrame } from "@moodfood/ui";
import { kcFonts } from "../src/features/kitchen-circle/brand";

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  state = { error: null };
  static getDerivedStateFromError(e: Error) {
    return { error: e.message };
  }
  render() {
    if (this.state.error) {
      return (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: "bold", color: "#ef4444" }}>
            App Error
          </Text>
          <Text style={{ color: "#374151", marginTop: 8, textAlign: "center" }}>
            {this.state.error}
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function RootLayout() {
  usePushNotifications();
  usePhonePortrait();

  const [fontsLoaded] = useFonts({
    Nunito_400Regular,
    Nunito_600SemiBold,
    Nunito_700Bold,
    Nunito_800ExtraBold,
    Nunito_900Black,
    // MoodFood 2.0 design system (Bricolage Grotesque, Geist, Material Symbols)
    ...moodfoodFonts,
    // KitchenCircle sub-brand body face (Figtree)
    ...kcFonts,
  });

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: "#f97316" }} />;
  }

  return (
    <ErrorBoundary>
      <ThemeProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
        {/* MoodFood 2.0 living theme (clock, weather, check-in) for @moodfood/ui screens */}
        <LiveMoodProvider>
          {/* Wide web windows: centred app column instead of edge-to-edge stretch */}
          <WebAppFrame>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: "transparent" },
                animation: "slide_from_right",
              }}
            />
          </WebAppFrame>
        </LiveMoodProvider>
      </GestureHandlerRootView>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
