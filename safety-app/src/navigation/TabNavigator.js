import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import HomeScreen from "../screens/home/HomeScreen";
import NearbyScreen from "../screens/nearby/NearbyScreen";
import SafetyCheckScreen from "../screens/safety/SafetyCheckScreen";
import HistoryScreen from "../screens/history/HistoryScreen";
import ProfileScreen from "../screens/profile/ProfileScreen";
import { useAlert } from "../context/AlertContext";
import { colors, fonts, getThemeMode, gradients, radii, typography } from "../theme";

const Tab = createBottomTabNavigator();

const TAB_ICONS = {
  Home: ["shield-checkmark", "shield-checkmark-outline"],
  Nearby: ["location", "location-outline"],
  Safety: ["pulse", "pulse-outline"],
  History: ["time", "time-outline"],
  Profile: ["person", "person-outline"],
};

const TAB_LABELS = {
  Home: "Home",
  Nearby: "Nearby",
  Safety: "Check",
  History: "History",
  Profile: "Profile",
};

function TabIcon({ name, focused, color }) {
  const [active, inactive] = TAB_ICONS[name] || ["ellipse", "ellipse-outline"];
  return (
    <View style={[s.iconWrap, focused && s.iconWrapActive]}>
      {focused ? (
        <LinearGradient
          colors={gradients.primaryCompact}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <Ionicons name={focused ? active : inactive} size={20} color={focused ? "#FFFFFF" : color} />
    </View>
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
        tabBarInactiveTintColor: colors.textMuted,
        tabBarBackground: () => (
          <LinearGradient
            colors={["rgba(124,108,255,0.16)", "rgba(124,108,255,0)"]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        ),
        tabBarStyle: {
          position: "absolute",
          left: 14,
          right: 14,
          bottom: Math.max(insets.bottom, 10),
          height: 80,
          borderRadius: radii.xl,
          backgroundColor: colors.surface,
          borderTopWidth: 1,
          borderWidth: 1,
          borderColor: colors.glassBorder,
          paddingTop: 8,
          paddingBottom: 8,
          paddingHorizontal: 6,
          elevation: 0,
          shadowColor: "#030714",
          shadowOpacity: 0.5,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 12 },
          overflow: "hidden",
        },
        tabBarItemStyle: {
          borderRadius: radii.lg,
          paddingVertical: 2,
        },
        tabBarLabel: ({ focused }) => (
          <Text
            style={[
              s.label,
              {
                color: focused
                  ? getThemeMode() === "dark"
                    ? colors.primaryDark
                    : colors.primary
                  : colors.textMuted,
              },
            ]}
            numberOfLines={1}
          >
            {TAB_LABELS[route.name] || route.name}
          </Text>
        ),
        tabBarIcon: ({ focused, color }) => <TabIcon name={route.name} focused={focused} color={color} />,
      })}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarBadge: activeAlert ? "LIVE" : undefined,
          tabBarBadgeStyle: {
            backgroundColor: colors.danger,
            color: colors.white,
            fontSize: 8,
            fontWeight: typography.weight.black,
            minWidth: 28,
            height: 16,
            lineHeight: 15,
          },
        }}
      />
      <Tab.Screen name="Nearby" component={NearbyScreen} />
      <Tab.Screen name="Safety" component={SafetyCheckScreen} />
      <Tab.Screen name="History" component={HistoryScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

const s = StyleSheet.create({
  iconWrap: {
    width: 40,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  iconWrapActive: {
    shadowColor: "#7C6CFF",
    shadowOpacity: 0.55,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  label: {
    flexShrink: 0,
    fontSize: 10,
    lineHeight: 15,
    fontFamily: fonts.bodyBold,
    letterSpacing: 0.2,
    marginTop: 2,
    marginBottom: 0,
  },
});
