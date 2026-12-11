import React from "react";
// Importing push.js registers the notification handler at start-up, which Expo
// requires to be done as early as possible.
import "./src/utils/push";
import Root from "./src/navigation/RootNavigator";

export default function App() {
  return <Root />;
}
