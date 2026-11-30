import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, version } from "esbuild";

const [mlsCheckout, hpkeCheckout] = process.argv.slice(2);
if (!mlsCheckout || !hpkeCheckout || version !== "0.28.2") {
  throw new Error("Usage with esbuild 0.28.2: node tools/build-mls-vendor.mjs <ts-mls checkout> <hpke-js checkout>");
}

const nodeModules = fileURLToPath(new URL("../node_modules/", import.meta.url));
const vendor = fileURLToPath(new URL("../vendor/", import.meta.url));
const staging = await mkdtemp(join(tmpdir(), "face-to-face-mls-"));

function run(command, args, options) {
  const result = spawnSync(command, args, { ...options, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command}: ${result.stderr}`);
  return result.stdout;
}

// Apply a patch only where it matches exactly. Fuzz is disabled, and a fuzz,
// offset or reversal report fails the build, so a hunk that no longer matches
// at its recorded line stops the build. This checks context and line numbers,
// not which function a hunk lands in: review the patched files after any
// upstream update. Apple's patch reports offsets only with --verbose. Without
// -f, Apple's patch answers yes to "Reversed (or previously applied) patch
// detected! Assume -R?", reverses the patch and exits 0. With -f it fails.
// An empty patch would apply nothing and exit 0, so a hunk is required.
function applyPatch(name, cwd) {
  if (!/^@@ /m.test(readFileSync(join(vendor, name), "utf8"))) {
    throw new Error(`${name} contains no hunks`);
  }
  const result = spawnSync("patch", ["-p1", "-f", "--verbose", "--fuzz=0", "-i", join(vendor, name)],
    { cwd, encoding: "utf8", input: "", maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  if (result.status !== 0 || /fuzz|offset|revers|previously applied/i.test(output)) {
    throw new Error(`${name} does not apply exactly:\n${output}`);
  }
}

async function stage(checkout, commit, directory, paths) {
  const destination = join(staging, directory);
  await mkdir(destination);
  const tar = run("git", ["-C", resolve(checkout), "archive", commit, ...paths]);
  run("tar", ["-xf", "-", "-C", destination], { input: tar });
  // Upstream TypeScript uses native ES modules.
  await writeFile(join(destination, "package.json"), '{"type":"module"}\n');
}

try {
  await stage(mlsCheckout, "ddff62aa15d3064fff5d77dda35b3cdf2970870d", "ts-mls", ["src"]);
  await stage(hpkeCheckout, "a5720a2a0b7b2eee081cf14683262c2d4d8b949d", "hpke", [
    "packages/core/mod.ts", "packages/core/src", "packages/common/mod.ts", "packages/common/src",
    "packages/ml-kem/mod.ts", "packages/ml-kem/src",
  ]);
  applyPatch("ts-mls-profile.patch", join(staging, "ts-mls"));

  applyPatch("ts-mls-post-quantum.patch", join(staging, "ts-mls"));
  applyPatch("ts-mls-buffer-cleanup.patch", join(staging, "ts-mls"));
  applyPatch("hpke-ml-kem-key-cleanup.patch", join(staging, "hpke"));
  applyPatch("hpke-x25519-webkit.patch", join(staging, "hpke"));

  await Promise.all(["@noble", "mlkem"].map(dependency =>
    cp(join(nodeModules, dependency), join(staging, "node_modules", dependency), { recursive: true })));

  const mlkem = join(staging, "node_modules", "mlkem");
  const mlkemPackage = JSON.parse(await readFile(join(mlkem, "package.json"), "utf8"));
  if (mlkemPackage.version !== "3.0.0") {
    throw new Error("The ML-KEM cleanup patch requires mlkem 3.0.0");
  }
  applyPatch("mlkem-3.0.0-buffer-cleanup.patch", mlkem);

  await writeFile(join(staging, "entry.ts"), `export { createGroup, joinGroupWithExtensions } from "./ts-mls/src/clientState.ts";
export { createCommit } from "./ts-mls/src/createCommit.ts";
export { createApplicationMessage } from "./ts-mls/src/createMessage.ts";
export { defaultClientConfig } from "./ts-mls/src/clientConfig.ts";
export { getCiphersuiteFromName } from "./ts-mls/src/crypto/ciphersuite.ts";
export { getCiphersuiteImpl } from "./ts-mls/src/crypto/getCiphersuiteImpl.ts";
export { generateKeyPackage, makeKeyPackageRef, verifyKeyPackage } from "./ts-mls/src/keyPackage.ts";
export { verifyLeafNodeSignatureKeyPackage } from "./ts-mls/src/leafNode.ts";
export { emptyPskIndex } from "./ts-mls/src/pskIndex.ts";
export { decodeMlsMessage, encodeMlsMessage } from "./ts-mls/src/message.ts";
export { unprotectPrivateMessage } from "./ts-mls/src/messageProtection.ts";
export { UnavailableGenerationError } from "./ts-mls/src/mlsError.ts";
`);

  await writeFile(join(staging, "verify.ts"),
    'export { verifyMlDsa65 } from "./ts-mls/src/crypto/implementation/default/mlDsa65.ts";\n');

  const bundleOptions = {
    absWorkingDir: staging,
    target: "es2022",
    platform: "browser",
    format: "esm",
    bundle: true,
    legalComments: "inline",
    alias: {
      "@hpke/core": "./hpke/packages/core/mod.ts",
      "@hpke/common": "./hpke/packages/common/mod.ts",
      "@f2f/hpke-ml-kem": "./hpke/packages/ml-kem/mod.ts",
      "@dajiaji/mlkem": "mlkem",
    },
    plugins: [{
      name: "webcrypto-only",
      setup(build) {
        const excluded = /^(?:(?:node:)?crypto$|@hpke\/(?:chacha20poly1305|dhkem-x448|ml-kem|hybridkem-x-wing)$)/;
        build.onResolve({ filter: excluded }, args => ({ path: args.path, namespace: "unsupported" }));
        build.onResolve({ filter: /^@noble\/(?:ciphers\/|curves\/|post-quantum\/)/ }, args =>
          args.kind === "dynamic-import" ? { path: args.path, namespace: "unsupported" } : undefined);
        build.onLoad({ filter: /.*/, namespace: "unsupported" }, () => ({
          contents: 'throw new Error("This build requires browser Web Crypto and enables MLS suites 0x0001 and 0x0021");',
          loader: "js",
        }));
      },
    }],
  };
  await build({
    ...bundleOptions,
    entryPoints: ["entry.ts"],
    outfile: join(vendor, "ts-mls-1.6.4.mjs"),
  });
  await build({
    ...bundleOptions,
    entryPoints: ["verify.ts"],
    outfile: join(vendor, "ml-dsa65.mjs"),
  });
} finally {
  await rm(staging, { recursive: true, force: true });
}
