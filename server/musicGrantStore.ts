import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { createMusicGrantCipher, MusicGrantEnvelope } from "./musicGrantCrypto";

/** Server-only. Every owner MUST originate in the existing verified/live-session gate.
 * A compromised broker login can operate on any owner's music grant. No list API.
 * Access tokens, OAuth codes, PKCE values and application auth JWTs are NOT accepted.
 */
export const MUSIC_GRANT_SCOPE = "user-read-currently-playing" as const;
export type MusicGrantState = Readonly<{
  exists: boolean;
  remembered: boolean;
  connected: boolean;
  refreshBlocked: boolean;
  generation: string | null;
  revision: number;
  authorizedAt: string | null;
  authorizationExpiresAt: string | null;
  pending: boolean;
}>;
export type MusicConnectionIntent = Readonly<{ intentId: string; expiresAt: string }>;
export type MusicRefreshClaim = Readonly<{
  ownerId: string;
  generation: string;
  revision: number;
  leaseId: string;
  leaseExpiresAt: string;
  authorizedAt: string;
  authorizationExpiresAt: string;
  refreshToken: string;
}>;
export type MusicAuthorization = Readonly<{
  scope: typeof MUSIC_GRANT_SCOPE;
  authorizedAt: string;
  authorizationExpiresAt: string;
}>;
/** Metadata-only conditional release capability. Never retain plaintext tokens for release. */
export type MusicRefreshRelease = Pick<
  MusicRefreshClaim,
  "ownerId" | "generation" | "revision" | "leaseId"
>;
type Cipher = ReturnType<typeof createMusicGrantCipher>;
type SealedClaim = Omit<MusicRefreshClaim, "ownerId" | "refreshToken"> & {
  envelope: MusicGrantEnvelope;
};

export class MusicGrantStoreError extends Error {
  constructor() {
    super("Remembered Spotify connection is unavailable; reconnect securely.");
    this.name = "MusicGrantStoreError";
  }
}
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function id(value: string): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new MusicGrantStoreError();
  return value.toLowerCase();
}
function revision(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value >= Number.MAX_SAFE_INTEGER)
    throw new MusicGrantStoreError();
  return value;
}
function timestamp(value: string): string {
  if (typeof value !== "string" || value.length > 40 || !Number.isFinite(Date.parse(value)))
    throw new MusicGrantStoreError();
  return new Date(value).toISOString();
}
async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch {
    // No cause, SQL, connection string, driver detail, token or provider response.
    // A lost/unknown commit result is UNAVAILABLE, never reported as success.
    throw new MusicGrantStoreError();
  }
}

/** Optional production pool builder. No env reads or secret defaults. PostgreSQL TLS
 * MUST verify the endpoint certificate; URL sslmode parameters cannot override this.
 * Local integration uses an explicitly injected non-TLS disposable fixture pool.
 */
export function createMusicGrantPool(options: {
  host: string;
  port?: number;
  database: string;
  user: string;
  password: string;
  ca?: string;
}): Pool {
  if (
    !options ||
    typeof options.host !== "string" ||
    options.host.length > 253 ||
    !/^[a-z0-9][a-z0-9.-]*$/i.test(options.host) ||
    typeof options.database !== "string" ||
    !/^[a-z0-9_-]{1,63}$/i.test(options.database) ||
    typeof options.user !== "string" ||
    !/^studyroom_music_runtime(?:\.[a-z0-9-]{1,64})?$/.test(options.user) ||
    typeof options.password !== "string" ||
    !options.password ||
    (options.port !== undefined &&
      (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535)) ||
    (options.ca !== undefined && (typeof options.ca !== "string" || !options.ca.trim()))
  )
    throw new MusicGrantStoreError();
  return new Pool({
    host: options.host,
    port: options.port ?? 5432,
    database: options.database,
    user: options.user,
    password: options.password,
    ssl: { rejectUnauthorized: true, ...(options.ca ? { ca: options.ca } : {}) },
    max: 3,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 5000,
    query_timeout: 6000,
    application_name: "studyroom-music-grants",
  });
}

// Fixed, typed parameterized SQL only; no dynamic relations, owner lists or raw SQL API.
const SQL = {
  read: "SELECT studyroom_music_private.read_state($1::uuid) AS value",
  begin: "SELECT studyroom_music_private.begin_connection($1::uuid,$2::uuid) AS value",
  cancel: "SELECT studyroom_music_private.cancel_connection($1::uuid,$2::uuid) AS value",
  grant:
    "SELECT studyroom_music_private.commit_grant($1::uuid,$2::uuid,$3::jsonb,$4::text,$5::timestamptz,$6::timestamptz) AS value",
  claim: "SELECT studyroom_music_private.claim_refresh($1::uuid,$2::uuid,$3::integer) AS value",
  refresh:
    "SELECT studyroom_music_private.commit_refresh($1::uuid,$2::uuid,$3::bigint,$4::uuid,$5::jsonb) AS value",
  release:
    "SELECT studyroom_music_private.release_refresh($1::uuid,$2::uuid,$3::bigint,$4::uuid) AS value",
  invalidate:
    "SELECT studyroom_music_private.invalidate_refresh($1::uuid,$2::uuid,$3::bigint,$4::uuid) AS value",
  disconnect: "SELECT studyroom_music_private.disconnect($1::uuid) AS value",
} as const;

export function createMusicGrantStore(options: { pool: Pool; cipher: Cipher }) {
  if (!options?.pool || !options.cipher?.seal || !options.cipher?.open)
    throw new MusicGrantStoreError();
  const { pool, cipher } = options;
  async function query<T>(text: string, values: unknown[]): Promise<T> {
    const result = await pool.query<{ value: T }>(text, values);
    if (result.rows.length !== 1 || result.rows[0].value === undefined)
      throw new MusicGrantStoreError();
    return result.rows[0].value;
  }
  function claimBinding(ownerId: string, claim: MusicRefreshRelease) {
    const owner = id(ownerId);
    if (!claim || id(claim.ownerId) !== owner) throw new MusicGrantStoreError();
    return { ownerId: owner, generation: id(claim.generation), revision: revision(claim.revision) };
  }
  return {
    readState(ownerId: string): Promise<MusicGrantState> {
      return guarded(() => query<MusicGrantState>(SQL.read, [id(ownerId)]));
    },
    beginConnection(ownerId: string): Promise<MusicConnectionIntent> {
      return guarded(() => query<MusicConnectionIntent>(SQL.begin, [id(ownerId), randomUUID()]));
    },
    cancelConnection(ownerId: string, intentId: string): Promise<boolean> {
      return guarded(() => query<boolean>(SQL.cancel, [id(ownerId), id(intentId)]));
    },
    commitGrant(
      ownerId: string,
      intentId: string,
      refreshToken: string,
      authorization: MusicAuthorization,
    ): Promise<boolean> {
      return guarded(async () => {
        const owner = id(ownerId),
          generation = id(intentId);
        if (authorization?.scope !== MUSIC_GRANT_SCOPE) throw new MusicGrantStoreError();
        const authorizedAt = timestamp(authorization.authorizedAt);
        const expiresAt = timestamp(authorization.authorizationExpiresAt);
        if (Date.parse(expiresAt) <= Date.parse(authorizedAt)) throw new MusicGrantStoreError();
        const envelope = cipher.seal(refreshToken, { ownerId: owner, generation, revision: 1 });
        return query<boolean>(SQL.grant, [
          owner,
          generation,
          envelope,
          MUSIC_GRANT_SCOPE,
          authorizedAt,
          expiresAt,
        ]);
      });
    },
    claimRefresh(ownerId: string, leaseSeconds = 30): Promise<MusicRefreshClaim | null> {
      return guarded(async () => {
        const owner = id(ownerId);
        if (!Number.isInteger(leaseSeconds) || leaseSeconds < 5 || leaseSeconds > 120)
          throw new MusicGrantStoreError();
        const row = await query<SealedClaim | null>(SQL.claim, [owner, randomUUID(), leaseSeconds]);
        if (!row) return null;
        const binding = {
          ownerId: owner,
          generation: id(row.generation),
          revision: revision(row.revision),
        };
        try {
          return Object.freeze({
            ...binding,
            leaseId: id(row.leaseId),
            leaseExpiresAt: row.leaseExpiresAt,
            authorizedAt: row.authorizedAt,
            authorizationExpiresAt: row.authorizationExpiresAt,
            refreshToken: cipher.open(row.envelope, binding),
          });
        } catch {
          // Provably pre-POST. Best effort only: false/unknown release leaves a
          // persisted fence; lease expiry is NOT permission to replay this grant.
          await query(SQL.release, [
            owner,
            binding.generation,
            binding.revision,
            row.leaseId,
          ]).catch(() => {});
          throw new MusicGrantStoreError();
        }
      });
    },
    commitRefresh(
      ownerId: string,
      claim: MusicRefreshClaim,
      refreshToken: string,
    ): Promise<boolean> {
      return guarded(async () => {
        const binding = claimBinding(ownerId, claim);
        const envelope = cipher.seal(refreshToken, { ...binding, revision: binding.revision + 1 });
        return query<boolean>(SQL.refresh, [
          binding.ownerId,
          binding.generation,
          binding.revision,
          id(claim.leaseId),
          envelope,
        ]);
      });
    },
    releaseRefresh(ownerId: string, claim: MusicRefreshRelease): Promise<boolean> {
      return guarded(async () => {
        const binding = claimBinding(ownerId, claim);
        return query<boolean>(SQL.release, [
          binding.ownerId,
          binding.generation,
          binding.revision,
          id(claim.leaseId),
        ]);
      });
    },
    /** For an automatic invalid credential result only; stale claims are harmless.
     * Never substitute unconditional owner disconnect for this capability. */
    invalidateRefresh(ownerId: string, claim: MusicRefreshClaim): Promise<boolean> {
      return guarded(async () => {
        const binding = claimBinding(ownerId, claim);
        return query<boolean>(SQL.invalidate, [
          binding.ownerId,
          binding.generation,
          binding.revision,
          id(claim.leaseId),
        ]);
      });
    },
    disconnect(ownerId: string): Promise<boolean> {
      return guarded(() => query<boolean>(SQL.disconnect, [id(ownerId)]));
    },
  };
}
