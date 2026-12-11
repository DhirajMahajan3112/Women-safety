// ESLint flat config (ESLint 9) using the Expo preset.
//   npm run lint
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  { ignores: ["node_modules/**", ".expo/**", "dist/**", "dist-*/**", "dist-web-test/**", "android/**", "ios/**", "build/**", "web-build/**"] },
  expoConfig,
  {
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrors: "none",
        },
      ],
      // Guarded dynamic requires are used for optional native modules.
      "@typescript-eslint/no-require-imports": "off",
      // Metro/bundler resolves platform-specific and optional Expo modules; the
      // import plugin can report false positives in this environment.
      "import/no-unresolved": "off",
    },
  },
]);
