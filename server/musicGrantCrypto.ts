import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type MusicGrantBinding = { ownerId: string; generation: string; revision: number };
export type MusicGrantKey = { id: string; key: Buffer };
export type MusicGrantEnvelope = Readonly<{
  version: 1;
  keyId: string;
  nonce: string;
  ciphertext: string;
  tag: string;
}>;

const MAX_TOKEN_BYTES = 8192;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const KEY_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export class MusicGrantCryptoError extends Error {
  constructor() {
    // No token, ciphertext, binding, key, database detail or upstream response.
    super("Remembered Spotify connection is unavailable; reconnect securely.");
    this.name = "MusicGrantCryptoError";
  }
}

function associatedData(binding: MusicGrantBinding, keyId: string): Buffer {
  if (
    !binding ||
    !UUID.test(binding.ownerId) ||
    !UUID.test(binding.generation) ||
    !Number.isSafeInteger(binding.revision) ||
    binding.revision < 1
  )
    throw new MusicGrantCryptoError();
  return Buffer.from(
    JSON.stringify([
      "studyroom.spotify.refresh",
      1,
      keyId,
      binding.ownerId.toLowerCase(),
      binding.generation.toLowerCase(),
      binding.revision,
    ]),
    "utf8",
  );
}

function tokenBytes(token: string): Buffer {
  if (
    typeof token !== "string" ||
    !token.trim() ||
    token.length > MAX_TOKEN_BYTES ||
    /[\u0000-\u001f\u007f]/.test(token)
  )
    throw new MusicGrantCryptoError();
  const bytes = Buffer.from(token, "utf8");
  if (bytes.length > MAX_TOKEN_BYTES || bytes.toString("utf8") !== token)
    throw new MusicGrantCryptoError();
  return bytes;
}

function decode(value: unknown, min: number, max: number): Buffer {
  if (
    typeof value !== "string" ||
    value.length > Math.ceil((max * 4) / 3) ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  )
    throw new MusicGrantCryptoError();
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length < min || bytes.length > max || bytes.toString("base64url") !== value)
    throw new MusicGrantCryptoError();
  return bytes;
}

export function createMusicGrantCipher(options: {
  activeKey: MusicGrantKey;
  previousKeys?: readonly MusicGrantKey[];
}) {
  const previous = options.previousKeys ?? [];
  if (previous.length > 4) throw new Error("Music grant encryption configuration is invalid");
  const keys = new Map<string, Buffer>();
  for (const entry of [options.activeKey, ...previous]) {
    if (
      !entry ||
      typeof entry.id !== "string" ||
      !KEY_ID.test(entry.id) ||
      !Buffer.isBuffer(entry.key) ||
      entry.key.length !== 32 ||
      keys.has(entry.id)
    )
      throw new Error("Music grant encryption configuration is invalid");
    // Keep an independent copy; mutating the caller's configuration cannot rotate a live key.
    keys.set(entry.id, Buffer.from(entry.key));
  }
  const activeKeyId = options.activeKey.id;
  return {
    seal(token: string, binding: MusicGrantBinding): MusicGrantEnvelope {
      const plaintext = tokenBytes(token);
      const aad = associatedData(binding, activeKeyId);
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", keys.get(activeKeyId)!, nonce, {
        authTagLength: 16,
      });
      cipher.setAAD(aad);
      const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      return Object.freeze({
        version: 1 as const,
        keyId: activeKeyId,
        nonce: nonce.toString("base64url"),
        ciphertext: ciphertext.toString("base64url"),
        tag: cipher.getAuthTag().toString("base64url"),
      });
    },
    open(value: unknown, binding: MusicGrantBinding): string {
      try {
        if (
          !value ||
          typeof value !== "object" ||
          Array.isArray(value) ||
          Object.keys(value).sort().join(",") !== "ciphertext,keyId,nonce,tag,version"
        )
          throw new MusicGrantCryptoError();
        const envelope = value as MusicGrantEnvelope;
        if (envelope.version !== 1 || typeof envelope.keyId !== "string")
          throw new MusicGrantCryptoError();
        const key = keys.get(envelope.keyId);
        if (!key) throw new MusicGrantCryptoError();
        const nonce = decode(envelope.nonce, 12, 12);
        const ciphertext = decode(envelope.ciphertext, 1, MAX_TOKEN_BYTES);
        const tag = decode(envelope.tag, 16, 16);
        const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
        decipher.setAAD(associatedData(binding, envelope.keyId));
        decipher.setAuthTag(tag);
        const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
        const token = plaintext.toString("utf8");
        if (!tokenBytes(token).equals(plaintext)) throw new MusicGrantCryptoError();
        return token;
      } catch {
        // Fail closed with one bounded, non-secret error; never return partial plaintext.
        throw new MusicGrantCryptoError();
      }
    },
  };
}
