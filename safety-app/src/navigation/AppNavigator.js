import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import TabNavigator from "./TabNavigator";
import ActiveAlertScreen from "../screens/home/ActiveAlertScreen";
import ContactsScreen from "../screens/contacts/ContactsScreen";
import SafeRouteScreen from "../screens/safety/SafeRouteScreen";
import AlertDetailScreen from "../screens/history/AlertDetailScreen";
import ReportScreen from "../screens/report/ReportScreen";
import EditProfileScreen from "../screens/profile/EditProfileScreen";
import HelpScreen from "../screens/help/HelpScreen";
import SettingsScreen from "../screens/settings/SettingsScreen";
import FakeCallScreen from "../screens/safety/FakeCallScreen";
import AdminScreen from "../screens/admin/AdminScreen";
import GlobalSafetyListener from "../components/GlobalSafetyListener";
import VoiceActivationListener from "../components/VoiceActivationListener";
import { colors } from "../theme";

const Stack = createNativeStackNavigator();

export default function AppNavigator() {
  return (
    <>
      <GlobalSafetyListener />
      <VoiceActivationListener />
      <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: "slide_from_right",
      }}
    >
      <Stack.Screen name="Tabs" component={TabNavigator} />
      <Stack.Screen
        name="ActiveAlert"
        component={ActiveAlertScreen}
        options={{ animation: "fade", presentation: "fullScreenModal" }}
      />
      <Stack.Screen name="Contacts" component={ContactsScreen} />
      <Stack.Screen name="SafeRoute" component={SafeRouteScreen} />
      <Stack.Screen name="AlertDetail" component={AlertDetailScreen} />
      <Stack.Screen name="Report" component={ReportScreen} />
      <Stack.Screen name="EditProfile" component={EditProfileScreen} />
      <Stack.Screen name="Help" component={HelpScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="FakeCall" component={FakeCallScreen} options={{ presentation: "fullScreenModal" }} />
      <Stack.Screen name="Admin" component={AdminScreen} />
      </Stack.Navigator>
    </>
  );
}
