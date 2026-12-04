import type { ListeningTrack } from "../src/protocol.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { authenticate, type AuthConfig, type VerifiedUser } from "./auth.js";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { createMusicGrantStore, MusicGrantState } from "./musicGrantStore";
import type { createRememberedSpotify } from "./rememberedSpotify";

type Config = { clientId?: string; origin?: string };
type Identity = { user: VerifiedUser; token: string };
type Owner = { subject: string; sessionId: string; accessToken: string };
type PendingConsent = {
  owner?: Owner;
  until: number;
  state: string;
  verifier: string;
  used?: boolean;
  scope: string;
  remembered?: { appUntil: number; intentId?: string };
};
type Session = {
  owner?: Owner;
  until: number;
  token?: string;
  scope?: string;
  // One pending consent per cookie, never a chain of replaced sessions.
  pending?: PendingConsent;
  listening?: {
    epoch: number;
    legacyAllowed: boolean;
    used: Set<string>;
    active?: { consentId: string; target: string };
  };
};
const scopes = "streaming user-read-email user-read-private user-modify-playback-state";
const cookieName = "studyroom_music";
export function musicConfig(): Config {
  return {
    clientId: process.env.SPOTIFY_CLIENT_ID,
    origin:
      process.env.STUDY_DEPLOYMENT_MODE === "hosted"
        ? process.env.STUDY_PUBLIC_ORIGIN
        : process.env.MUSIC_ORIGIN,
  };
}
function configured(c: Config, auth?: AuthConfig): boolean {
  try {
    const u = new URL(c.origin!);
    return (
      /^[a-fA-F0-9]{32}$/.test(c.clientId ?? "") &&
      u.origin === c.origin &&
      (auth
        ? u.protocol === "https:" && c.origin === auth.publicOrigin
        : u.protocol === "http:" && u.hostname === "127.0.0.1" && !!u.port) &&
      !u.username &&
      !u.password
    );
  } catch {
    return false;
  }
}
function same(a: string, b: string) {
  const aa = Buffer.from(a);
  const bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}
async function readBody(req: IncomingMessage) {
  const timer = setTimeout(() => req.destroy(), 5000);
  timer.unref();
  try {
    let text = "",
      bytes = 0;
    for await (const part of req) {
      bytes += Buffer.byteLength(part);
      if (bytes > 4096) throw Error("body");
      text += part;
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}
export function createMusicHandler(
  config = musicConfig(),
  deps: {
    fetch?: typeof fetch;
    now?: () => number;
    auth?: AuthConfig;
    remembered?: {
      store: ReturnType<typeof createMusicGrantStore>;
      broker: ReturnType<typeof createRememberedSpotify>;
    };
    onListening?: (
      owner: Owner,
      track: ListeningTrack | null,
      target?: { roomCode: string; participantId: string },
    ) => void;
  } = {},
) {
  const upstream = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const sessions = new Map<string, Session>();
  let closed = false;
  const ready = configured(config, deps.auth);
  const redirect = `${config.origin}/api/music/spotify/callback`;
  function put(session: Session) {
    const id = randomBytes(32).toString("base64url");
    sessions.set(id, session);
    return id;
  }
  const setCookie = (res: ServerResponse, id: string, seconds: number) =>
    res.setHeader(
      "Set-Cookie",
      `${cookieName}=${id}; Path=/api/music; HttpOnly; SameSite=Lax; Max-Age=${seconds}${deps.auth ? "; Secure" : ""}`,
    );
  const handle = async (req: IncomingMessage, res: ServerResponse, identity?: Identity) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const send = (status: number, body: unknown) => {
      res.writeHead(status);
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const path = url.pathname;
      for (const [key, current] of sessions) {
        if (current.pending && current.pending.until <= now()) current.pending = undefined;
        if (current.until <= now()) {
          if (current.pending)
            sessions.set(key, {
              owner: current.owner,
              until: current.pending.until,
              pending: current.pending,
            });
          else sessions.delete(key);
        }
      }
      const matches = (req.headers.cookie ?? "")
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s.startsWith(`${cookieName}=`));
      const id = matches.length === 1 ? matches[0].slice(cookieName.length + 1) : "";
      let session = sessions.get(id);
      const canonical = ready && req.headers.host === new URL(config.origin!).host;
      if (ready && !canonical) {
        send(403, {
          error:
            "Open the configured MUSIC_ORIGIN for account connection. Embeds still work on localhost.",
        });
        return;
      }
      if (
        req.method === "POST" &&
        (!canonical ||
          req.headers.origin !== config.origin ||
          req.headers["sec-fetch-site"] === "cross-site")
      ) {
        send(ready ? 403 : 503, {
          error: ready
            ? "Same-origin POST required."
            : "Configure SPOTIFY_CLIENT_ID and MUSIC_ORIGIN first.",
        });
        return;
      }
      if (deps.auth && path !== "/api/music/spotify/callback") {
        if (!identity) {
          send(401, { error: "Sign in required." });
          return;
        }
        if (
          session &&
          (session.owner?.subject !== identity.user.id ||
            session.owner?.sessionId !== identity.user.sessionId)
        ) {
          if (
            path === "/api/music/status" ||
            (path === "/api/music/spotify/begin" && req.method === "POST")
          )
            session = undefined;
          else {
            send(403, {
              error:
                "Music belongs to a different account or sign-in session. Connect your own account.",
            });
            return;
          }
        }
      }
      if (path === "/api/music/status" && req.method === "GET") {
        // Read-only candidate status, not provider acceptance or sharing consent.
        // No request parameter can select the credential owner.
        if (deps.auth && identity!.user.expiresAt <= now()) {
          send(401, { error: "Original sign-in session expired. Sign in again." });
          return;
        }
        const rememberAvailable = !!(ready && deps.auth && identity && deps.remembered);
        let rememberedState: MusicGrantState | undefined;
        if (rememberAvailable) {
          try {
            rememberedState = await deps.remembered!.store.readState(identity!.user.id);
            if (
              !rememberedState ||
              typeof rememberedState.remembered !== "boolean" ||
              typeof rememberedState.connected !== "boolean" ||
              typeof rememberedState.refreshBlocked !== "boolean" ||
              (!rememberedState.remembered && rememberedState.connected) ||
              (rememberedState.remembered &&
                (typeof rememberedState.authorizationExpiresAt !== "string" ||
                  !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(
                    rememberedState.authorizationExpiresAt,
                  ) ||
                  !Number.isFinite(Date.parse(rememberedState.authorizationExpiresAt))))
            )
              rememberedState = undefined;
          } catch {
            // Optional metadata failure is unknown presence, not deletion or token failure.
            rememberedState = undefined;
          }
          if (identity!.user.expiresAt <= now()) {
            send(401, { error: "Original sign-in session expired. Sign in again." });
            return;
          }
        }
        // Optional metadata I/O cannot extend or resurrect the captured transient session.
        if (session && (sessions.get(id) !== session || session.until <= now()))
          session = undefined;
        send(200, {
          spotify: {
            ready,
            ...(rememberAvailable
              ? {
                  rememberAvailable: true,
                  remembered: rememberedState?.remembered ?? null,
                  rememberState: !rememberedState
                    ? "unavailable"
                    : !rememberedState.remembered
                      ? "none"
                      : !rememberedState.connected ||
                          Date.parse(rememberedState.authorizationExpiresAt!) <= now()
                        ? "expired"
                        : rememberedState.refreshBlocked
                          ? "blocked"
                          : "stored",
                  authorizationExpiresAt: rememberedState?.remembered
                    ? rememberedState.authorizationExpiresAt
                    : null,
                }
              : {}),
            authorized: !!session?.token,
            blocker: ready
              ? null
              : deps.auth
                ? `Configure SPOTIFY_CLIENT_ID (32 hex characters) on the server and register ${deps.auth.publicOrigin}/api/music/spotify/callback in the Spotify app. Premium and approved app access are required.`
                : "Configure SPOTIFY_CLIENT_ID (32 hex characters) and MUSIC_ORIGIN (http://127.0.0.1:PORT); register /api/music/spotify/callback at that origin.",
            canPlay: !!session?.token && (session.scope ?? scopes).includes("streaming"),
            canListen:
              !!session?.token &&
              (session.scope ?? scopes).split(" ").includes("user-read-currently-playing"),
            expiresAt: session?.token ? session.until : null,
          },
          apple: {
            ready: false,
            blocker:
              "Apple connected playback is disabled: no verified MusicKit media identifier, Media Services signing key or developer-token issuer is configured. Official Apple embeds remain available.",
          },
        });
        return;
      }
      if (!ready) {
        send(503, {
          error: "Connected music is not configured. Official embeds remain available.",
        });
        return;
      }
      if (path === "/api/music/spotify/begin" && req.method === "POST") {
        const signals = url.searchParams.getAll("remember");
        const purposes = url.searchParams.getAll("purpose");
        const remember = signals.length === 1 && signals[0] === "1";
        if (signals.length && (!remember || purposes.length !== 1 || purposes[0] !== "listening")) {
          send(400, { error: "Use exact listening purpose and remember=1." });
          return;
        }
        if (remember && (!deps.auth || !identity || !deps.remembered || closed)) {
          send(503, { error: "Remembered connection intents are unavailable." });
          return;
        }
        if (remember && identity!.user.expiresAt <= now()) {
          send(401, { error: "Original sign-in session expired." });
          return;
        }
        const occupied = [...sessions.values()].reduce(
          (count, current) => count + (current.token && current.pending ? 2 : 1),
          0,
        );
        // A retained active credential and its pending replacement both count.
        const additional = !session || (session.token && !session.pending) ? 1 : 0;
        if (occupied + additional > 128) {
          send(429, { error: "Too many music sessions; retry after expiry." });
          return;
        }
        // Reconnect revokes room disclosure, not private listening/playback access.
        if (session?.listening) {
          session.listening.epoch++;
          session.listening.legacyAllowed = false;
          session.listening.active = undefined;
          if (session.owner) deps.onListening?.(session.owner, null);
        }
        // Keep the active credential and its original deadline while consent is reviewed.
        const state = randomBytes(32).toString("base64url");
        const verifier = randomBytes(64).toString("base64url");
        // Adding listening/playback keeps permissions the user already connected;
        // the new OAuth page still asks them to review any additional access.
        const existingScopes = session?.token ? (session.scope ?? scopes) : "";
        const listening = url.searchParams.get("purpose") === "listening";
        const requestedScopes = remember
          ? "user-read-currently-playing"
          : listening
            ? existingScopes.split(" ").includes("streaming")
              ? scopes + " user-read-currently-playing"
              : "user-read-currently-playing"
            : existingScopes.split(" ").includes("user-read-currently-playing")
              ? scopes + " user-read-currently-playing"
              : scopes;
        const pending: PendingConsent = {
          scope: requestedScopes,
          ...(remember ? { remembered: { appUntil: identity!.user.expiresAt } } : {}),
          owner: identity
            ? {
                subject: identity.user.id,
                sessionId: identity.user.sessionId,
                accessToken: identity.token,
              }
            : undefined,
          state,
          verifier,
          until: now() + 300_000,
        };
        const next = session ? id : put({ owner: pending.owner, until: pending.until });
        const current = sessions.get(next)!;
        current.pending = pending;
        if (!current.token) current.until = pending.until;
        if (pending.remembered) {
          const valid = () =>
            !closed &&
            sessions.get(next)?.pending === pending &&
            pending.until > now() &&
            pending.remembered!.appUntil > now() &&
            identity!.user.id === pending.owner!.subject &&
            identity!.user.sessionId === pending.owner!.sessionId;
          const retire = () => {
            const active = sessions.get(next);
            if (active?.pending !== pending) return;
            active.pending = undefined;
            if (!active.token || active.until <= now()) sessions.delete(next);
          };
          try {
            const owner = await authenticate(pending.owner!.accessToken, deps.auth!);
            if (
              !valid() ||
              owner.id !== pending.owner!.subject ||
              owner.sessionId !== pending.owner!.sessionId ||
              owner.expiresAt <= now()
            )
              throw Error("Owner changed");
            const intent = await deps.remembered!.store.beginConnection(pending.owner!.subject);
            if (!valid() || owner.expiresAt <= now()) throw Error("Intent changed");
            if (
              !intent ||
              typeof intent.intentId !== "string" ||
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
                intent.intentId,
              ) ||
              typeof intent.expiresAt !== "string" ||
              !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(
                intent.expiresAt,
              ) ||
              !Number.isFinite(Date.parse(intent.expiresAt)) ||
              Date.parse(intent.expiresAt) <= now()
            )
              throw Error("Invalid native intent");
            pending.until = Math.min(pending.until, Date.parse(intent.expiresAt));
            pending.remembered.intentId = intent.intentId;
            if (!valid()) throw Error("Intent expired");
          } catch {
            // A lost begin reply has no exact cancellation capability. Native TTL bounds it.
            retire();
            send(503, {
              error: "Remembered intent unavailable; pending metadata may expire later.",
            });
            return;
          }
        }
        setCookie(res, next, Math.ceil((Math.max(current.until, pending.until) - now()) / 1000));
        const authorization = new URL("https://accounts.spotify.com/authorize");
        authorization.search = new URLSearchParams({
          response_type: "code",
          client_id: config.clientId!,
          redirect_uri: redirect,
          scope: requestedScopes,
          state,
          code_challenge_method: "S256",
          code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        }).toString();
        send(200, { url: authorization.href });
        return;
      }
      if (path === "/api/music/spotify/callback" && req.method === "GET") {
        const container = session;
        const pending = container?.pending;
        const current = () =>
          !!pending && sessions.get(id)?.pending === pending && pending.until > now();
        const abandon = () => {
          // Never let an old/foreign callback alter a newer cookie or consent.
          if (!current()) return;
          const active = sessions.get(id)!;
          active.pending = undefined;
          if (!active.token || active.until <= now()) {
            sessions.delete(id);
            setCookie(res, "", 0);
          }
        };
        const states = url.searchParams.getAll("state");
        const codes = url.searchParams.getAll("code");
        if (pending?.remembered) {
          const errors = url.searchParams.getAll("error");
          const valid = () => !closed && current() && pending.remembered!.appUntil > now();
          const denial =
            codes.length === 0 &&
            (errors.length === 0 || (errors.length === 1 && errors[0] === "access_denied"));
          const successCode =
            errors.length === 0 && codes.length === 1 && !!codes[0] && codes[0].length <= 2048;
          if (
            !valid() ||
            pending.used ||
            states.length !== 1 ||
            !same(pending.state, states[0]) ||
            !pending.remembered.intentId ||
            (!denial && !successCode)
          ) {
            send(400, {
              error: "Remembered intent invalid or expired; pending metadata may expire later.",
            });
            return;
          }
          pending.used = true;
          let owner: VerifiedUser;
          try {
            owner = await authenticate(pending.owner!.accessToken, deps.auth!);
            if (
              !valid() ||
              owner.id !== pending.owner!.subject ||
              owner.sessionId !== pending.owner!.sessionId ||
              owner.expiresAt <= now()
            )
              throw Error("Owner changed");
          } catch {
            // Expired/revoked app identity grants no native cleanup authority.
            abandon();
            send(401, {
              error: "Original sign-in unavailable; pending metadata may expire later.",
              rememberIntent: "unavailable",
            });
            return;
          }
          let acknowledged: unknown;
          try {
            acknowledged = await deps.remembered!.store.cancelConnection(
              pending.owner!.subject,
              pending.remembered.intentId,
            );
          } catch {
            acknowledged = undefined;
          }
          if (!valid() || owner.expiresAt <= now()) {
            send(409, {
              error: "Intent changed or expired; cancellation acknowledgement unavailable.",
              rememberIntent: "unavailable",
            });
            return;
          }
          abandon();
          // This tracer never exchanges a success code or installs/restores credentials.
          const cancellationMessage =
            acknowledged === true
              ? "Remembered intent cancelled. Existing active connection unchanged."
              : acknowledged === false
                ? "Remembered intent is no longer current. Existing active connection unchanged."
                : "Remembered intent cancellation could not be confirmed; pending metadata may remain until expiry.";
          send(successCode ? 501 : acknowledged === true || acknowledged === false ? 400 : 503, {
            error:
              (successCode ? "Remembered credential exchange is not enabled. " : "") +
              cancellationMessage,
            rememberIntent:
              acknowledged === true
                ? "cancelled"
                : acknowledged === false
                  ? "not-current"
                  : "unavailable",
          });
          return;
        }
        if (
          !pending?.state ||
          pending.used ||
          states.length !== 1 ||
          !same(pending.state, states[0]) ||
          codes.length !== 1 ||
          !codes[0] ||
          codes[0].length > 2048 ||
          url.searchParams.has("error")
        ) {
          if (pending && !pending.used && states.length === 1 && same(pending.state!, states[0]))
            abandon();
          send(400, {
            error: "Authorization denied, expired or invalid. Return to StudyRoom and reconnect.",
          });
          return;
        }
        pending.used = true;
        if (deps.auth) {
          try {
            if (!pending.owner) throw Error("Missing owner");
            const owner = await authenticate(pending.owner.accessToken, deps.auth);
            if (
              owner.id !== pending.owner.subject ||
              owner.sessionId !== pending.owner.sessionId ||
              owner.expiresAt <= now() ||
              !current()
            )
              throw Error("Owner changed");
          } catch {
            abandon();
            send(401, {
              error: "Original sign-in session expired or revoked. Sign in and reconnect music.",
            });
            return;
          }
        }
        const response = await upstream("https://accounts.spotify.com/api/token", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            client_id: config.clientId!,
            code: codes[0],
            redirect_uri: redirect,
            code_verifier: pending.verifier!,
          }).toString(),
        });
        const token = await response.json();
        if (
          !response.ok ||
          token.token_type !== "Bearer" ||
          typeof token.access_token !== "string" ||
          !token.access_token ||
          token.access_token.length > 8192 ||
          !Number.isInteger(token.expires_in) ||
          token.expires_in <= 0 ||
          typeof token.scope !== "string" ||
          !(pending.scope ?? scopes).split(" ").every((s) => token.scope.split(" ").includes(s)) ||
          !current()
        ) {
          abandon();
          send(401, {
            error:
              "Spotify authorization failed or required playback permission was not granted. Reconnect.",
          });
          return;
        }
        if (deps.auth) {
          try {
            const owner = await authenticate(pending.owner!.accessToken, deps.auth);
            if (
              owner.id !== pending.owner!.subject ||
              owner.sessionId !== pending.owner!.sessionId ||
              owner.expiresAt <= now()
            )
              throw Error("Owner changed or expired");
          } catch {
            abandon();
            send(401, { error: "Original sign-in session is no longer active." });
            return;
          }
        }
        // The final live-auth await can cross disconnect, expiry or newer consent.
        if (!current()) {
          send(401, { error: "Music consent changed or expired. Reconnect." });
          return;
        }
        sessions.delete(id);
        const lifetime = Math.min(token.expires_in, 3600);
        setCookie(
          res,
          put({
            owner: pending.owner ? { ...pending.owner, accessToken: "" } : undefined,
            scope: pending.scope ?? scopes,
            token: token.access_token,
            until: now() + lifetime * 1000,
          }),
          lifetime,
        );
        // Refresh tokens are deliberately discarded: reconnect after at most one hour.
        res.writeHead(303, { Location: "/" });
        res.end();
        return;
      }
      if (path === "/api/music/disconnect" && req.method === "POST") {
        if (session?.owner) deps.onListening?.(session.owner, null);
        sessions.delete(id);
        setCookie(res, "", 0);
        send(200, { disconnected: true });
        return;
      }
      if (!session?.token) {
        send(401, { error: "Spotify authorization expired or absent. Reconnect." });
        return;
      }
      if (
        [
          "/api/music/spotify/listening",
          "/api/music/spotify/share-listening",
          "/api/music/spotify/hide-listening",
        ].includes(path)
      ) {
        const share = path.endsWith("/share-listening"),
          hide = path.endsWith("/hide-listening");
        if (req.method !== (share || hide ? "POST" : "GET")) {
          send(405, { error: "Wrong method." });
          return;
        }
        const activeSession = session;
        const consent = (activeSession.listening ??= {
          epoch: 0,
          legacyAllowed: true,
          used: new Set<string>(),
        });
        // Capture before reading the body: even that await can cross a hide.
        let publicationEpoch = consent.epoch;
        let consentId: string | undefined;
        let target: { roomCode: string; participantId: string } | undefined;
        let targetKey = "";
        if (share || hide) {
          const value = await readBody(req);
          const keys = value && Object.keys(value).sort().join("|");
          const modern =
            keys ===
            (hide ? "consentId|participantId|roomCode" : "consentId|participantId|roomCode|start");
          if (
            !identity ||
            !activeSession.owner ||
            !value ||
            (keys !== "participantId|roomCode" && !modern) ||
            typeof value.roomCode !== "string" ||
            !/^[A-Z0-9]{6}$/.test(value.roomCode) ||
            typeof value.participantId !== "string" ||
            !value.participantId ||
            value.participantId.length > 64 ||
            (modern &&
              (typeof value.consentId !== "string" ||
                !/^[a-zA-Z0-9_-]{16,80}$/.test(value.consentId) ||
                (!hide && typeof value.start !== "boolean")))
          ) {
            send(400, { error: "Choose your current room presence." });
            return;
          }
          if (sessions.get(id) !== activeSession || activeSession.until <= now()) {
            send(401, { error: "Spotify connection changed. Reconnect." });
            return;
          }
          target = { roomCode: value.roomCode, participantId: value.participantId };
          targetKey = JSON.stringify([target.roomCode, target.participantId]);
          consentId = modern ? value.consentId : undefined;
          if (hide) {
            // A hide can arrive before its pending start. Remember the revoked
            // ID so a delayed start cannot manufacture a fresh consent lifetime.
            if (consentId && consent.used.size < 128) consent.used.add(consentId);
            // An ID-specific hide revokes only that choice. Do not invalidate a
            // newer choice that is awaiting its body or upstream response.
            if (!consentId) consent.epoch++;
            consent.legacyAllowed = false;
            const newerSameTarget =
              consent.active?.target === targetKey &&
              !!consentId &&
              consent.active.consentId !== consentId;
            if (
              !consentId ||
              (consent.active?.consentId === consentId && consent.active?.target === targetKey)
            )
              consent.active = undefined;
            if (!newerSameTarget) deps.onListening?.(activeSession.owner!, null, target);
            send(200, { hidden: true });
            return;
          }
          if (deps.auth && identity.user.expiresAt <= now()) {
            send(401, { error: "Original sign-in session expired. Sign in again." });
            return;
          }
          if (consent.epoch !== publicationEpoch) {
            send(409, { error: "Sharing choice changed; choose Share again." });
            return;
          }
          if (modern) {
            consent.legacyAllowed = false;
            const matches =
              consent.active?.consentId === consentId && consent.active?.target === targetKey;
            if (value.start && !consent.used.has(consentId!)) {
              if (consent.used.size >= 128) {
                send(429, { error: "Reconnect before starting another sharing session." });
                return;
              }
              consent.used.add(consentId!);
              consent.epoch++;
              consent.active = { consentId: consentId!, target: targetKey };
            } else if (!matches) {
              send(409, { error: "Sharing consent expired; choose Share again." });
              return;
            }
          } else if (!consent.legacyAllowed) {
            send(409, { error: "Reload Study Room before choosing Share again." });
            return;
          }
          publicationEpoch = consent.epoch;
        }
        const connectionIsCurrent = () =>
          sessions.get(id) === activeSession &&
          activeSession.until > now() &&
          (!deps.auth || (!!identity && identity.user.expiresAt > now()));
        const canPublish = () =>
          connectionIsCurrent() &&
          (!share ||
            (consent.epoch === publicationEpoch &&
              (consentId
                ? consent.active?.consentId === consentId && consent.active?.target === targetKey
                : consent.legacyAllowed)));
        if (!(session.scope ?? scopes).split(" ").includes("user-read-currently-playing")) {
          send(403, { error: "Connect listening status and grant current-track permission." });
          return;
        }
        if (!canPublish()) {
          send(409, { error: "Sharing stopped or the connection changed." });
          return;
        }
        const response = await upstream("https://api.spotify.com/v1/me/player/currently-playing", {
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (!canPublish()) {
          await response.body?.cancel();
          send(409, { error: "Sharing stopped or the connection changed." });
          return;
        }
        if (response.status === 204) {
          if (share) deps.onListening?.(session.owner!, null, target);
          send(200, { track: null });
          return;
        }
        if (!response.ok) {
          if (share) deps.onListening?.(session.owner!, null, target);
          send(response.status === 429 ? 429 : 502, {
            error: "Spotify listening status unavailable.",
          });
          return;
        }
        const reader = response.body?.getReader();
        if (!reader) throw Error("Empty response");
        let size = 0;
        const chunks: Buffer[] = [];
        try {
          for (;;) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.length;
            if (size > 32768) throw Error("Response too large");
            chunks.push(Buffer.from(part.value));
          }
        } finally {
          await reader.cancel();
        }
        const value = JSON.parse(Buffer.concat(chunks).toString("utf8")),
          item = value.item;
        const safeText = (v: unknown, max: number) =>
          typeof v === "string" &&
          v.length > 0 &&
          v.length <= max &&
          !/[\u0000-\u001f\u007f]/.test(v);
        if (
          value.currently_playing_type !== "track" ||
          !item ||
          !safeText(item.name, 200) ||
          !Array.isArray(item.artists) ||
          !item.artists.length ||
          item.artists.length > 10 ||
          !item.artists.every((a: any) => safeText(a?.name, 80)) ||
          !/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]{22}$/.test(
            item.external_urls?.spotify ?? "",
          ) ||
          !Number.isInteger(item.duration_ms) ||
          item.duration_ms < 1 ||
          item.duration_ms > 86400000 ||
          !Number.isInteger(value.progress_ms) ||
          value.progress_ms < 0 ||
          value.progress_ms > item.duration_ms ||
          typeof value.is_playing !== "boolean"
        )
          throw Error("Invalid Spotify track");
        const cover = item.album?.images?.[0]?.url;
        const track: ListeningTrack = {
          title: item.name,
          artist: item.artists.map((a: any) => a.name).join(", "),
          url: item.external_urls.spotify,
          ...(typeof cover === "string" &&
          /^https:\/\/i\.scdn\.co\/image\/[a-fA-F0-9]{16,100}$/.test(cover)
            ? { coverUrl: cover }
            : {}),
          positionMs: value.progress_ms,
          durationMs: item.duration_ms,
          observedAt: now(),
          playing: value.is_playing,
        };
        if (!canPublish()) {
          send(409, { error: "Sharing stopped or the connection changed." });
          return;
        }
        if (share) deps.onListening?.(session.owner!, track, target);
        send(200, { track });
        return;
      }
      if (path === "/api/music/spotify/token" && req.method === "POST") {
        if (!(session.scope ?? scopes).includes("streaming")) {
          send(403, { error: "Playback authorization required." });
          return;
        }
        send(200, { access_token: session.token, expiresAt: session.until });
        return;
      }
      if (path === "/api/music/spotify/play" && req.method === "POST") {
        if (!(session.scope ?? scopes).split(" ").includes("user-modify-playback-state")) {
          send(403, { error: "Playback authorization required." });
          return;
        }
        const body = await readBody(req);
        // Body streaming may cross local retirement, replacement, or original auth expiry.
        if (
          sessions.get(id) !== session ||
          session.until <= now() ||
          (deps.auth && (!identity || identity.user.expiresAt <= now()))
        ) {
          send(401, { error: "Music authorization changed or expired. Reconnect." });
          return;
        }
        if (
          typeof body?.deviceId !== "string" ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(body.deviceId) ||
          typeof body?.url !== "string" ||
          !/^https:\/\/open\.spotify\.com\/(track|album|playlist)\/[a-zA-Z0-9]{22}$/.test(body.url)
        ) {
          send(400, {
            error: "Use a selected Spotify track, album or playlist and an SDK device.",
          });
          return;
        }
        const [, kind, contentId] = new URL(body.url).pathname.split("/");
        const uri = `spotify:${kind}:${contentId}`;
        const response = await upstream(
          `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(body.deviceId)}`,
          {
            method: "PUT",
            redirect: "error",
            signal: AbortSignal.timeout(10_000),
            headers: {
              Authorization: `Bearer ${session.token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(kind === "track" ? { uris: [uri] } : { context_uri: uri }),
          },
        );
        if (!response.ok) {
          if (response.status === 401 && sessions.get(id) === session) {
            // Retire only A: a delayed failure cannot erase independent pending consent.
            const pending = session.pending;
            if (pending && pending.until > now())
              sessions.set(id, { owner: session.owner, until: pending.until, pending });
            else sessions.delete(id);
          }
          send(response.status === 429 ? 429 : 502, {
            error: `Spotify refused playback (${response.status}). Check Premium, app access, device availability and provider limits; reconnect if expired.`,
          });
          return;
        }
        send(200, { requested: true });
        return;
      }
      send(404, { error: "Unknown music endpoint or method." });
    } catch {
      send(502, { error: "Music request failed. No playback confirmed; retry or reconnect." });
    }
  };
  return Object.assign(handle, {
    close: () => {
      closed = true;
      sessions.clear();
    },
  });
}
