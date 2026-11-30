import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";

const [mode, ...extra] = process.argv.slice(2);
assert.ok((mode === undefined || mode === "--pq") && extra.length === 0,
  "Usage: node tools/openmls-interop/run.mjs [--pq]");
const postQuantum = mode === "--pq";
const openMlsRevision = "b792393d8a710632c42cce2a6462d99cac48363c";
// Name the classical version from the exact pin, so the label cannot go stale.
const pinnedOpenMls = /^openmls = "=([^"]+)"$/m.exec(
  await readFile(new URL("./Cargo.toml", import.meta.url), "utf8"));
assert.ok(pinnedOpenMls, "Cargo.toml must pin openmls exactly");
const openMlsLabel = postQuantum ? `OpenMLS ${openMlsRevision} (0x0021 code point)` : `OpenMLS ${pinnedOpenMls[1]}`;
const run = promisify(execFile);

async function preparePostQuantumCommand(directory) {
  const options = { cwd: directory };
  await run("git", ["init", "--quiet"], options);
  await run("git", ["fetch", "--quiet", "--depth=1", "--no-tags",
    "https://github.com/openmls/openmls.git", openMlsRevision], options);
  await run("git", ["checkout", "--quiet", "--detach", "FETCH_HEAD"], options);
  assert.equal((await run("git", ["rev-parse", "HEAD"], options)).stdout.trim(), openMlsRevision);

  // OpenMLS uses 0x0051 for this algorithm tuple at the pinned revision.
  // Align only its serialized ciphersuite enum and parser with draft -08.
  const types = join(directory, "traits", "src", "types.rs");
  let source = await readFile(types, "utf8");
  for (const mapping of [
    "MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65 = 0x0051,",
    "0x0051 => Self::MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65,",
  ]) {
    assert.equal(source.split(mapping).length, 2);
    source = source.replace(mapping, mapping.replace("0x0051", "0x0021"));
  }
  await writeFile(types, source);
  await copyFile(new URL("./src/main.rs", import.meta.url),
    join(directory, "openmls", "examples", "face_to_face_text.rs"));
  return ["run", "--quiet", "--locked", "--package", "openmls", "--example", "face_to_face_text",
    "--features", "draft-ietf-mls-pq-ciphersuites", "--", "--pq"];
}

const engineUrl = new URL("../../src/mls-engine.js", import.meta.url);
const engineImports = ["../vendor/ts-mls-1.6.4.mjs", "./group-wire.js"];
const stateHook = "const { groupId: groupBytes, epoch, confirmedTranscriptHash } = state.groupContext;";
const source = await readFile(engineUrl, "utf8");
let resolvedSource = source;
for (const specifier of engineImports) {
  assert.equal(source.split(specifier).length, 2);
  resolvedSource = resolvedSource.replace(specifier, new URL(specifier, engineUrl).href);
}
assert.equal(source.split(stateHook).length, 2);

// Capture only the synthetic sender's authenticator in this isolated test import.
// The source file, MLS state transitions, and production API are unchanged.
const instrumentedSource = "export let senderAuthenticator;\n" + resolvedSource
  .replace(stateHook, stateHook + "\nif (ownRole === 0) senderAuthenticator = state.keySchedule.epochAuthenticator.slice();");
const engine = await import("data:text/javascript;base64," + Buffer.from(instrumentedSource).toString("base64"));
const groupId = randomBytes(16).toString("base64url");
const manifest = fileURLToPath(new URL("./Cargo.toml", import.meta.url));
const checkout = postQuantum ? await mkdtemp(join(tmpdir(), "face-to-face-text-openmls-")) : undefined;
let sender;
let openMls;
let exit;
let group;
try {
  const args = postQuantum ? await preparePostQuantumCommand(checkout) : [
    "run", "--quiet", "--locked", "--manifest-path", manifest,
  ];
  sender = await engine.generateMember(0, { postQuantum });
  openMls = spawn("cargo", args, { cwd: checkout, stdio: ["pipe", "pipe", "inherit"] });
  let spawnError;
  openMls.once("error", error => { spawnError = error; });
  exit = new Promise(resolve => openMls.once("close", (code, signal) => resolve([code, signal])));
  const lines = createInterface({ input: openMls.stdout })[Symbol.asyncIterator]();
  const roster = [sender];
  for (const role of [1, 2]) {
    const result = await lines.next();
    if (spawnError) throw spawnError;
    assert.equal(result.done, false, `OpenMLS did not generate a KeyPackage for seat ${role}`);
    const fields = result.value.split(" ");
    assert.equal(fields.length, 3);
    assert.ok(fields.every(field => /^(?:[a-f\d]{2})+$/u.test(field)));
    const [signingKey, keyPackage, keyPackageRef] = fields.map(field => Buffer.from(field, "hex").toString("base64url"));
    roster.push({ role, signingKey, keyPackage, keyPackageRef });
  }
  const created = await engine.createGroup(groupId, sender, roster, { postQuantum });
  group = created.group;
  assert.equal(group.groupId, groupId);
  assert.equal(group.epoch, "1");
  const wire = await group.encrypt(Buffer.from("synthetic outbound MLS interoperability message"));
  const hex = value => Buffer.from(value, "base64url").toString("hex");
  openMls.stdin.end(`${hex(created.welcome)}\n${hex(wire)}\n`);
  assert.equal(engine.senderAuthenticator?.length, postQuantum ? 48 : 32);
  const expected = `${hex(groupId)} ${group.epoch} ${Buffer.from(engine.senderAuthenticator).toString("hex")}`;
  for (const role of [1, 2]) {
    const result = await lines.next();
    assert.equal(result.done, false, `OpenMLS seat ${role} did not return its epoch authenticator`);
    const [id, epoch, authenticator, reply] = result.value.split(" ");
    assert.ok(`${id} ${epoch} ${authenticator}` === expected,
      `OpenMLS seat ${role} did not match the candidate sender epoch`);
    assert.match(reply, /^(?:[a-f\d]{2})+$/u);
    const received = await group.decrypt(Buffer.from(reply, "hex").toString("base64url"));
    assert.equal(received.role, role);
    assert.equal(new TextDecoder().decode(received.plaintext), `synthetic response from seat ${role}`);
  }
  assert.equal((await lines.next()).done, true);
  assert.deepEqual(await exit, [0, null]);
  console.log(`${openMlsLabel} joined both recipients, matched the sender's epoch authenticator, and exchanged application messages with the candidate sender.`);
} finally {
  openMls?.kill();
  group?.destroy();
  sender?.destroy();
  engine.senderAuthenticator?.fill(0);
  await exit;
  if (checkout) await rm(checkout, { recursive: true, force: true });
}
