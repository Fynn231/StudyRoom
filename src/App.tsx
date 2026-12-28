import { Walkthrough } from "./Walkthrough.js";
import { useTabCountdown } from "./tabCountdown.js";
import { ModesMenu } from "./ModesMenu.js";
import { SilenceReminder, shouldRemind } from "./SilenceReminder.js";
import { useEndNotice, useNoticeChoice } from "./endNotice.js";
import { isModeId, modeById, modeCopy, modeStyle, type ModeId } from "./modes.js";
import { studiedMinutes, unlockNews } from "./unlocks.js";
import { TrackToast } from "./TrackToast.js";
import { tracksOpenedBetween, type Track } from "./musicTracks.js";
import { FeaturePageIntro } from "./FeaturePageIntro.js";
import {
  WorkspaceNavigation,
  WorkspaceSection,
  useWorkspaceNavigation,
} from "./WorkspaceNavigation.js";
import { useFocusView } from "./useFocusView.js";
import { inviteCode, roomInvite, loopbackInvite } from "./invite.js";
import { STORED_EVENT, usePrivateStorage } from "./privateStorage.js";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { io, type Socket } from "socket.io-client";
import { accountMode, useOptionalAuth } from "./auth";
import { SignInPrompt } from "./SignInPrompt.js";
import type { Reply, RoomState } from "./protocol.js";
import { PrivateReview } from "./PrivateReview.js";
import { QuickGuide } from "./QuickGuide.js";
import { GoalNotes } from "./GoalNotesPanel.js";
import { HowStudyRoomWorks } from "./HowStudyRoomWorks.js";
import { SessionIntention } from "./SessionIntention.js";
import { keepScreenAwake } from "./phone.js";

import { StudyProfile, ProfileCard } from "./StudyProfile.js";
import { ProfileAccess } from "./ProfileAccess.js";
import { readCheckpoint, saveCheckpoint } from "./sessionCheckpoint.js";
import { PlanStart } from "./PlanStart.js";
import { useSyncOn } from "./ProgressSync.js";
import { parseSavedPlans, STUDY_PLANS_KEY } from "./savedStudyStore.js";
import { PlanSelectionProvider, usePlanSelection } from "./planSelection.js";
import { Ambience, WelcomeSound } from "./Ambience.js";
import { WelcomeScene, useWelcome } from "./WelcomeScene.js";
import { useRoomAmbience } from "./useRoomAmbience.js";
import { FocusSetup } from "./FocusSetup.js";
import { CopyContext, lockedCopy, normalCopy } from "./lockInCopy.js";
import { SessionComplete } from "./SessionComplete.js";
import {
  creatorNoteSeen,
  markCreatorNoteSeen,
  saveSession,
  type SessionRecord,
} from "./sessionRecords.js";

function countSelectedPlanSteps(plan: { steps: { done: boolean }[] } | null): {
  done: number;
  total: number;
} {
  if (!plan || plan.steps.length === 0) return { done: 0, total: 0 };
  const done = plan.steps.filter((s) => s.done).length;
  return { done, total: plan.steps.length };
}
import { createFocusChime } from "./sound.js";
import { Appearance, type FlowerEffect } from "./Appearance.js";
import { STAGE_SKIES, ThemeScene, type SceneName } from "./ThemeScene.js";
import { Flowers } from "./Flowers.js";
import { WaterRipples } from "./WaterRipples.js";
import { CompletedSessions } from "./CompletedSessions.js";
import { NormalGradient } from "./NormalGradient.js";
import { StageScene } from "./StageScene.js";
import { MethodPicker, MethodTool, useReviewDeck } from "./MethodTools.js";
import { dueCards } from "./reviewDeck.js";
import { METHOD_KEY, methodById, readMethod, restMinutes, type MethodId } from "./studyMethods.js";
import { ClassBuilder, ClassInvite } from "./ClassSession.js";
import { readClassHash, type ClassSession } from "./classLink.js";
import { ProgressOverview } from "./ProgressOverview.js";
import {
  LockedAtmosphere,
  AtmospherePicker,
  atmosphereStyle,
  readAtmosphere,
  saveAtmosphere,
  type AtmosphereId,
} from "./LockedAtmospheres.js";

type Snapshot = { room: RoomState; receivedAt: number };
export function App({ endpoint, welcome = false }: { endpoint?: string; welcome?: boolean }) {
  return (
    <PlanSelectionProvider>
      <SessionApp endpoint={endpoint} welcome={welcome} />
    </PlanSelectionProvider>
  );
}
function SessionApp({ endpoint, welcome = false }: { endpoint?: string; welcome?: boolean }) {
  const { view, navigate } = useWorkspaceNavigation();
  const planSelection = usePlanSelection();
  const storage = usePrivateStorage();
  const sessionStorage = usePrivateStorage("sessionStorage");
  const {
    open: welcomeOpen,
    returning: welcomeReturning,
    leaving: welcomeLeaving,
    show: showWelcome,
    close: closeWelcome,
  } = useWelcome(welcome);
  const resumeFromPriorVisit = useRef(true);
  function showHome() {
    resumeFromPriorVisit.current = false;
    showWelcome();
  }
  const { focusView, setFocusView, fullscreenMessage, toggleFullscreen } = useFocusView();
  const [focusOptionsOpen, setFocusOptionsOpen] = useState(false);
  useEffect(() => {
    const reveal = (event: Event) => {
      if ((event as CustomEvent<string>).detail === ".focus-setup")
        flushSync(() => setFocusOptionsOpen(true));
    };
    window.addEventListener("studyroom:reveal-tool", reveal);
    return () => window.removeEventListener("studyroom:reveal-tool", reveal);
  }, []);
  useEffect(() => {
    // Only reveal an already-resumed copy; never open/load an untouched library.
    if (focusView && view === "study") {
      const library = document.querySelector<HTMLDetailsElement>(".saved-study-plans");
      if (library?.querySelector(".resumed-study-plan")) library.open = true;
    }
  }, [focusView, view]);
  const [background, setBackground] = useState<string | undefined>();
  const [themeName, setThemeName] = useState("default");
  const [studied, setStudied] = useState(() => studiedMinutes(storage));
  const [news, setNews] = useState<ReturnType<typeof unlockNews> | null>(null);
  const [newTracks, setNewTracks] = useState<Track[]>([]);
  useEffect(() => {
    // Completed here, in another tab, or brought down by account sync.
    const read = () => setStudied(studiedMinutes(storage));
    window.addEventListener("storage", read);
    window.addEventListener(STORED_EVENT, read);
    return () => {
      window.removeEventListener("storage", read);
      window.removeEventListener(STORED_EVENT, read);
    };
  }, [storage]);
  const [motionPalette, setMotionPalette] = useState<readonly string[] | null>(null);
  const [flowerEffect, setFlowerEffect] = useState<FlowerEffect>("none");
  const [atmospherePreference, setAtmospherePreference] = useState(() => readAtmosphere(storage));
  const [atmosphereStorageError, setAtmosphereStorageError] = useState("");
  const { id: atmosphere, motion: atmosphereMotion } = atmospherePreference;
  function chooseAtmosphere(id: AtmosphereId, motion = atmosphereMotion) {
    const preference = { id, motion };
    setAtmospherePreference(preference);
    setAtmosphereStorageError(
      saveAtmosphere(storage, preference)
        ? ""
        : "Atmosphere changed for this visit, but could not be saved on this device.",
    );
  }
  const uid = useId();
  const socket = useRef<Socket | null>(null);
  const membership = useRef<{ code: string; name: string } | null>(null);
  const generation = useRef(0);
  const sending = useRef(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [selfId, setSelfId] = useState("");
  const [connected, setConnected] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [invited] = useState(() => inviteCode(new URL(window.location.href)));
  const [code, setCode] = useState(invited ?? "");
  const [inviteMessage, setInviteMessage] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (invited) nameInput.current?.focus();
  }, [invited]);
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [keepAwake, setKeepAwake] = useState(true);
  const chimeAllowed = useRef(true);
  const soundGeneration = useRef(0);
  const [soundMessage, setSoundMessage] = useState("");
  const chime = useRef<ReturnType<typeof createFocusChime> | null>(null);
  if (!chime.current) chime.current = createFocusChime(undefined, setSoundMessage);
  useEffect(() => () => chime.current?.dispose(), []);
  const [draft, setDraft] = useState("");
  const [lockIn, setLockIn] = useState(() => {
    try {
      return sessionStorage.getItem("studyroom.lockIn") === "1";
    } catch {
      return false;
    }
  });
  const [modeId, setModeId] = useState<ModeId>(() => {
    try {
      const saved = sessionStorage.getItem("studyroom.mode");
      return isModeId(saved) ? saved : "locked-in";
    } catch {
      return "locked-in";
    }
  });
  // The secret gesture opens every room for this tab, so the app can be shown off.
  const [showcase, setShowcase] = useState(() => {
    try {
      return sessionStorage.getItem("studyroom.showcase") === "1";
    } catch {
      return false;
    }
  });
  const [silencePrompt, setSilencePrompt] = useState(false);
  const startButton = useRef<HTMLButtonElement>(null);
  const [completion, setCompletion] = useState<SessionRecord | null>(null);
  const [completionFirst, setCompletionFirst] = useState(false);
  const [storageError, setStorageError] = useState("");
  type Cycle = { id: string; plannedMs: number; focusedMs: number };
  const sessionRef = useRef<{ personal: Cycle | null; room: Cycle | null }>({
    personal: null,
    room: null,
  });
  const recordedRef = useRef(new Set<string>());
  const personalCredit = useRef<{ remaining: number; participating: boolean } | null>(null);
  const roomCredit = useRef<{
    code: string;
    durationMs: number;
    remaining: number;
    participating: boolean;
    endsAt: number | null;
  } | null>(null);
  const roomAmbience = useRoomAmbience(lockIn);
  const lockInTouched = useRef(false);
  const brandPresses = useRef<number[]>([]);
  const [touchModes, setTouchModes] = useState(
    () => window.matchMedia?.("(any-pointer: coarse)").matches ?? false,
  );
  useEffect(() => {
    const query = window.matchMedia?.("(any-pointer: coarse)");
    if (!query) return;
    const sync = () => setTouchModes(query.matches);
    sync();
    query.addEventListener?.("change", sync);
    return () => query.removeEventListener?.("change", sync);
  }, []);
  const modeTransition = useRef<ViewTransition | null>(null),
    modeEpoch = useRef(0);
  useEffect(
    () => () => {
      modeEpoch.current++;
      modeTransition.current?.skipTransition();
    },
    [],
  );
  function changeMode(next: boolean, room?: ModeId) {
    const epoch = ++modeEpoch.current;
    modeTransition.current?.skipTransition();
    const apply = () => {
      if (room) setModeId(room);
      setLockIn(next);
    };
    if (
      !document.startViewTransition ||
      document.hidden ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      apply();
      return;
    }
    try {
      const transition = document.startViewTransition(() => {
        if (epoch === modeEpoch.current) flushSync(apply);
      });
      modeTransition.current = transition;
      void transition.ready.catch(() => {});
      void transition.finished
        .finally(() => {
          if (modeTransition.current === transition) modeTransition.current = null;
        })
        .catch(() => {});
    } catch {
      apply();
    }
  }
  function exitLockIn() {
    lockInTouched.current = true;
    changeMode(false);
  }
  function revealLockIn() {
    // The hidden gestures open Locked In, and every room with it, for this tab.
    lockInTouched.current = true;
    setShowcase(true);
    try {
      sessionStorage.setItem("studyroom.showcase", "1");
    } catch {
      /* this tab only */
    }
    changeMode(true, "locked-in");
  }
  function enterMode(id: ModeId) {
    lockInTouched.current = true;
    changeMode(true, id);
  }
  function tapBrand() {
    const now = performance.now();
    brandPresses.current = [...brandPresses.current.filter((at) => now - at < 2500), now];
    if (brandPresses.current.length >= 5) {
      brandPresses.current = [];
      revealLockIn();
    }
  }
  useEffect(() => {
    if (!lockInTouched.current) return;
    try {
      sessionStorage.setItem("studyroom.lockIn", lockIn ? "1" : "0");
      sessionStorage.setItem("studyroom.mode", modeId);
    } catch {
      /* storage unavailable: session-only */
    }
  }, [lockIn, modeId]);
  useEffect(() => {
    // Symmetric hidden gestures: five L enters, five N leaves; Escape is an emergency exit.
    let presses: number[] = [];
    function onKey(e: KeyboardEvent) {
      // Escape inside an open dialog closes that dialog, not Locked In.
      if (
        e.key === "Escape" &&
        lockIn &&
        !(e.target as Element | null)?.closest?.("dialog[open]")
      ) {
        exitLockIn();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target?.closest?.(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
        )
      ) {
        presses = [];
        return;
      }
      if (
        e.repeat ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        e.key.toLowerCase() !== (lockIn ? "n" : "l")
      ) {
        presses = [];
        return;
      }
      const now = performance.now();
      presses = [...presses.filter((at) => now - at < 2000), now];
      if (presses.length >= 5) {
        presses = [];
        if (lockIn) exitLockIn();
        else revealLockIn();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lockIn]);
  const activeMode = modeById(modeId);
  const c = lockIn ? (modeId === "locked-in" ? lockedCopy : modeCopy(modeId)) : normalCopy;
  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", lockIn ? "#0a0a0a" : "#f5f2e9");
  }, [lockIn]);

  const [planningRequest, setPlanningRequest] = useState(0);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [intentionError, setIntentionError] = useState("");
  const composing = useRef(false);
  function planSession() {
    if (
      !draft.trim() ||
      draft.length > 240 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(draft)
    ) {
      setIntentionError("Write an intention of 1–240 characters, without control characters.");
      return;
    }
    setIntentionError("");
    setSubmitted(draft.trim());
    navigate("plan");
    // Accounts ask AI; guests get the built-in plan. Local mode waits for a choice.
    if (accountMode(auth) !== "local") setPlanningRequest((n) => n + 1);
  }

  const [clockChoice, setClockChoice] = useState<"personal" | "room" | null>("personal");
  const [party, setParty] = useState(!!invited);
  const [method, setMethod] = useState(() => readMethod(storage));
  const [untouchedMs] = useState(() => methodById(method).minutes * 60000);
  const [classSession, setClassSession] = useState(() => readClassHash(window.location.hash));
  const [classTopics, setClassTopics] = useState<string[]>([]);
  // A break is its own countdown: it never counts as focus time or touches the room clock.
  const [rest, setRest] = useState<{ endsAt: number; over: boolean } | null>(null);
  const [breakOffer, setBreakOffer] = useState<number | null>(null);
  const rounds = useRef(0);
  const [personal, setPersonal] = useState({
    durationMs: untouchedMs,
    remainingMs: untouchedMs,
    endsAt: null as number | null,
  });
  const [checkpoint, setCheckpoint] = useState(() => readCheckpoint(storage));
  const checkpointActive = useRef(false);
  const syncOn = useSyncOn();
  const [resumeMessage, setResumeMessage] = useState("");
  const [checkpointError, setCheckpointError] = useState("");
  const [hasSavedPlan] = useState(() => {
    try {
      return parseSavedPlans(storage.getItem(STUDY_PLANS_KEY)).plans.length > 0;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!welcome) return;
    let interval: ReturnType<typeof setInterval> | undefined;
    // A fresh, untouched tab must never replace another tab's saved timer.
    if (
      personal.endsAt !== null ||
      personal.remainingMs !== untouchedMs ||
      personal.durationMs !== untouchedMs
    )
      checkpointActive.current = true;
    const capture = () => {
      if (!checkpointActive.current) return;
      const value = {
        durationMs: personal.durationMs,
        remainingMs: Math.max(
          0,
          personal.endsAt === null ? personal.remainingMs : personal.endsAt - performance.now(),
        ),
        savedAt: Date.now(),
      };
      if (saveCheckpoint(storage, value)) {
        setCheckpoint(value);
        setCheckpointError("");
      } else
        setCheckpointError(
          "Timer checkpoint could not be saved. This timer still works in this tab; any previous saved checkpoint is unchanged when storage rejects the write. Reopening may restore an older timer.",
        );
      if (value.remainingMs === 0) clearInterval(interval);
    };
    // Only timer state is remembered, never raw intentions, imported notes or AI excerpts.
    if (checkpointActive.current) {
      capture();
      if (personal.endsAt !== null) interval = setInterval(capture, 15000);
    }
    window.addEventListener("pagehide", capture);
    return () => {
      clearInterval(interval);
      window.removeEventListener("pagehide", capture);
    };
  }, [welcome, personal, storage]);
  function continueLastSession() {
    const previous = resumeFromPriorVisit.current ? readCheckpoint(storage) : null;
    if (previous) {
      setPersonal({
        durationMs: previous.durationMs,
        remainingMs: previous.remainingMs,
        endsAt: null,
      });
      setPersonalMinutes(String(previous.durationMs / 60000));
      setResumeMessage(
        "Last timer restored paused. No study time was credited while you were away.",
      );
    }
    closeWelcome(true);
    if (resumeFromPriorVisit.current) window.dispatchEvent(new Event("studyroom:resume-last-plan"));
    resumeFromPriorVisit.current = false;
  }
  const [personalMinutes, setPersonalMinutes] = useState(String(untouchedMs / 60000));
  const [roomMinutes, setRoomMinutes] = useState("25");
  const [roomPreview, setRoomPreview] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const room = snapshot?.room;
  const accept = (state: RoomState) => setSnapshot({ room: state, receivedAt: performance.now() });

  // Redraw four times a second only while something is counting down.
  const counting =
    personal.endsAt !== null || (room?.timer.endsAt ?? null) !== null || (!!rest && !rest.over);
  useEffect(() => {
    if (!counting) return;
    const clock = setInterval(() => setTick((t) => t + 1), 250);
    return () => clearInterval(clock);
  }, [counting]);
  const auth = useOptionalAuth();
  const session = auth?.session;
  const isAuthorized = auth?.isAuthorized ?? false;
  useEffect(() => {
    if (!party) return;
    const s = io(endpoint, {
      autoConnect: false,
      auth: isAuthorized && session?.access_token ? { token: session.access_token } : undefined,
    });
    socket.current = s;
    let active = true;
    s.on("room:state", (state) => {
      if (active && s.connected) accept(state);
    });
    s.on("room:removed", (notice: { code: string; error: string }) => {
      if (notice.code !== membership.current?.code) return;
      generation.current++;
      sending.current = false;
      membership.current = null;
      setSnapshot(null);
      setPending(false);
      setClockChoice("personal");
      setError(notice.error);
      nameInput.current?.focus();
    });
    s.on("connect", async () => {
      if (!membership.current) {
        setConnected(true);
        setError("");
        return;
      }
      setPending(true);
      try {
        const reply: Reply = await s.timeout(4000).emitWithAck("room:join", membership.current);
        if (!active) return;
        if (!reply.ok) {
          setSnapshot(null);
          setError(reply.error);
        } else {
          accept(reply.state);
          setSelfId(reply.selfId);
          setError("");
        }
        setConnected(true);
      } catch {
        if (active) {
          setConnected(true);
          setSnapshot(null);
          setError("Could not confirm rejoining. Your draft is unchanged. Use Join room to retry.");
        }
      } finally {
        if (active) setPending(false);
      }
    });
    s.on("disconnect", () => {
      generation.current++;
      sending.current = false;
      setConnected(false);
      setPending(false);
    });
    s.on("connect_error", () => {
      setConnected(false);
      setError(
        "Party connection unavailable or sign-in expired. Retry connection; if your session expired, sign in again. Your draft stays here.",
      );
    });
    s.connect();
    return () => {
      active = false;
      s.removeAllListeners();
      s.disconnect();
    };
  }, [endpoint, party, session?.access_token]);
  const sharedClock = !!room && clockChoice === "room";
  useEffect(() => {
    if (room) {
      setRoomMinutes(String(room.timer.durationMs / 60000));
      setRoomPreview(null);
    }
  }, [room?.timer.durationMs, room?.timer.endsAt]);
  const minutes = sharedClock ? roomMinutes : personalMinutes;
  const setMinutes = sharedClock ? setRoomMinutes : setPersonalMinutes;
  const durationMinutes =
    /^\d{1,3}$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 180
      ? Number(minutes)
      : null;

  async function send(event: string, data: object) {
    if (!socket.current?.connected || pending || sending.current || !connected) return;
    const currentSocket = socket.current;
    const attempt = generation.current;
    const stillCurrent = () => attempt === generation.current && socket.current === currentSocket;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      const reply: Reply = await currentSocket.timeout(4000).emitWithAck(event, data);
      if (!stillCurrent()) return;
      if (!reply.ok) {
        setError(reply.error);
        return;
      }
      if (event === "room:create" || event === "room:join") {
        membership.current = { code: reply.state.code, name: name.trim() };
        setClockChoice(null);
      }
      accept(reply.state);
      setSelfId(reply.selfId);
      return true;
    } catch {
      if (stillCurrent())
        setError("The server did not confirm that action. Check the connection before retrying.");
    } finally {
      if (stillCurrent()) {
        sending.current = false;
        setPending(false);
      }
    }
  }
  function goSolo() {
    soundGeneration.current++;
    chime.current?.cancel();
    generation.current++;
    sending.current = false;
    membership.current = null;
    socket.current?.disconnect();
    setSnapshot(null);
    setConnected(false);
    setPending(false);
    setError("");
    setParty(false);
    setClockChoice("personal");
  }
  const disabled = !connected || pending;
  const timerDisabled = (sharedClock && disabled) || (!!room && clockChoice === null);
  const timer = sharedClock ? room!.timer : personal;
  const remaining = Math.max(
    0,
    timer.endsAt === null
      ? timer.remainingMs
      : timer.endsAt -
          (sharedClock
            ? room!.serverNow + performance.now() - snapshot!.receivedAt
            : performance.now()),
  );
  const previewRemaining =
    sharedClock &&
    timer.endsAt === null &&
    timer.remainingMs === timer.durationMs &&
    roomPreview !== null
      ? roomPreview
      : remaining;
  const seconds = Math.ceil(previewRemaining / 1000);
  const clockText = `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
  const running = timer?.endsAt !== null && remaining > 0 && !!timer;
  const fresh = !!timer && timer.endsAt === null && timer.remainingMs === timer.durationMs;
  const promptStale = silencePrompt && (!fresh || timerDisabled);
  useEffect(() => {
    // Someone else started the shared clock while the card was open.
    if (promptStale) setSilencePrompt(false);
  }, [promptStale]);
  // A sleeping phone or laptop would miss the chime at the end of focus or a break.
  const screenNeeded = running || (!!rest && !rest.over);
  useEffect(() => {
    if (keepAwake && screenNeeded) return keepScreenAwake(navigator, document);
  }, [keepAwake, screenNeeded]);
  function editMinutes(value: string) {
    if (!fresh || timerDisabled) return;
    setMinutes(value);
    if (!/^\d{1,3}$/.test(value) || Number(value) < 1 || Number(value) > 180) return;
    const ms = Number(value) * 60000;
    if (sharedClock) setRoomPreview(ms);
    else setPersonal({ durationMs: ms, remainingMs: ms, endsAt: null });
  }
  function chooseMethod(id: MethodId, length = methodById(id).minutes) {
    setMethod(id);
    try {
      storage.setItem(METHOD_KEY, id);
    } catch {
      /* Remembered for this visit only. */
    }
    // Only an unstarted personal clock takes the method's length.
    if (!sharedClock) editMinutes(String(length));
  }
  function closeClassSession() {
    setClassSession(null);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  function takeClassSession(session: ClassSession) {
    chooseMethod(session.method, session.minutes);
    setClassTopics(session.topics);
    if (!draft.trim()) setDraft(session.title);
    closeClassSession();
    navigate("study");
  }
  const reviewDeck = useReviewDeck();
  const reviewDue = reviewDeck.deck ? dueCards(reviewDeck.deck, Date.now()).length : 0;
  function reviewDueCards() {
    setCompletion(null);
    // Only shows the review tool: it leaves the remembered method and the clock alone.
    setMethod("spaced");
    navigate("study");
  }
  function startBreak(length: number) {
    sessionRef.current.personal = null;
    setCompletion(null);
    setStorageError("");
    setPersonal((previous) => ({ ...previous, remainingMs: previous.durationMs, endsAt: null }));
    setRest({ endsAt: performance.now() + length * 60000, over: false });
  }
  const restSeconds =
    rest && !rest.over ? Math.max(0, Math.ceil((rest.endsAt - performance.now()) / 1000)) : 0;
  useEffect(() => {
    if (!rest || rest.over || restSeconds > 0) return;
    setRest({ ...rest, over: true });
    if (chimeAllowed.current)
      void chime.current?.play(lockIn && modeId === "locked-in" ? "locked" : "normal");
  }, [rest, restSeconds]);
  // The tab shows the time left, so another tab or window can keep an eye on it.
  useTabCountdown(
    lockIn
      ? modeId === "locked-in"
        ? "LOCKED IN — focus protocol"
        : `Study Room — ${activeMode.name}`
      : "Study Room — focus together",
    running ? previewRemaining : rest && !rest.over ? restSeconds * 1000 : null,
    running ? "" : "Break",
  );
  const notice = useNoticeChoice();
  useEndNotice(
    running ? previewRemaining : rest && !rest.over ? restSeconds * 1000 : null,
    running ? "focus" : "break",
    timer ? Math.round(timer.durationMs / 60000) : null,
    (!!timer && timer.endsAt !== null && remaining <= 0) || !!rest?.over,
  );
  const shared = room?.participants.find((p) => p.id === selfId)?.intention;
  function control(action: "start" | "pause" | "reset") {
    if (
      timerDisabled ||
      (action === "start" && (running || remaining <= 0 || (fresh && durationMinutes === null)))
    )
      return;
    if (action === "start") setRest(null);
    if (action === "reset") {
      if (!sharedClock) sessionRef.current.personal = null;
      setCompletion(null);
      setStorageError("");
    }
    if (action === "start" && !sharedClock && !sessionRef.current.personal) {
      sessionRef.current.personal = {
        id: crypto.randomUUID(),
        plannedMs: fresh ? durationMinutes! * 60000 : timer.durationMs,
        focusedMs: 0,
      };

      setCompletion(null);
      setStorageError("");
    }
    const soundAttempt = ++soundGeneration.current;
    const sound = action === "start" && fresh && chimeAllowed.current;
    if (sound) {
      setSoundMessage("");
      void chime.current?.prepare();
    } else chime.current?.cancel();
    if (sharedClock) {
      void send(
        "timer:control",
        action === "start" && fresh ? { action, durationMinutes } : { action },
      ).then((ok) => {
        if (soundAttempt !== soundGeneration.current) return;
        if (ok && sound && chimeAllowed.current)
          void chime.current?.play(lockIn && modeId === "locked-in" ? "locked" : "normal");
        else chime.current?.cancel();
      });
      return;
    }
    setPersonal((previous) =>
      action === "reset"
        ? { ...previous, remainingMs: previous.durationMs, endsAt: null }
        : action === "pause"
          ? {
              ...previous,
              remainingMs:
                previous.endsAt === null
                  ? previous.remainingMs
                  : Math.max(0, previous.endsAt - performance.now()),
              endsAt: null,
            }
          : {
              durationMs: fresh ? durationMinutes! * 60000 : previous.durationMs,
              remainingMs: fresh ? durationMinutes! * 60000 : remaining,
              endsAt: performance.now() + (fresh ? durationMinutes! * 60000 : remaining),
            },
    );
    if (sound) void chime.current?.play(lockIn && modeId === "locked-in" ? "locked" : "normal");
  }
  // tick projects independent private deadlines and authoritative room snapshots.
  void tick;
  function completeCycle(session: Cycle) {
    if (recordedRef.current.has(session.id)) return;
    recordedRef.current.add(session.id);
    const counted = countSelectedPlanSteps(planSelection.current);
    const record: SessionRecord = {
      id: session.id,
      completedAt: new Date().toISOString(),
      focusedMs: Math.round(session.focusedMs),
      plannedMs: session.plannedMs,
      stepsDone: counted.done,
      stepsTotal: counted.total,
      rating: null,
      focusRating: null,
    };
    const first = !creatorNoteSeen(storage);
    const before = studiedMinutes(storage);
    const saved = saveSession(record, storage);
    const after = studiedMinutes(storage);
    setStudied(after);
    setNews(unlockNews(before, after));
    setNewTracks(tracksOpenedBetween(before, after));
    setCompletionFirst(first);
    setStorageError(saved.ok ? "" : (saved.error ?? "The session could not be saved."));
    setCompletion(record);
    if (saved.ok) markCreatorNoteSeen(storage);
  }
  // The private clock continues even when a different clock is displayed.
  useEffect(() => {
    const left = Math.max(
      0,
      personal.endsAt === null ? personal.remainingMs : personal.endsAt - performance.now(),
    );
    const previous = personalCredit.current,
      cycle = sessionRef.current.personal;
    if (cycle && previous?.participating) cycle.focusedMs += Math.max(0, previous.remaining - left);
    // Clock selection owns participation; concurrent deadlines never double-credit time.
    personalCredit.current = {
      remaining: left,
      participating: !sharedClock && personal.endsAt !== null,
    };
    if (left === 0 && cycle && !recordedRef.current.has(cycle.id)) {
      rounds.current++;
      setBreakOffer(restMinutes(method, rounds.current));
      completeCycle(cycle);
    }
  }, [tick, personal, sharedClock]);
  useEffect(() => {
    if (!room || !snapshot) {
      roomCredit.current = null;
      sessionRef.current.room = null;
      return;
    }
    const timer = room.timer;
    const left = Math.max(
      0,
      timer.endsAt === null
        ? timer.remainingMs
        : timer.endsAt - (room.serverNow + performance.now() - snapshot.receivedAt),
    );
    const previous = roomCredit.current;
    const reset =
      !previous ||
      previous.code !== room.code ||
      previous.durationMs !== timer.durationMs ||
      (timer.endsAt === null && timer.remainingMs === timer.durationMs) ||
      (previous.remaining === 0 && left > 0) ||
      (timer.endsAt !== null &&
        previous.endsAt !== null &&
        timer.endsAt !== previous.endsAt &&
        timer.remainingMs === timer.durationMs);
    if (reset) sessionRef.current.room = null;
    const participating = sharedClock && connected;
    if (
      !sessionRef.current.room &&
      participating &&
      left > 0 &&
      !(timer.endsAt === null && left === timer.durationMs)
    )
      sessionRef.current.room = {
        id: crypto.randomUUID(),
        plannedMs: timer.durationMs,
        focusedMs: 0,
      };
    const cycle = sessionRef.current.room;
    if (cycle && previous && !reset && previous.participating)
      cycle.focusedMs += Math.max(0, previous.remaining - left);
    roomCredit.current = {
      code: room.code,
      durationMs: timer.durationMs,
      remaining: left,
      participating,
      endsAt: timer.endsAt,
    };
    if (left === 0 && cycle && cycle.focusedMs > 0 && !recordedRef.current.has(cycle.id)) {
      setBreakOffer(null);
      completeCycle(cycle);
    }
  }, [tick, snapshot, sharedClock, connected]);

  const sceneEffect = /^scene-(\w+)-(static|moving)$/.exec(flowerEffect);
  // Painted scenery that sits with the falling dahlias, stars and leaves.
  const companion: SceneName | null =
    flowerEffect === "static" || flowerEffect === "falling"
      ? "dahlias"
      : flowerEffect.startsWith("moon-")
        ? "moonrise"
        : flowerEffect.startsWith("leaves-")
          ? "maples"
          : null;
  // A chosen theme tints the room behind the timer; the study method's own painting stays.
  const stageTheme = (sceneEffect?.[1] as SceneName | undefined) ?? companion;
  const progress = timer.durationMs > 0 ? 1 - remaining / timer.durationMs : 0;
  return (
    <CopyContext.Provider value={c}>
      <div
        data-active-view={view}
        data-theme={
          lockIn || themeName === "default" || themeName === "custom" ? undefined : themeName
        }
        data-focus-options={focusOptionsOpen || undefined}
        data-mode={lockIn ? modeId : undefined}
        className={`room-backdrop${lockIn ? " lock-in-mode" : ""}${focusView ? " focus-view" : ""}`}
        style={
          {
            ...(modeId === "locked-in" ? atmosphereStyle(atmosphere) : modeStyle(modeId)),
            background,
            "--normal-background":
              background ?? "linear-gradient(to bottom right,#ffffff 0%,#80a879 100%)",
          } as CSSProperties
        }
      >
        <div className="environment-wash" aria-hidden="true" data-locked={lockIn} />
        <a
          className="skip-link"
          href="#main"
          onClick={(event) => {
            event.preventDefault();
            document.getElementById("main")?.focus();
          }}
        >
          Skip to content
        </a>
        {lockIn && (
          <LockedAtmosphere
            selected={modeId === "locked-in" ? atmosphere : modeId}
            scene={activeMode.scene ?? undefined}
            motion={atmosphereMotion}
            progress={progress}
          />
        )}
        {motionPalette && (
          <NormalGradient colors={motionPalette} suspended={lockIn || welcomeOpen} />
        )}
        {companion && (
          <ThemeScene
            key={companion}
            scene={companion}
            moving={!flowerEffect.endsWith("static")}
            suspended={lockIn || welcomeOpen}
            progress={progress}
          />
        )}
        {sceneEffect ? (
          <ThemeScene
            scene={sceneEffect[1] as SceneName}
            moving={sceneEffect[2] === "moving"}
            suspended={lockIn || welcomeOpen}
            progress={progress}
          />
        ) : flowerEffect === "water-ripples" || flowerEffect === "water-static" ? (
          <WaterRipples
            moving={flowerEffect === "water-ripples"}
            suspended={lockIn || welcomeOpen}
          />
        ) : flowerEffect !== "none" ? (
          <Flowers effect={flowerEffect} suspended={lockIn || welcomeOpen} />
        ) : null}
        <div className="app-shell" inert={completion || welcomeOpen ? true : undefined}>
          <header className="masthead">
            <div className="brand-nav">
              <button className="wordmark" onClick={tapBrand}>
                {c("brand", "study room")}
                <span className="wordmark-dot" aria-hidden="true">
                  .
                </span>
              </button>
              <button className="home-link" onClick={showHome}>
                Home
              </button>
              {lockIn
                ? touchModes && (
                    <button
                      className="home-link touch-mode-switch"
                      aria-label="Switch to normal mode"
                      onClick={exitLockIn}
                    >
                      Mode
                    </button>
                  )
                : null}
              <ModesMenu
                studied={studied}
                showcase={showcase}
                current={lockIn ? modeId : null}
                onEnter={enterMode}
                onLeave={exitLockIn}
              />
            </div>
            <span className="connection" role="status">
              <i aria-hidden="true" className={connected ? "live" : ""} />
              {!party
                ? "Solo"
                : connected
                  ? accountMode(auth) === "account"
                    ? "Party connected · signed in"
                    : accountMode(auth) === "guest"
                      ? "Party connected · guest"
                      : "Party connected · local demo"
                  : "Disconnected"}
            </span>
            <Appearance
              onChange={setBackground}
              onEffectChange={setFlowerEffect}
              onMotionChange={setMotionPalette}
              onThemeChange={setThemeName}
              lockedPicker={
                lockIn && modeId !== "locked-in" ? (
                  <p className="quiet-note">
                    {activeMode.name} has its own look. Locked In lets you choose from fifteen
                    atmospheres.
                  </p>
                ) : lockIn ? (
                  <>
                    <AtmospherePicker
                      selected={atmosphere}
                      onSelect={(id) => chooseAtmosphere(id)}
                      motion={atmosphereMotion}
                      onMotion={(motion) => chooseAtmosphere(atmosphere, motion)}
                    />
                    {atmosphereStorageError && (
                      <p className="quiet-note" role="status">
                        {atmosphereStorageError}
                      </p>
                    )}
                  </>
                ) : undefined
              }
            />
            <ProfileAccess>
              <StudyProfile
                inRoom={!!room && connected}
                shared={!!room?.participants.find((p) => p.id === selfId)?.profile}
                disabled={disabled}
                onShare={(profile) => send("profile:share", { profile })}
                onWithdraw={() => send("profile:withdraw", {})}
              />
            </ProfileAccess>
          </header>
          {focusView && (
            <aside className="focus-view-toolbar" aria-label="Focus view controls">
              <strong>Focus view</strong>
              <button onClick={() => setFocusView(false)}>Exit focus view</button>
              <button onClick={() => void toggleFullscreen()}>Toggle fullscreen</button>
              <p role="status">{fullscreenMessage}</p>
            </aside>
          )}
          <main id="main" tabIndex={-1}>
            <WorkspaceNavigation
              view={view}
              onNavigate={(next) => {
                setFocusOptionsOpen(false);
                navigate(next);
              }}
            />
            <FeaturePageIntro view={view} />
            <Walkthrough navigate={navigate} />
            {classSession && (
              <ClassInvite
                session={classSession}
                onUse={takeClassSession}
                onDismiss={closeClassSession}
              />
            )}
            <WorkspaceSection active={view} view="guide">
              <QuickGuide room={roomAmbience} />
              <HowStudyRoomWorks />
            </WorkspaceSection>
            <WorkspaceSection active={view} view="together">
              <div className="page-heading">
                {room && (
                  <div className="invite">
                    <span>Invite a study partner</span>
                    <strong aria-label="Room code">{room.code}</strong>
                    <button
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(roomInvite(room.code));
                          setInviteMessage("Invite link copied.");
                        } catch {
                          setInviteMessage("Copy unavailable. Select the link below.");
                        }
                      }}
                    >
                      Copy link
                    </button>
                    <input aria-label="Room invite link" readOnly value={roomInvite(room.code)} />
                    <small>
                      {loopbackInvite()
                        ? `Loopback origin ${window.location.origin}: this link only works on the same device, not on a friend’s device. A public HTTPS website with sign-in configured is required for remote friends.`
                        : `Website origin ${window.location.origin}: friends need this exact website to be reachable. Sign in if required, enter your name, then explicitly join. Reachability is not checked here.`}
                    </small>
                    <span role="status">{inviteMessage}</span>
                  </div>
                )}
              </div>
            </WorkspaceSection>
            <WorkspaceSection active={view} view="together">
              <div className="session-tools">
                <nav className="mode-switch" aria-label="Session mode">
                  <button aria-pressed={!party} onClick={goSolo}>
                    {c("modeSolo", "Solo")}
                  </button>
                  <button aria-pressed={party} onClick={() => setParty(true)}>
                    {c("modeParty", "Party")}
                  </button>
                </nav>
              </div>
            </WorkspaceSection>
            {lockIn && (
              <aside className="lock-in-panel" aria-label="Lock In Mode">
                <div>
                  <p className="eyebrow">{activeMode.name.toUpperCase()}</p>
                  <strong>
                    {modeId === "locked-in" ? "Nothing else, for now." : activeMode.line}
                  </strong>
                </div>
                <span className="quiet-note">Five N presses or Escape returns to normal.</span>
              </aside>
            )}
            {new URL(window.location.href).searchParams.has("room") && !invited && (
              <p role="alert" className="error">
                Invalid invite: use exactly six uppercase letters or digits. Nothing was joined.
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <WorkspaceSection active={view} view="together">
              {party && !room && (
                <details open className="optional-panel party-lobby">
                  <summary>Create or join a party</summary>
                  <p className="quiet-note">
                    A shared table, not a shared private notebook. Everyone in the room can operate
                    its clock; you choose whether to join that cycle.
                  </p>
                  {invited && (
                    <p className="quiet-note">
                      Invite {invited}: enter your name and click Join room.{" "}
                      {loopbackInvite()
                        ? "This loopback link only works on the same device."
                        : "Sign-in does not join automatically."}
                    </p>
                  )}
                  <form
                    className="party-entry-form"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.nativeEvent.isComposing || e.keyCode === 229))
                        e.preventDefault();
                    }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (/^[A-Z0-9]{6}$/.test(code)) void send("room:join", { name, code });
                      else
                        setError(
                          "Enter exactly six uppercase letters or digits. The code is never changed automatically.",
                        );
                    }}
                  >
                    <label htmlFor={`${uid}-name`}>
                      Your name
                      <input
                        ref={nameInput}
                        id={`${uid}-name`}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        maxLength={32}
                        required
                        autoComplete="off"
                        placeholder="A name for this session"
                      />
                    </label>
                    {!invited && (
                      <button
                        className="primary"
                        disabled={disabled}
                        type="button"
                        onClick={() => void send("room:create", { name })}
                      >
                        Create room
                      </button>
                    )}
                    <label htmlFor={`${uid}-code`}>
                      Invite code
                      <input
                        id={`${uid}-code`}
                        value={code}
                        readOnly={!!invited}
                        onChange={(e) => setCode(e.target.value)}
                        maxLength={6}
                        autoComplete="off"
                        placeholder="6-character code"
                      />
                    </label>
                    <button type="submit" disabled={disabled}>
                      Join room
                    </button>
                  </form>
                  <p className="quiet-note">
                    Enter explicitly joins the entered code. To create instead, choose Create room.
                    Neither starts a timer. Codes are case-sensitive. Private work stays in this
                    tab.
                  </p>
                  {invited && error && (
                    <button disabled={disabled} onClick={() => void send("room:create", { name })}>
                      Create a different room
                    </button>
                  )}
                </details>
              )}
            </WorkspaceSection>
            {checkpointError && (
              <p role="status" className="quiet-note">
                {checkpointError}
              </p>
            )}
            {resumeMessage && (
              <p role="status" className="quiet-note">
                {resumeMessage}
              </p>
            )}
            <div className={`session-grid ${!room ? "solo-grid" : ""}`}>
              <WorkspaceSection active={view} view="study" className="study-clock">
                {room && (
                  <section className="clock-choice" aria-label="Choose your clock">
                    <p>
                      {clockChoice === null
                        ? "Choose a clock before using timer controls."
                        : "Your personal clock and the room cycle stay separate."}{" "}
                      Switching never resets either clock. A running personal clock continues
                      independently.
                    </p>
                    <div>
                      <button
                        aria-pressed={clockChoice === "personal"}
                        onClick={() => setClockChoice("personal")}
                      >
                        Keep personal clock
                      </button>
                      <button
                        aria-pressed={clockChoice === "room"}
                        onClick={() => setClockChoice("room")}
                      >
                        Join room cycle
                      </button>
                    </div>
                  </section>
                )}
                <section className="focus-surface" aria-labelledby={`${uid}-focus-title`}>
                  <StageScene
                    method={method}
                    suspended={lockIn || welcomeOpen || view !== "study"}
                    progress={Math.round(progress * 1000) / 1000}
                  />
                  {stageTheme && (
                    <div
                      className="stage-tint"
                      data-scene={stageTheme}
                      style={{ background: STAGE_SKIES[stageTheme] }}
                      aria-hidden="true"
                    />
                  )}
                  <div className="stage-shade" aria-hidden="true" />
                  <div className="focus-top">
                    <h2 id={`${uid}-focus-title`}>
                      {sharedClock
                        ? c("focusTitleShared", "Shared focus")
                        : c("focusTitlePersonal", "Personal focus")}
                    </h2>
                    <span role="status" aria-live="polite">
                      {running
                        ? c("statusRunning", "In the flow")
                        : remaining === 0
                          ? c("statusComplete", "Session complete")
                          : fresh
                            ? c("statusReady", "Ready when you are")
                            : c("statusPaused", "A moment to pause")}
                    </span>
                  </div>
                  <div className="timer-area">
                    <p className="eyebrow">
                      {running
                        ? c("focusEyebrowRunning", "JUST THIS, FOR NOW")
                        : c("focusEyebrowIdle", "A LITTLE TIME, WELL SPENT")}
                    </p>
                    <div
                      role="timer"
                      aria-label="Focus time remaining"
                      aria-live="off"
                      className="timer"
                    >
                      {clockText}
                    </div>
                    <p className="timer-caption">
                      {remaining === 0
                        ? c("captionComplete", "Take a breath. You made space for your work.")
                        : sharedClock
                          ? "A shared rhythm. Your own work."
                          : c("captionIdle", "A little space for your own next step.")}
                    </p>
                  </div>
                  {rest && (
                    <div className="break-bar">
                      {rest.over ? (
                        <p role="status">Break’s over. Start when you’re ready.</p>
                      ) : (
                        <p>
                          On a break:{" "}
                          <strong className="break-clock">
                            {Math.floor(restSeconds / 60)}:
                            {String(restSeconds % 60).padStart(2, "0")}
                          </strong>
                        </p>
                      )}
                      <button type="button" onClick={() => setRest(null)}>
                        {rest.over ? "Dismiss" : "End break"}
                      </button>
                    </div>
                  )}
                  <div className="timer-controls">
                    <div className="duration-field">
                      <label htmlFor={`${uid}-duration`}>
                        {c("durationLabel", "Focus length")}
                      </label>
                      <input
                        id={`${uid}-duration`}
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="180"
                        step="1"
                        value={minutes}
                        disabled={timerDisabled || !fresh}
                        aria-invalid={durationMinutes === null}
                        aria-describedby={`${uid}-duration-help${durationMinutes === null ? ` ${uid}-duration-error` : ""}`}
                        onChange={(e) => editMinutes(e.target.value)}
                      />
                      <small id={`${uid}-duration-help`}>
                        1–180 minutes.{!fresh && " Reset the timer to change it."}{" "}
                        {sharedClock && "Only Start focus sends the length to the room."}
                      </small>
                      {durationMinutes === null && (
                        <p id={`${uid}-duration-error`} role="alert" className="duration-error">
                          Enter a whole number from 1 to 180 minutes.
                        </p>
                      )}
                    </div>
                    <div className="timer-buttons">
                      <button
                        ref={startButton}
                        className="primary"
                        data-action={running ? "pause" : fresh ? "start" : "resume"}
                        disabled={
                          timerDisabled ||
                          (!running && remaining === 0) ||
                          (fresh && durationMinutes === null)
                        }
                        onClick={() => {
                          if (!running && fresh && shouldRemind()) setSilencePrompt(true);
                          else control(running ? "pause" : "start");
                        }}
                      >
                        {running
                          ? c("pauseFocus", "Pause focus")
                          : fresh
                            ? c("startFocus", "Start focus")
                            : c("resumeFocus", "Resume focus")}
                      </button>
                      <button
                        data-action="reset"
                        disabled={timerDisabled}
                        onClick={() => control("reset")}
                      >
                        {c("resetTimer", "Reset timer")}
                      </button>
                    </div>
                  </div>
                  {sharedClock && (
                    <p className="quiet-note">
                      Timer controls affect everyone in this room.
                      {!connected && " Display is a last-known estimate until reconnected."}
                    </p>
                  )}
                </section>
                <MethodPicker method={method} onChoose={(id) => chooseMethod(id)} />
              </WorkspaceSection>
              <WorkspaceSection active={view} view="together">
                {room && (
                  <aside className="people-surface" aria-labelledby={`${uid}-people-title`}>
                    <p className="eyebrow">GOOD COMPANY, QUIETLY</p>
                    <h2 id={`${uid}-people-title`}>
                      At the table <span>({room.participants.length})</span>
                    </h2>
                    <p className="quiet-note" role="status">
                      {room.locked
                        ? "Admission locked · existing participants stay."
                        : "Admission open."}{" "}
                      {room.participants.length}/{room.maxParticipants ?? 16} seats.{" "}
                      {room.hostId
                        ? room.hostId === selfId
                          ? "You are the host."
                          : "Only the host can lock admission or remove people."
                        : "Host offline · no automatic promotion. Everyone still at the table can operate the shared timer."}
                    </p>
                    {room.hostId === selfId && (
                      <button
                        disabled={disabled}
                        onClick={() => void send("room:lock", { locked: !room.locked })}
                      >
                        {room.locked ? "Unlock admission" : "Lock admission"}
                      </button>
                    )}
                    <ul className="people">
                      {room.participants.map((p) => (
                        <li key={p.id}>
                          <span className="avatar" aria-hidden="true">
                            {p.name.charAt(0).toUpperCase()}
                          </span>
                          <div>
                            <strong>{p.name}</strong>
                            {p.id === selfId && <small> · you</small>}
                            <p>{p.intention ?? "Here to focus"}</p>
                            {p.profile && (
                              <details>
                                <summary>View {p.profile.displayName}’s profile</summary>
                                <ProfileCard profile={p.profile} />
                              </details>
                            )}
                            {p.id === room.hostId && <small>Host</small>}
                            {room.hostId === selfId && p.id !== selfId && (
                              <button
                                disabled={disabled}
                                aria-label={`Remove ${p.name}`}
                                onClick={() => void send("room:remove", { participantId: p.id })}
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                    <p className="quiet-note">
                      Lock the room to stop new people joining. Removing someone doesn’t stop them
                      rejoining unless the room is locked.{" "}
                      {accountMode(auth) === "account"
                        ? "A signed-in host keeps host controls after reconnecting."
                        : "A guest host loses host controls if they disconnect."}
                    </p>
                  </aside>
                )}
              </WorkspaceSection>
              <WorkspaceSection active={view} view="study" className="study-desk">
                <MethodTool
                  method={method}
                  elapsedMs={Math.floor((timer.durationMs - remaining) / 1000) * 1000}
                  durationMs={timer.durationMs}
                  topics={classTopics}
                />
                <section className="intention-surface" aria-labelledby={`${uid}-intention-title`}>
                  <div>
                    <p className="eyebrow">{c("intentionEyebrow", "ONE SMALL COMMITMENT")}</p>
                    <h2 id={`${uid}-intention-title`}>
                      {c("intentionTitle", "What are you making space for?")}
                    </h2>
                    <p id={`${uid}-privacy-help`}>
                      {room
                        ? "Private until you share it with the room."
                        : "Only you can see this."}
                    </p>
                  </div>
                  <div>
                    <label htmlFor={`${uid}-intention`}>
                      {c("intentionLabel", "Your session intention")}
                    </label>
                    <textarea
                      id={`${uid}-intention`}
                      aria-describedby={`${uid}-privacy-help ${uid}-intention-help${intentionError ? ` ${uid}-intention-error` : ""}`}
                      aria-invalid={!!intentionError}
                      maxLength={240}
                      rows={3}
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        setIntentionError("");
                      }}
                      onCompositionStart={() => {
                        composing.current = true;
                      }}
                      onCompositionEnd={() => {
                        composing.current = false;
                      }}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing &&
                          !composing.current &&
                          e.keyCode !== 229
                        ) {
                          e.preventDefault();
                          planSession();
                        }
                      }}
                      placeholder={c("intentionPlaceholder", "For this session, I’ll…")}
                    />
                    <p className="quiet-note" id={`${uid}-intention-help`}>
                      {accountMode(auth) === "account"
                        ? "Press Enter or Plan session for an AI step-by-step plan. Only this sentence and your focus length are sent."
                        : accountMode(auth) === "guest"
                          ? "Press Enter to break it into steps. Sign in for AI plans."
                          : "Press Enter to break it into steps. Shift+Enter adds a line."}
                    </p>
                    {intentionError && (
                      <p className="error" role="alert" id={`${uid}-intention-error`}>
                        {intentionError}
                      </p>
                    )}
                    <button onClick={planSession}>{c("planSession", "Plan session")}</button>
                    <div className="intention-actions">
                      {room && (
                        <span className="sharing-state">
                          {shared
                            ? c("sharedState", "A version is shared with the room")
                            : c("privateState", "Private · only in this tab")}
                        </span>
                      )}
                      {room && (
                        <button
                          disabled={disabled || !draft.trim()}
                          onClick={() => void send("intention:share", { text: draft })}
                        >
                          {shared
                            ? c("updateIntention", "Update shared intention")
                            : c("shareIntention", "Share with room")}
                        </button>
                      )}
                      {shared && (
                        <button
                          disabled={disabled}
                          onClick={() => void send("intention:withdraw", {})}
                        >
                          {c("withdrawIntention", "Withdraw sharing")}
                        </button>
                      )}
                    </div>
                    {shared && (
                      <p className="quiet-note">
                        Withdrawing removes your shared version. People may already have seen it.
                      </p>
                    )}
                  </div>
                </section>
              </WorkspaceSection>
            </div>
            <WorkspaceSection active={view} view="music">
              <div className="workspace-tools music-page">
                <Ambience room={roomAmbience} studied={studied} showcase={showcase} />
              </div>
            </WorkspaceSection>
            <WorkspaceSection active={view} view="study">
              <FocusSetup
                onEnter={() => {
                  setFocusOptionsOpen(false);
                  setFocusView(true);
                  document
                    .querySelector<HTMLElement>(".focus-surface")
                    ?.scrollIntoView?.({ block: "start" });
                }}
                active={focusView}
              />
            </WorkspaceSection>

            <WorkspaceSection
              active={focusView && view === "study" ? "plan" : view}
              view="plan"
              className={focusView && view === "study" ? "focus-planning" : ""}
            >
              <PlanStart
                draft={draft}
                onDraft={(text) => {
                  setDraft(text);
                  setIntentionError("");
                }}
                onPlan={planSession}
                error={view === "plan" ? intentionError : ""}
              />
              <GoalNotes
                commitment={draft}
                onChoose={setDraft}
                availableMinutes={(fresh ? durationMinutes : timer.durationMs / 60000) ?? 25}
              >
                <SessionIntention
                  requestSequence={planningRequest}
                  submitted={submitted}
                  availableMinutes={(fresh ? durationMinutes : timer.durationMs / 60000) ?? 25}
                  onDismiss={() => setSubmitted(null)}
                />
              </GoalNotes>
            </WorkspaceSection>
            <WorkspaceSection active={view} view="music">
              <section className="chime-controls" aria-label="Focus chime controls">
                <label className="storage-option">
                  <input
                    type="checkbox"
                    checked={chimeEnabled}
                    onChange={(e) => {
                      soundGeneration.current++;
                      chimeAllowed.current = e.target.checked;
                      setChimeEnabled(e.target.checked);
                      if (!e.target.checked) chime.current?.cancel();
                    }}
                  />
                  {c("chimeEnable", "Enable focus chime")}
                </label>
                {"wakeLock" in navigator && (
                  <label className="storage-option">
                    <input
                      type="checkbox"
                      checked={keepAwake}
                      onChange={(e) => setKeepAwake(e.target.checked)}
                    />
                    Keep the screen awake while a timer runs
                  </label>
                )}
                {notice.state !== "unsupported" && (
                  <label className="storage-option">
                    <input
                      type="checkbox"
                      checked={notice.state === "on"}
                      disabled={notice.state === "blocked"}
                      onChange={(e) => void notice.choose(e.target.checked)}
                    />
                    Notify me when focus or a break ends while I'm in another tab
                  </label>
                )}
                {notice.state === "blocked" && (
                  <p className="quiet-note">
                    Notifications are blocked for this site. You can allow them in your browser's
                    site settings.
                  </p>
                )}
                <button
                  disabled={!chimeEnabled}
                  onClick={() => {
                    soundGeneration.current++;
                    setSoundMessage("");
                    void chime.current?.prepare();
                    void chime.current?.play(
                      lockIn && modeId === "locked-in" ? "locked" : "normal",
                    );
                  }}
                >
                  Preview chime
                </button>
                <button
                  onClick={() => {
                    soundGeneration.current++;
                    chime.current?.cancel();
                  }}
                >
                  Stop chime
                </button>
                <p className="quiet-note">
                  A bell when you start a fresh session and when it ends. Resuming is silent.
                </p>
                {soundMessage && (
                  <p role="status" className="quiet-note">
                    {soundMessage}
                  </p>
                )}
              </section>
            </WorkspaceSection>
            <WorkspaceSection active={view} view="progress">
              <ProgressOverview />
              <CompletedSessions changeToken={completion?.id ?? ""} />
              <PrivateReview
                commitment={draft}
                onFinish={() =>
                  setPersonal((previous) => ({
                    ...previous,
                    remainingMs:
                      previous.endsAt === null
                        ? previous.remainingMs
                        : Math.max(0, previous.endsAt - performance.now()),
                    endsAt: null,
                  }))
                }
                onNew={() => {
                  sessionRef.current.personal = null;
                  personalCredit.current = null;
                  setCompletion(null);
                  setStorageError("");
                  setPersonal((previous) => ({
                    ...previous,
                    remainingMs: previous.durationMs,
                    endsAt: null,
                  }));
                }}
              />
            </WorkspaceSection>
            <WorkspaceSection active={view} view="together">
              {party && !connected && (
                <button className="reconnect" onClick={() => socket.current?.connect()}>
                  Retry party connection
                </button>
              )}
              <ClassBuilder />
            </WorkspaceSection>
          </main>
          <footer>
            {accountMode(auth) === "account"
              ? `Signed in · ${syncOn ? "Progress sync is on." : "Session history stays in this browser."} Rooms reset when the server restarts.`
              : accountMode(auth) === "guest"
                ? "Guest mode · Your progress stays in this browser. Rooms reset when the server restarts."
                : "Local demo · Room codes aren’t passwords, so don’t share anything sensitive. Rooms reset when the server restarts."}
          </footer>
        </div>
        {welcomeOpen && (
          <WelcomeScene
            themed={background !== undefined}
            returning={welcomeReturning}
            canContinue={!!checkpoint || hasSavedPlan || !!draft}
            onContinue={() => {
              roomAmbience.prepare();
              continueLastSession();
            }}
            onExplore={() => {
              resumeFromPriorVisit.current = false;
              closeWelcome(true);
              navigate("guide");
            }}
            leaving={welcomeLeaving}
            onEnter={() => {
              roomAmbience.prepare();
              closeWelcome(true);
            }}
            onEscape={() => {
              roomAmbience.prepare();
              closeWelcome(false);
            }}
            sound={<WelcomeSound room={roomAmbience} />}
          />
        )}
        {silencePrompt && (
          <SilenceReminder
            minutes={durationMinutes}
            notice={notice}
            onStart={() => {
              setSilencePrompt(false);
              control("start");
              startButton.current?.focus();
            }}
            onCancel={() => {
              setSilencePrompt(false);
              startButton.current?.focus();
            }}
          />
        )}
        {!completion && !lockIn && view === "study" && newTracks.length > 0 && (
          <TrackToast
            tracks={newTracks}
            onClose={() => setNewTracks([])}
            onPlay={(track) => {
              roomAmbience.change({ track: track.id, stopped: false, muted: false });
              roomAmbience.play();
              setNewTracks((list) => list.filter((t) => t.id !== track.id));
            }}
          />
        )}
        <SessionComplete
          open={!!completion}
          record={completion}
          locked={lockIn && modeId === "locked-in"}
          unlocks={news}
          firstVisit={completionFirst}
          storageError={storageError}
          breakMinutes={breakOffer}
          dueCards={reviewDue}
          onReview={reviewDueCards}
          onBreak={startBreak}
          onClose={() => setCompletion(null)}
        />
      </div>
    </CopyContext.Provider>
  );
}
