// Ownership and cleanup for one synthetic LOCAL grant fixture; no database targets.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

export const IMAGE = "sha256:3540c0362c809df084ffac0ae69fe794515f9de92692f02178bcdce0ef0302ac";
const task = "studyroom-music-local-native";
function cli(args) {
  const env = { ...process.env };
  delete env.DOCKER_HOST;
  delete env.DOCKER_CONTEXT;
  return execFileSync("docker", args, {
    env,
    encoding: "utf8",
    timeout: 30000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
export function validateIdentity(identity) {
  assert.match(
    identity.marker,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.equal(identity.name, `grant-${identity.marker}`);
  assert.equal(identity.image, IMAGE);
  assert.equal(identity.task, task);
  assert.ok(["desktop-linux", "default", "colima"].includes(identity.context));
  assert.ok(identity.endpoint.startsWith("unix://"));
  assert.equal(
    JSON.parse(cli(["context", "inspect", identity.context]))[0].Endpoints.docker.Host,
    identity.endpoint,
  );
  assert.ok(
    !process.env.DOCKER_HOST || process.env.DOCKER_HOST === identity.endpoint,
    "remote DOCKER_HOST refused",
  );
  return identity;
}
export function createIdentity() {
  const context = cli(["context", "show"]);
  const endpoint = JSON.parse(cli(["context", "inspect", context]))[0].Endpoints.docker.Host;
  const marker = randomUUID();
  return validateIdentity({
    marker,
    name: `grant-${marker}`,
    image: IMAGE,
    task,
    context,
    endpoint,
  });
}
export function docker(identity, ...args) {
  validateIdentity(identity);
  return cli(["--context", identity.context, ...args]);
}
export function inspectOwned(identity) {
  const c = JSON.parse(docker(identity, "container", "inspect", identity.name))[0];
  assert.match(c.Id, /^[0-9a-f]{64}$/);
  assert.equal(c.Name, `/${identity.name}`);
  assert.equal(c.Image, identity.image);
  assert.equal(c.Config.Labels["avion.task"], identity.task);
  assert.equal(c.Config.Labels["avion.fixture"], identity.marker);
  return c;
}
export function cleanupOwned(identity) {
  let id;
  try {
    validateIdentity(identity);
    const ids = docker(
      identity,
      "container",
      "ls",
      "--all",
      "--quiet",
      "--no-trunc",
      "--filter",
      `name=^/${identity.name}$`,
    )
      .split(/\s+/)
      .filter(Boolean);
    if (ids.length === 0)
      return {
        removed: true,
        verified: true,
        name: identity.name,
        proof: "successful exact-name list empty",
      };
    assert.equal(ids.length, 1);
    const c = inspectOwned(identity);
    id = c.Id;
    assert.equal(ids[0], id);
    docker(identity, "container", "rm", "--force", id);
    assert.equal(
      docker(identity, "container", "ls", "--all", "--quiet", "--no-trunc", "--filter", `id=${id}`),
      "",
    );
    assert.equal(
      docker(
        identity,
        "container",
        "ls",
        "--all",
        "--quiet",
        "--no-trunc",
        "--filter",
        `name=^/${identity.name}$`,
      ),
      "",
    );
    return {
      removed: true,
      verified: true,
      id,
      name: identity.name,
      proof: "successful exact-ID and exact-name lists empty",
    };
  } catch (error) {
    return {
      removed: false,
      verified: false,
      id,
      name: identity.name,
      error: String(error),
      orphanHandle: { ...identity },
    };
  }
}
