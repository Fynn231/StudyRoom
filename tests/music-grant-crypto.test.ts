import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createMusicGrantCipher, MusicGrantCryptoError } from "../server/musicGrantCrypto.js";

test("remembered Spotify grants seal and open without persisting plaintext and use fresh nonces", () => {
  const cipher = createMusicGrantCipher({ activeKey: { id: "test-key-v1", key: randomBytes(32) } });
  const binding = { ownerId: randomUUID(), generation: randomUUID(), revision: 1 };
  const token = "synthetic-refresh-token-not-a-real-provider-credential";
  const sealed = cipher.seal(token, binding);
  assert.equal(cipher.open(sealed, binding), token);
  assert.equal(JSON.stringify(sealed).includes(token), false);
  assert.notEqual(cipher.seal(token, binding).nonce, sealed.nonce);
  assert.equal(Buffer.from(sealed.nonce, "base64url").byteLength, 12);
  assert.equal(Buffer.from(sealed.tag, "base64url").byteLength, 16);
});

test("grant authentication rejects a different owner, generation, revision, or modified envelope", () => {
  const cipher = createMusicGrantCipher({ activeKey: { id: "test-key-v1", key: randomBytes(32) } });
  const binding = { ownerId: randomUUID(), generation: randomUUID(), revision: 1 };
  const token = "synthetic-private-refresh-only";
  const sealed = cipher.seal(token, binding);
  for (const changed of [
    { ...binding, ownerId: randomUUID() },
    { ...binding, generation: randomUUID() },
    { ...binding, revision: 2 },
  ]) {
    assert.throws(() => cipher.open(sealed, changed), MusicGrantCryptoError);
  }
  for (const field of ["nonce", "ciphertext", "tag"] as const) {
    const bytes = Buffer.from(sealed[field], "base64url");
    bytes[0] ^= 1;
    assert.throws(
      () => cipher.open({ ...sealed, [field]: bytes.toString("base64url") }, binding),
      (error: unknown) => error instanceof MusicGrantCryptoError && !error.message.includes(token),
    );
  }
  assert.equal(
    cipher.open(sealed, {
      ...binding,
      ownerId: binding.ownerId.toUpperCase(),
      generation: binding.generation.toUpperCase(),
    }),
    token,
  );
});

test("rotation reads explicitly retained old keys while new grants use the active key", () => {
  const oldKey = { id: "test-old", key: randomBytes(32) };
  const newKey = { id: "test-new", key: randomBytes(32) };
  const binding = { ownerId: randomUUID(), generation: randomUUID(), revision: 3 };
  const oldCipher = createMusicGrantCipher({ activeKey: oldKey });
  const oldEnvelope = oldCipher.seal("synthetic-old-refresh", binding);
  const rotated = createMusicGrantCipher({ activeKey: newKey, previousKeys: [oldKey] });
  assert.equal(rotated.open(oldEnvelope, binding), "synthetic-old-refresh");
  const newEnvelope = rotated.seal("synthetic-new-refresh", binding);
  assert.equal(newEnvelope.keyId, "test-new");
  assert.throws(() => oldCipher.open(newEnvelope, binding), MusicGrantCryptoError);
  assert.throws(
    () => createMusicGrantCipher({ activeKey: newKey }).open(oldEnvelope, binding),
    MusicGrantCryptoError,
  );
  assert.throws(
    () => rotated.open({ ...oldEnvelope, keyId: "test-new" }, binding),
    MusicGrantCryptoError,
  );
  oldKey.key.fill(0);
  assert.equal(oldCipher.open(oldEnvelope, binding), "synthetic-old-refresh");
});

test("malformed or oversized envelopes, tokens, bindings and key configurations fail closed", () => {
  const activeKey = { id: "test-key-v1", key: randomBytes(32) };
  const cipher = createMusicGrantCipher({ activeKey });
  const binding = { ownerId: randomUUID(), generation: randomUUID(), revision: 1 };
  const sealed = cipher.seal("synthetic-bounded-refresh", binding);
  for (const value of [
    null,
    [],
    {},
    { ...sealed, version: 2 },
    { ...sealed, extra: "not-an-envelope-field" },
    { ...sealed, keyId: "unknown" },
    { ...sealed, nonce: sealed.nonce + "=" },
    { ...sealed, nonce: "AA" },
    { ...sealed, ciphertext: "a".repeat(20000) },
    { ...sealed, tag: "AA" },
  ])
    assert.throws(() => cipher.open(value, binding), MusicGrantCryptoError);
  for (const token of ["", "   ", "synthetic\nnewline", "x".repeat(8193), "\ud800"]) {
    assert.throws(() => cipher.seal(token, binding), MusicGrantCryptoError);
  }
  for (const changed of [
    { ...binding, ownerId: "not-a-uuid" },
    { ...binding, generation: "not-a-generation" },
    { ...binding, revision: 0 },
    { ...binding, revision: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.throws(() => cipher.seal("synthetic-refresh", changed), MusicGrantCryptoError);
  assert.throws(() =>
    createMusicGrantCipher({ activeKey: { id: "test-key", key: randomBytes(31) } }),
  );
  assert.throws(() =>
    createMusicGrantCipher({ activeKey: { id: "bad key id", key: randomBytes(32) } }),
  );
  assert.throws(() => createMusicGrantCipher({ activeKey, previousKeys: [activeKey] }));
});
