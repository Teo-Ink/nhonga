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
      // The two React Compiler rules below flag 12 places in the screens
      // (loading flags set at the start of an effect, the "latest value" ref).
      // They are warnings until those screens are reworked and tested on a
      // device (APP-01); new code should not add to them.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
    },
  },
]);
