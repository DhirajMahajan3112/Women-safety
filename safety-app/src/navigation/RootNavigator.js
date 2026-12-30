import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useFonts } from "expo-font";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { NavigationContainer, DefaultTheme, DarkTheme, getStateFromPath } from "@react-navigation/native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as ExpoLinking from "expo-linking";
import { navigationRef } from "./navigationRef";
import SignInScreen from "../screens/auth/SignInScreen";
import SignUpScreen from "../screens/auth/SignUpScreen";
import ForgotPasswordScreen from "../screens/auth/ForgotPasswordScreen";
import ResetPasswordScreen from "../screens/auth/ResetPasswordScreen";
import OtpSignInScreen from "../screens/auth/OtpSignInScreen";
import AppNavigator from "./AppNavigator";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { AlertProvider } from "../context/AlertContext";
import { ToastProvider } from "../context/ToastContext";
import { SettingsProvider, useSettings } from "../context/SettingsContext";
import AmbientBackground from "../components/AmbientBackground";
import BrandMark from "../components/BrandMark";
import { colors, gradients, setThemeMode, subscribeTheme } from "../theme";

const Stack = createNativeStackNavigator();

const LINKING = {
  prefixes: ["suraksha://", ExpoLinking.createURL("/")],
  getStateFromPath: (path, config) => {
    // Strip OAuth fragments (#id_token=...) before route matching — SignInScreen
    // consumes those separately. Map backend "login" alias to SignIn.
    const clean = String(path || "").split("#")[0];
    const [head, ...rest] = clean.replace(/^\/+/, "").split("/");
    const alias = head === "login" ? "signin" : head === "forgot" ? "forgot-password" : head;
    const normalised = [alias, ...rest].join("/");
    return getStateFromPath(normalised, config);
  },
  config: {
    screens: {
      SignIn: "signin",
      SignUp: "signup",
      OtpSignIn: "otp",
      ForgotPassword: "forgot-password",
      ResetPassword: {
        path: "reset-password",
        parse: { token: (t) => decodeURIComponent(t || "") },
      },
      App: {
        screens: {
          Tabs: {
            screens: {
              Home: "home",
              Nearby: "nearby",
              Safety: "safety-check",
              History: "history",
              Profile: "profile",
            },
          },
          ActiveAlert: "active-alert",
          SafeRoute: "safe-route",
          Contacts: "contacts",
        },
      },
    },
  },
};

const FONT_MAP = {
  Sora_400Regular: require("../../assets/fonts/Sora_400Regular.ttf"),
  Sora_600SemiBold: require("../../assets/fonts/Sora_600SemiBold.ttf"),
  Sora_700Bold: require("../../assets/fonts/Sora_700Bold.ttf"),
  Sora_800ExtraBold: require("../../assets/fonts/Sora_800ExtraBold.ttf"),
  Manrope_400Regular: require("../../assets/fonts/Manrope_400Regular.ttf"),
  Manrope_500Medium: require("../../assets/fonts/Manrope_500Medium.ttf"),
  Manrope_600SemiBold: require("../../assets/fonts/Manrope_600SemiBold.ttf"),
  Manrope_700Bold: require("../../assets/fonts/Manrope_700Bold.ttf"),
  Manrope_800ExtraBold: require("../../assets/fonts/Manrope_800ExtraBold.ttf"),
};

function RootNavigator() {
  const { isAuthenticated, booting } = useAuth();
  const { settings } = useSettings();
  const [, force] = useState(0);
  const [fontsLoaded, fontError] = useFonts(FONT_MAP);
  // Authentication uses the cinematic dark palette; the saved light/dark
  // preference applies to the in-app experience after sign-in.
  const themeMode = isAuthenticated ? settings.themeMode : "dark";

  useEffect(() => subscribeTheme(() => force((n) => n + 1)), []);

  useEffect(() => {
    setThemeMode(themeMode);
  }, [themeMode]);

  const navTheme = useMemo(() => {
    const base = themeMode === "light" ? DefaultTheme : DarkTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.primary,
        background: colors.bg,
        card: colors.surface,
        text: colors.text,
        border: colors.border,
      },
    };
  }, [themeMode]);

  if (booting || (!fontsLoaded && !fontError)) {
    return (
      <LinearGradient colors={gradients.aurora} style={s.splash}>
        <AmbientBackground intensity={1.2} />
        <View style={s.splashInner}>
          <BrandMark size={78} iconSize={38} />
          <Text style={s.splashBrand}>SURAKSHA</Text>
          <Text style={s.splashTag}>PERSONAL SAFETY OS</Text>
          <ActivityIndicator size="small" color="#A79DFF" style={s.splashLoader} />
        </View>
      </LinearGradient>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} linking={LINKING} theme={navTheme}>
      <StatusBar style={themeMode === "light" ? "dark" : "light"} />
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        {isAuthenticated ? (
          <Stack.Screen name="App" component={AppNavigator} />
        ) : (
          <>
            <Stack.Screen name="SignIn" component={SignInScreen} />
            <Stack.Screen
              name="SignUp"
              component={SignUpScreen}
              options={{ animation: "slide_from_bottom" }}
            />
            <Stack.Screen name="OtpSignIn" component={OtpSignInScreen} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
            <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function Root() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <AuthProvider>
          <AlertProvider>
            <ToastProvider>
              <RootNavigator />
            </ToastProvider>
          </AlertProvider>
        </AuthProvider>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  splash: { flex: 1, alignItems: "center", justifyContent: "center" },
  splashInner: { alignItems: "center" },
  splashBrand: {
    color: "#FFFFFF", fontSize: 30, letterSpacing: 5, marginTop: 22,
    fontFamily: "Sora_800ExtraBold",
  },
  splashTag: {
    color: "rgba(153,246,228,0.85)", fontSize: 10, letterSpacing: 3.2, marginTop: 8,
    fontFamily: "Manrope_700Bold",
  },
  splashLoader: { marginTop: 28 },
});
