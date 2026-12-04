import {
  MUSIC_GRANT_SCOPE,
  type createMusicGrantStore,
  type MusicGrantState,
  type MusicRefreshClaim,
  type MusicRefreshRelease,
} from "./musicGrantStore";

type Store = Pick<
  ReturnType<typeof createMusicGrantStore>,
  | "readState"
  | "claimRefresh"
  | "commitRefresh"
  | "releaseRefresh"
  | "invalidateRefresh"
  | "disconnect"
>;
export type RememberedSpotifyLease = Readonly<{
  ownerId: string;
  generation: string;
  revision: number;
  accessToken: string;
  expiresAt: number;
}>;
type Binding = { generation: string; revision: number };
type Entry = {
  blocked?: boolean;
  pending?: Promise<RememberedSpotifyLease>;
  cache?: RememberedSpotifyLease;
  quarantine?: Binding & { throughRevision: number };
  cooldown?: Binding & {
    until: number;
    authorizationExpiresAt: number;
    release: MusicRefreshRelease;
  };
};
export class RememberedSpotifyUnavailable extends Error {
  constructor() {
    super("Remembered Spotify connection is unavailable.");
    this.name = "RememberedSpotifyUnavailable";
  }
}
function fail(): never {
  throw new RememberedSpotifyUnavailable();
}
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MAX_BODY = 32768;
function token(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !!value.trim() &&
    Buffer.byteLength(value, "utf8") <= 8192 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}
function same(a: Binding, b: Binding) {
  return a.generation === b.generation && a.revision === b.revision;
}
/** INTERNAL SERVER ONLY. Caller owner MUST come from the existing verified live
 * app-session gate, NEVER a browser-supplied UUID. This does not grant an app
 * session or return credentials to browsers. No playback/control/SDK endpoints.
 * Only native Store's previously validated exact READONLY grants are accepted.
 * RFC6749 sections 5.1/6 allow omitted refresh scope to inherit that original scope.
 * Callback grant commit/deadline calculation deliberately remain outside this API.
 * connected is a DB-unexpired candidate, not provider authentication proof.
 * Maps have a hard cap; unresolved exchanges retain bounded quarantine slots until
 * a newer native binding is observed. No automatic retries or background polling.
 * Native issued leases persist across restart/expiry: ambiguous outcomes (even
 * crashes before POST) can require fresh authorization. A known 429 retains only
 * a metadata release capability locally; restart loses that safe-release knowledge
 * and does NOT automatically recover after either cooldown or lease expiry.
 */
export function createRememberedSpotify(options: {
  store: Store;
  fetch: typeof fetch;
  clientId: string;
  now: () => number;
  timeoutMs?: number;
  maxOwners?: number;
}) {
  const { store } = options;
  const timeoutMs = options.timeoutMs ?? 5000;
  const maxOwners = options.maxOwners ?? 128;
  if (
    typeof options.clientId !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(options.clientId) ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 10000 ||
    !Number.isInteger(maxOwners) ||
    maxOwners < 1 ||
    maxOwners > 1024
  )
    fail();
  const owners = new Map<string, Entry>();
  const issued = new WeakMap<RememberedSpotifyLease, Entry>();
  let closed = false;
  type Deletion = { overflow: boolean; marker?: Entry; pending?: Promise<void> };
  const deletions = new Map<string, Deletion>();
  // Both maps are independently capped at maxOwners. If deletion identities cannot
  // be retained, native deletion still runs, but this instance is terminally fenced:
  // neither clear(), close(), nor an unrelated success can prove that debt settled.
  let untrackedDeletion = false;
  function deletionFence() {
    return untrackedDeletion || [...deletions.values()].some((d) => d.overflow);
  }
  function now() {
    const n = options.now();
    if (!Number.isFinite(n)) fail();
    return n;
  }
  function current(owner: string, e: Entry) {
    if (closed || deletionFence() || e.blocked || owners.get(owner) !== e) fail();
  }
  function live(state: MusicGrantState) {
    if (
      !state.exists ||
      !state.remembered ||
      !state.connected ||
      !state.generation ||
      !Number.isSafeInteger(state.revision) ||
      state.revision < 1 ||
      !state.authorizedAt ||
      !state.authorizationExpiresAt ||
      !Number.isFinite(Date.parse(state.authorizedAt)) ||
      Date.parse(state.authorizedAt) > now() ||
      !Number.isFinite(Date.parse(state.authorizationExpiresAt)) ||
      Date.parse(state.authorizationExpiresAt) <= now()
    )
      fail();
  }
  async function read(owner: string, e: Entry) {
    const s = await store.readState(owner);
    current(owner, e);
    live(s);
    return s;
  }
  function freshClaim(c: MusicRefreshClaim) {
    if (
      !Number.isFinite(Date.parse(c.leaseExpiresAt)) ||
      Date.parse(c.leaseExpiresAt) <= now() ||
      !Number.isFinite(Date.parse(c.authorizationExpiresAt)) ||
      Date.parse(c.authorizationExpiresAt) <= now()
    )
      fail();
  }
  async function body(response: Response, signal: AbortSignal): Promise<Record<string, unknown>> {
    if (!response.body) fail();
    const reader = response.body.getReader();
    const cancel = () => {
      void reader.cancel().catch(() => {});
    };
    signal.addEventListener("abort", cancel, { once: true });
    const chunks: Uint8Array[] = [];
    let size = 0;
    let count = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (++count > 1024 || size > MAX_BODY) fail();
        chunks.push(value);
      }
      const data: unknown = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
      );
      if (!data || typeof data !== "object" || Array.isArray(data)) fail();
      return data as Record<string, unknown>;
    } finally {
      signal.removeEventListener("abort", cancel);
      cancel();
      reader.releaseLock();
    }
  }
  function retryAfter(value: string | null): number {
    const start = now();
    let delta = 1000;
    if (value) {
      // Delay-seconds has no eight-digit ceiling. Large valid values saturate
      // at the original grant deadline instead of permitting an early retry.
      if (/^\d+$/.test(value)) delta = Number(value) * 1000;
      else if (
        value.length <= 64 &&
        /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(
          value,
        ) &&
        Number.isFinite(Date.parse(value)) &&
        new Date(value).toUTCString() === value
      )
        delta = Date.parse(value) - start;
    }
    // Caller bounds this by the original grant deadline, never shortens a valid
    // long provider backoff merely to permit an earlier exchange.
    return start + Math.max(1000, delta);
  }
  async function exchange(c: MusicRefreshClaim) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const response = await options.fetch("https://accounts.spotify.com/api/token", {
            method: "POST",
            redirect: "error",
            signal: controller.signal,
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              grant_type: "refresh_token",
              refresh_token: c.refreshToken,
              client_id: options.clientId,
            }),
          });
          if (controller.signal.aborted) {
            void response.body?.cancel().catch(() => {});
            return fail();
          }
          if (response.status === 429) {
            void response.body?.cancel().catch(() => {});
            return {
              status: 429,
              until: retryAfter(response.headers.get("Retry-After")),
              data: {} as Record<string, unknown>,
            };
          }
          if (response.status !== 200 && response.status !== 400) {
            void response.body?.cancel().catch(() => {});
            return fail();
          }
          return {
            status: response.status,
            until: 0,
            data: await body(response, controller.signal),
          };
        })(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new RememberedSpotifyUnavailable());
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      controller.abort();
    }
  }
  async function access(owner: string, e: Entry): Promise<RememberedSpotifyLease> {
    try {
      let state = await read(owner, e);
      const binding = { generation: state.generation!, revision: state.revision };
      const q = e.quarantine;
      if (
        q &&
        q.generation === binding.generation &&
        binding.revision >= q.revision &&
        binding.revision <= q.throughRevision
      )
        fail();
      e.quarantine = undefined;
      const cooldown = e.cooldown;
      if (cooldown && same(cooldown, binding)) {
        if (now() < cooldown.until) fail();
        // Only an explicit request after a known 429 backoff may release. Neither
        // false nor a lost acknowledgement proves it applied: reread and obtain
        // a new native capability before any further POST. No background retry.
        await store.releaseRefresh(owner, cooldown.release).catch(() => false);
        current(owner, e);
        state = await read(owner, e);
        if (!same({ generation: state.generation!, revision: state.revision }, binding)) fail();
      } else e.cooldown = undefined;
      if (state.refreshBlocked !== false) fail();
      const cached = e.cache;
      if (
        cached &&
        same(cached, binding) &&
        cached.expiresAt > now() &&
        cached.expiresAt <= Date.parse(state.authorizationExpiresAt!)
      )
        return cached;
      e.cache = undefined;
      const c = await store.claimRefresh(owner, 30);
      current(owner, e);
      if (!c) fail();
      if (
        c.ownerId !== owner ||
        !same(c, binding) ||
        c.authorizedAt !== state.authorizedAt ||
        c.authorizationExpiresAt !== state.authorizationExpiresAt ||
        !token(c.refreshToken)
      ) {
        await store.releaseRefresh(owner, c).catch(() => false);
        fail();
      }
      freshClaim(c);
      e.cooldown = undefined;
      const startedAt = now();
      // An ambiguous one-use exchange is never automatically retried on this binding.
      e.quarantine = { ...binding, throughRevision: binding.revision };
      const result = await exchange(c);
      current(owner, e);
      freshClaim(c);
      if (result.status === 429) {
        e.quarantine = undefined;
        e.cooldown = {
          ...binding,
          until: Math.min(result.until, Date.parse(c.authorizationExpiresAt)),
          authorizationExpiresAt: Date.parse(c.authorizationExpiresAt),
          release: {
            ownerId: c.ownerId,
            generation: c.generation,
            revision: c.revision,
            leaseId: c.leaseId,
          },
        };
        fail();
      }
      if (result.status === 400 && result.data.error === "invalid_grant") {
        await store.invalidateRefresh(owner, c);
        current(owner, e);
        fail();
      }
      const data = result.data;
      if (
        result.status !== 200 ||
        !token(data.access_token) ||
        !/^[A-Za-z0-9._~+\/-]+=*$/.test(data.access_token) ||
        typeof data.token_type !== "string" ||
        data.token_type.toLowerCase() !== "bearer" ||
        !Number.isSafeInteger(data.expires_in) ||
        (data.expires_in as number) <= 0 ||
        (data.scope !== undefined && data.scope !== MUSIC_GRANT_SCOPE) ||
        (data.refresh_token !== undefined && !token(data.refresh_token))
      )
        fail();
      const beforeCommit = await read(owner, e);
      freshClaim(c);
      if (
        !same({ generation: beforeCommit.generation!, revision: beforeCommit.revision }, c) ||
        beforeCommit.authorizedAt !== c.authorizedAt ||
        beforeCommit.authorizationExpiresAt !== c.authorizationExpiresAt
      )
        fail();
      const expiresAt = Math.min(
        startedAt + Math.min(data.expires_in as number, 3600) * 1000,
        Date.parse(c.authorizationExpiresAt),
      );
      if (expiresAt <= now()) fail();
      e.quarantine = { ...binding, throughRevision: binding.revision + 1 };
      let committed: boolean;
      try {
        committed = await store.commitRefresh(
          owner,
          c,
          (data.refresh_token as string) ?? c.refreshToken,
        );
      } catch {
        // Unknown result: reconcile native binding, but never infer token delivery
        // success or blindly exchange again, whether commit happened or not.
        await store.readState(owner).catch(() => null);
        fail();
      }
      current(owner, e);
      freshClaim(c);
      if (!committed) fail();
      const after = await read(owner, e);
      freshClaim(c);
      if (
        after.refreshBlocked !== false ||
        after.generation !== c.generation ||
        after.revision !== c.revision + 1 ||
        after.authorizedAt !== c.authorizedAt ||
        after.authorizationExpiresAt !== c.authorizationExpiresAt ||
        expiresAt <= now()
      )
        fail();
      const lease = Object.freeze({
        ownerId: owner,
        generation: c.generation,
        revision: c.revision + 1,
        accessToken: data.access_token,
        expiresAt,
      });
      e.quarantine = undefined;
      e.cache = lease;
      issued.set(lease, e);
      return lease;
    } catch {
      throw new RememberedSpotifyUnavailable();
    }
  }
  return {
    /** Later handlers MUST call before AND after every provider await, immediately
     * before projecting metadata. Same-broker epochs are immediate; native version
     * rechecks are NOT a distributed instantaneous disclosure/revocation guarantee.
     * This module does not authorize room publication or restore sharing consent.
     */
    async assertCurrent(lease: RememberedSpotifyLease): Promise<void> {
      try {
        const e = issued.get(lease);
        if (!e || e.cache !== lease || lease.expiresAt <= now()) fail();
        current(lease.ownerId, e);
        const s = await read(lease.ownerId, e);
        if (
          e.cache !== lease ||
          s.refreshBlocked !== false ||
          lease.expiresAt <= now() ||
          s.generation !== lease.generation ||
          s.revision !== lease.revision ||
          lease.expiresAt > Date.parse(s.authorizationExpiresAt!)
        )
          fail();
      } catch {
        throw new RememberedSpotifyUnavailable();
      }
    },
    async disconnect(ownerId: string): Promise<void> {
      try {
        if (!UUID.test(ownerId)) fail();
        const owner = ownerId.toLowerCase();
        let deletion = deletions.get(owner);
        if (deletion?.pending) return await deletion.pending;
        if (!deletion) {
          // Fence synchronously, before native deletion's first await. Replacing
          // identity permanently invalidates this owner's issued/pending leases.
          const old = owners.get(owner);
          if (old) old.cache = undefined;
          if (deletions.size >= maxOwners) {
            untrackedDeletion = true;
            if (!(await store.disconnect(owner))) fail();
            return;
          }
          const overflow = !old && owners.size >= maxOwners;
          const marker: Entry | undefined = overflow ? undefined : { blocked: true };
          if (marker) owners.set(owner, marker);
          deletion = { overflow, marker };
          deletions.set(owner, deletion);
        }
        const d = deletion;
        // Defer invocation until pending is installed, including reentrant Stores.
        // Duplicate callers join this attempt; a retry cannot race an older delete.
        const task = Promise.resolve()
          .then(async () => {
            if (!(await store.disconnect(owner))) fail();
            if (deletions.get(owner) === d) {
              deletions.delete(owner);
              if (d.marker && owners.get(owner) === d.marker) owners.delete(owner);
            }
          })
          .finally(() => {
            if (d.pending === task) d.pending = undefined;
          });
        d.pending = task;
        await task;
      } catch {
        throw new RememberedSpotifyUnavailable();
      }
    },
    clear(): void {
      for (const [owner, e] of owners) {
        e.cache = undefined;
        if (!e.blocked) {
          // Invalidate issued/pending identities without erasing backoff or
          // ambiguous-exchange fences. Clearing memory is not reconnect consent.
          if (e.quarantine || e.cooldown)
            owners.set(owner, { quarantine: e.quarantine, cooldown: e.cooldown });
          else owners.delete(owner);
        }
      }
    },
    close(): void {
      closed = true;
      for (const [owner, e] of owners) {
        e.cache = undefined;
        if (!e.blocked) owners.delete(owner);
      }
    },
    getAccess(ownerId: string): Promise<RememberedSpotifyLease> {
      try {
        if (closed || deletionFence() || !UUID.test(ownerId)) fail();
        const owner = ownerId.toLowerCase();
        let entry = owners.get(owner);
        if (!entry) {
          if (owners.size >= maxOwners) {
            for (const [id, old] of owners)
              if (
                !old.blocked &&
                !old.pending &&
                !old.quarantine &&
                (!old.cooldown || old.cooldown.authorizationExpiresAt <= now())
              ) {
                old.cache = undefined;
                owners.delete(id);
                break;
              }
          }
          if (owners.size >= maxOwners) fail();
          entry = {};
          owners.set(owner, entry);
        }
        if (entry.blocked) fail();
        if (entry.pending) return entry.pending;
        const e = entry;
        const task = access(owner, e).finally(() => {
          if (e.pending === task) e.pending = undefined;
        });
        e.pending = task;
        return task;
      } catch {
        return Promise.reject(new RememberedSpotifyUnavailable());
      }
    },
  };
}
