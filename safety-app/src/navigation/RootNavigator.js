import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { NavigationContainer, DefaultTheme, DarkTheme } from "@react-navigation/native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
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
import { colors, subscribeTheme } from "../theme";

const Stack = createNativeStackNavigator();

function RootNavigator() {
  const { isAuthenticated, booting } = useAuth();
  const { settings } = useSettings();
  const [, force] = useState(0);

  useEffect(() => subscribeTheme(() => force((n) => n + 1)), []);

  const navTheme = useMemo(() => {
    const base = settings.themeMode === "dark" ? DarkTheme : DefaultTheme;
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
  }, [settings.themeMode]);

  if (booting) {
    return (
      <View style={[s.splash, { backgroundColor: colors.bg }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style={settings.themeMode === "dark" ? "light" : "dark"} />
      <Stack.Navigator screenOptions={{ headerShown: false }}>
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
});
