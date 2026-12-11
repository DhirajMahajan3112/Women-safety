import React from "react";
import { StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import HomeScreen from "../screens/home/HomeScreen";
import NearbyScreen from "../screens/nearby/NearbyScreen";
import SafetyCheckScreen from "../screens/safety/SafetyCheckScreen";
import HistoryScreen from "../screens/history/HistoryScreen";
import ProfileScreen from "../screens/profile/ProfileScreen";
import { useAlert } from "../context/AlertContext";
import { colors, typography } from "../theme";

const Tab = createBottomTabNavigator();

const TAB_ICONS = {
  Home: ["shield-checkmark", "shield-checkmark-outline"],
  Nearby: ["location", "location-outline"],
  Safety: ["analytics", "analytics-outline"],
  History: ["time", "time-outline"],
  Profile: ["person-circle", "person-circle-outline"],
};

function TabIcon({ name, focused }) {
  const [active, inactive] = TAB_ICONS[name] || ["ellipse", "ellipse-outline"];
  return (
    <Ionicons
      name={focused ? active : inactive}
      size={23}
      color={focused ? colors.primary : colors.textSubtle}
    />
  );
}

export default function TabNavigator() {
  const insets = useSafeAreaInsets();
  const { activeAlert } = useAlert();

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSubtle,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          elevation: 8,
          shadowColor: "#0B1020",
          shadowOpacity: 0.04,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: -2 },
          height: 62 + insets.bottom,
          paddingBottom: insets.bottom + 6,
          paddingTop: 8,
        },
        tabBarLabelStyle: { fontSize: typography.size.xs, fontWeight: typography.weight.semiBold },
        tabBarIcon: ({ focused }) => <TabIcon name={route.name} focused={focused} />,
      })}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarLabel: "Home",
          tabBarBadge: activeAlert ? "LIVE" : undefined,
          tabBarBadgeStyle: {
            backgroundColor: colors.danger,
            color: colors.white,
            fontSize: 9,
            fontWeight: typography.weight.black,
            minWidth: 28,
          },
        }}
      />
      <Tab.Screen name="Nearby" component={NearbyScreen} options={{ tabBarLabel: "Nearby" }} />
      <Tab.Screen name="Safety" component={SafetyCheckScreen} options={{ tabBarLabel: "Safety" }} />
      <Tab.Screen name="History" component={HistoryScreen} options={{ tabBarLabel: "History" }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ tabBarLabel: "Profile" }} />
    </Tab.Navigator>
  );
}
