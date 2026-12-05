// Stylesheets imported for their side effects (global.css via NativeWind/web).
// expo-env.d.ts normally declares this, but it is generated and git-ignored, so
// a clean checkout (CI) would not type-check without it.
declare module '*.css';

// Images imported as assets (same reason: expo-env.d.ts is not in the repo).
declare module '*.png' {
  import type { ImageSourcePropType } from 'react-native';
  const source: ImageSourcePropType;
  export default source;
}
