/** Opened during the click, so popup rules allow it. A small window on desktop, a tab on phones. */
export function openConsentWindow(): Window | null {
  try {
    const consent = window.open("about:blank", "_blank", "popup,width=480,height=760");
    if (consent) consent.opener = null;
    return consent;
  } catch {
    return null;
  }
}
/** Runs when the consent window reports success (see public/spotify-connected.html). */
export function onSpotifyConnected(run: () => void): () => void {
  // Same-origin only. Absent in older browsers, where returning to the tab still refreshes.
  if (!window.BroadcastChannel) return () => {};
  const channel = new window.BroadcastChannel("studyroom-spotify");
  channel.onmessage = (event) => {
    if (event.data === "connected") run();
  };
  return () => channel.close();
}
