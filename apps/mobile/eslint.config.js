// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'node_modules/*'],
  },
  {
    rules: {
      // TypeScript already checks that a namespace member exists; this rule
      // cannot follow expo-notifications' re-exported enums.
      'import/namespace': 'off',
      // This React Compiler rule flags five effects in the screens that set a
      // loading flag or clear the previous result before they fetch. They work;
      // they stay warnings until those screens are reworked and tried on a
      // device (APP-01). New code should not add to them.
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
]);
