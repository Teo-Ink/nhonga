// The bottom tab bar's size. React Navigation's default (49 px plus the
// system inset) is too short for 28 px icons with a label under them, so the
// labels were pushed under Android's back/home/recent buttons.

/** Room for the icons and labels themselves, above any system inset. */
export const TAB_CONTENT_HEIGHT = 60;
const TOP = 6;
const MIN_BOTTOM = 6;

export function tabBarFrame(insetBottom: number): {
  height: number;
  paddingTop: number;
  paddingBottom: number;
} {
  const bottom = Math.max(Math.round(insetBottom), 0);
  const paddingBottom = bottom + MIN_BOTTOM;
  return { height: TOP + TAB_CONTENT_HEIGHT + paddingBottom, paddingTop: TOP, paddingBottom };
}
