/**
 * Compile nl-steam-bridge for the host platform and drop it, with the Steam
 * shared library it needs, into `bin/<platform-arch>/` for the plugin build to
 * pick up.
 *
 * Building needs no Valve partner account: `steamworks-sys` vendors the SDK
 * under its own `lib/steam/` and its build script falls back to that whenever
 * `STEAM_SDK_LOCATION` is unset. It used to copy the right shared library for
 * the target into OUT_DIR as well, and this script took it from there; 0.13
 * stopped doing that (its build.rs only warns, then links against the SDK by
 * name). A convenience copy is not something to depend on, so the library is
 * taken from the SDK itself — see findVendoredLib — and the build no longer
 * cares which steamworks-sys is resolved.
 *
 * Host platform only, deliberately. A Windows host cannot set the executable bit
 * on a macOS or Linux artifact (NTFS has none) and would package something no
 * player can run; Studio's build preflight refuses those combinations for the
 * same reason. Each platform is built on its own runner — see
 * .github/workflows/release.yml.
 *
 * Usage: node sidecar/build.mjs [--debug]
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sidecarDir = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.dirname(sidecarDir);
const debug = process.argv.includes("--debug");
const profile = debug ? "debug" : "release";

/**
 * What each host produces. `libs` are the shared-library names the Steam SDK
 * uses there; the first one found in OUT_DIR is the one that ships.
 */
const HOSTS = {
    win32: {
        platformKey: "windows-x64",
        targets: ["x86_64-pc-windows-msvc"],
        binary: "nl-steam-bridge.exe",
        libs: ["steam_api64.dll"],
        // Where the SDK keeps it, below redistributable_bin/.
        sdkLib: "win64/steam_api64.dll",
        // Windows searches the executable's own directory first, so the DLL
        // beside it is found with no link-time help.
        rustflags: null,
    },
    linux: {
        platformKey: "linux-x64",
        targets: ["x86_64-unknown-linux-gnu"],
        binary: "nl-steam-bridge",
        libs: ["libsteam_api.so"],
        sdkLib: "linux64/libsteam_api.so",
        // Without an $ORIGIN rpath the binary loads on the build machine (where
        // the SDK sits on the library path) and fails on every player's.
        rustflags: "-C link-arg=-Wl,-rpath,$ORIGIN",
    },
    darwin: {
        platformKey: "macos-universal",
        targets: ["aarch64-apple-darwin", "x86_64-apple-darwin"],
        binary: "nl-steam-bridge",
        libs: ["libsteam_api.dylib"],
        sdkLib: "osx/libsteam_api.dylib",
        rustflags: "-C link-arg=-Wl,-rpath,@executable_path",
    },
};

const host = HOSTS[process.platform];
if (!host) {
    console.error(`No sidecar build is defined for ${process.platform}.`);
    process.exit(1);
}

function cargo(args, extraEnv = {}) {
    console.log(`> cargo ${args.join(" ")}`);
    // No `shell: true`: cargo is a real executable on every platform (not a .cmd
    // shim), so Node resolves it directly — and a shell would concatenate these
    // arguments instead of passing them.
    execFileSync("cargo", args, {
        cwd: sidecarDir,
        stdio: "inherit",
        env: { ...process.env, ...extraEnv },
    });
}

const env = host.rustflags ? { RUSTFLAGS: host.rustflags } : {};
for (const target of host.targets) {
    cargo(["build", ...(debug ? [] : ["--release"]), "--target", target], env);
}

/** Where cargo put the binary for one target triple. */
function builtBinary(target) {
    return path.join(sidecarDir, "target", target, profile, host.binary);
}

const outDir = path.join(pluginDir, "bin", host.platformKey);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const outBinary = path.join(outDir, host.binary);

if (host.targets.length > 1) {
    // macOS: two slices fused into one image, so a single package serves both
    // Apple silicon and Intel.
    console.log("> lipo -create");
    execFileSync("lipo", ["-create", "-output", outBinary, ...host.targets.map(builtBinary)], { stdio: "inherit" });
} else {
    fs.copyFileSync(builtBinary(host.targets[0]), outBinary);
}
// Cargo's output is already executable; copying preserves that on POSIX, but
// lipo's output and any future path may not, so say so explicitly.
if (process.platform !== "win32") {
    fs.chmodSync(outBinary, 0o755);
}

/**
 * The steamworks-sys version Cargo.lock pins: its crate directory in the cargo
 * registry is named after it, registry hash and all.
 */
function pinnedSysVersion() {
    const lock = fs.readFileSync(path.join(sidecarDir, "Cargo.lock"), "utf-8");
    const block = lock.split("[[package]]").find(entry => /^name = "steamworks-sys"$/m.test(entry));
    const version = block?.match(/^version = "([^"]+)"$/m)?.[1];
    if (!version) {
        throw new Error("Cargo.lock has no steamworks-sys package; cannot locate the vendored Steam SDK.");
    }
    return version;
}

/**
 * The Steam SDK library the binary was linked against: the copy steamworks-sys
 * vendored in its crate, which it uses when STEAM_SDK_LOCATION is unset - the
 * case this build runs in.
 *
 * Not OUT_DIR. An older steamworks-sys copied the library there and 0.13
 * stopped, so depending on that convenience broke the 0.5.0 release on all
 * three platforms; the crate always carries the library.
 */
function findVendoredLib() {
    if (process.env.STEAM_SDK_LOCATION) {
        return path.join(process.env.STEAM_SDK_LOCATION, "redistributable_bin", host.sdkLib);
    }
    const version = pinnedSysVersion();
    const cargoHome = process.env.CARGO_HOME ?? path.join(process.env.HOME ?? "", ".cargo");
    const registryRoot = path.join(cargoHome, "registry", "src");
    if (!fs.existsSync(registryRoot)) {
        return null;
    }
    for (const registry of fs.readdirSync(registryRoot)) {
        const candidate = path.join(
            registryRoot, registry, `steamworks-sys-${version}`,
            "lib", "steam", "redistributable_bin", host.sdkLib,
        );
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }
    return null;
}

const vendored = findVendoredLib();
if (!vendored) {
    console.error(
        `Built the binary but could not find ${host.libs.join(" or ")} in the Steam SDK.\n` +
        `Looked in steamworks-sys-${pinnedSysVersion()}/lib/steam/redistributable_bin/${host.sdkLib} of the cargo registry.\n` +
        "Without it the sidecar cannot load Steam on a player's machine.",
    );
    process.exit(1);
}
fs.copyFileSync(vendored, path.join(outDir, path.basename(vendored)));

console.log("");
console.log(`sidecar -> bin/${host.platformKey}/`);
for (const file of fs.readdirSync(outDir)) {
    const bytes = fs.readFileSync(path.join(outDir, file));
    const digest = crypto.createHash("sha256").update(bytes).digest("hex");
    console.log(`  ${file}  ${bytes.length} bytes  ${digest}`);
}
console.log("");
console.log("Now run `yarn build` — it copies these into dist/ and writes their digests into the manifest.");
