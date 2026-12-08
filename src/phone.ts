// Two phone habits that break a study timer: the screen sleeping (so the end
// chime never sounds) and the iPhone ringer switch silencing web audio.
type Lock = { release(): Promise<void> };
type LockNavigator = { wakeLock?: { request(type: "screen"): Promise<Lock> } };

/** Holds the screen on until the returned function is called. */
export function keepScreenAwake(nav: LockNavigator, page: Document): () => void {
  if (!nav.wakeLock) return () => {};
  let lock: Lock | null = null;
  let stopped = false;
  const hold = () => {
    if (stopped || page.visibilityState !== "visible") return;
    void nav.wakeLock!.request("screen").then(
      (next) => {
        if (stopped) void next.release().catch(() => {});
        else lock = next;
      },
      // Low battery or a browser policy can refuse; the timer works either way.
      () => {},
    );
  };
  // The browser drops the lock whenever the page is hidden.
  page.addEventListener("visibilitychange", hold);
  hold();
  return () => {
    stopped = true;
    page.removeEventListener("visibilitychange", hold);
    void lock?.release().catch(() => {});
  };
}

/** Safari only: treat room music like a music app, so the ringer switch does not mute it. */
export function setPlaybackSession(playing: boolean, nav: object = navigator) {
  const session = (nav as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = playing ? "playback" : "auto";
}
