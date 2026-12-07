import { Redirect } from 'expo-router';

// The "Vender" tab is a way in, not a page of its own: the listing form opens
// over the tabs (see the tab's press handler in _layout.tsx). This file exists
// so the tab has a route, and covers a link that lands here directly.
export default function SellTab() {
  return <Redirect href="/publicar" />;
}
