/**
 * Compile nl-steam-bridge for the host platform and drop it, with the Steam
 * shared library it needs, into `bin/<platform-arch>/` for the plugin build to
 * pick up.
 *
 * Building needs no Valve partner account: `steamworks-sys` vendors the SDK
 * under its own `lib/steam/` and its build script falls back to that whenever
 * `STEAM_SDK_LOCATION` is unset. That SDK is also where the shared library
 * comes from (see findVendoredLib): it used to be read from OUT_DIR, where the
 * crate copied it up to 0.12, and relying on that copy broke the 0.5.0 release
 * on all three platforms.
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
 * uses there; `sdkLib` is where the SDK keeps the one for this target, below
 * `redistributable_bin/`.
 */
const HOSTS = {
    win32: {
        platformKey: "windows-x64",
        targets: ["x86_64-pc-windows-msvc"],
        binary: "nl-steam-bridge.exe",
        libs: ["steam_api64.dll"],
        // The crate keeps the DLL directly in redistributable_bin/, and holds
        // steam_api.lib only for 32-bit - see makeImportLibrary.
        sdkLib: "steam_api64.dll",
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

/**
 * Windows only: the import library steamworks-sys links against.
 *
 * Its build.rs links `steam_api`, and the SDK it vendors carries
 * `steam_api.lib` only for 32-bit; 64-bit has the DLL and no import library,
 * which is why 0.3 released and 0.5 did not. Written from the DLL that ships,
 * so its exports are exactly that DLL's, and into the SDK so the crate's own
 * link directory finds it.
 */
function makeImportLibrary(sdkLibPath) {
    const sdk = path.dirname(sdkLibPath);
    const dll = sdkLibPath.replace(/\.lib$/i, "64.dll");
    if (!fs.existsSync(dll)) {
        throw new Error(`No ${path.basename(dll)} beside ${sdk}.`);
    }
    const libTool = vsFind("lib.exe");
    const dumpbin = path.join(path.dirname(libTool), "dumpbin.exe");
    const exports = execFileSync(dumpbin, ["/exports", dll], { encoding: "utf-8" })
        .split(/\r?\n/)
        .slice(19)
        .map(line => line.trim().split(/\s+/)[3])
        .filter(name => Boolean(name) && !name.startsWith("["));
    if (exports.length === 0) {
        throw new Error(`dumpbin listed no exports in ${dll}.`);
    }
    const def = path.join(sidecarDir, "target", "steam_api64.def");
    fs.writeFileSync(def, `LIBRARY steam_api64.dll\nEXPORTS\n${exports.join("\n")}\n`);
    console.log(`> lib /def (${exports.length} exports)`);
    execFileSync(libTool, ["/def:" + def, "/machine:x64", "/out:" + path.join(sdk, "steam_api.lib")], { stdio: "inherit" });
    fs.rmSync(def);
}

/** One tool from the Visual Studio C++ toolset, asked of vswhere. */
function vsFind(tool) {
    const vswhere = path.join(
        process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
        "Microsoft Visual Studio", "Installer", "vswhere.exe",
    );
    const found = execFileSync(vswhere, [
        "-latest", "-products", "*",
        "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
        "-find", `VC/Tools/MSVC/*/bin/Hostx64/x64/${tool}`,
    ], { encoding: "utf-8" }).trim().split(/\r?\n/)[0];
    if (!found) {
        throw new Error(`No ${tool} from Visual Studio; install the C++ build tools workload.`);
    }
    return found;
}


/**
 * The Steam SDK library the binary was linked against: the copy steamworks-sys
 * vendored in its crate, which it uses when STEAM_SDK_LOCATION is unset - the
 * case this build runs in.
 *
 * The crate directory is searched for rather than named after the pinned
 * version: `cargo fetch` unpacks it there without its version suffix, so a
 * name-built path works only on a machine that has built once already.
 *
 * Not OUT_DIR. An older steamworks-sys copied the library there and 0.13
 * stopped, so depending on that convenience broke the 0.5.0 release on all
 * three platforms; the crate always carries the library.
 */
const NOT_FOUND = Symbol("steam sdk library not found");

function findVendoredLib() {
    if (process.env.STEAM_SDK_LOCATION) {
        return path.join(process.env.STEAM_SDK_LOCATION, "redistributable_bin", host.sdkLib);
    }
    const cargoHome = process.env.CARGO_HOME ?? path.join(process.env.HOME ?? "", ".cargo");
    const registryRoot = path.join(cargoHome, "registry", "src");
    if (!fs.existsSync(registryRoot)) {
        return NOT_FOUND;
    }
    for (const registry of fs.readdirSync(registryRoot)) {
        for (const crate of fs.readdirSync(path.join(registryRoot, registry))) {
            const candidate = path.join(
                registryRoot, registry, crate,
                "lib", "steam", "redistributable_bin", host.sdkLib,
            );
            if (crate.startsWith("steamworks-sys-") && fs.existsSync(candidate)) {
                return candidate;
            }
        }
    }
    return NOT_FOUND;
}

/** The SDK library inside the steamworks-sys crate downloaded as a .crate, unpacked here. */
function sdkLibFromCrate() {
    const home = process.env.CARGO_HOME ?? path.join(process.env.HOME ?? process.env.USERPROFILE ?? "", ".cargo");
    const cache = path.join(home, "registry", "cache");
    if (!fs.existsSync(cache)) {
        return NOT_FOUND;
    }
    for (const registry of fs.readdirSync(cache)) {
        const dir = path.join(cache, registry);
        if (!fs.statSync(dir).isDirectory()) {
            continue;
        }
        for (const file of fs.readdirSync(dir)) {
            if (!file.startsWith("steamworks-sys-") || !file.endsWith(".crate")) {
                continue;
            }
            const root = path.join(sidecarDir, "target", "steam-sdk");
            fs.rmSync(root, { recursive: true, force: true });
            fs.mkdirSync(root, { recursive: true });
            const tar = process.platform === "win32"
                ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
                : "tar";
            console.log(`> tar -xzf ${file}`);
            execFileSync(tar, ["-xzf", path.join(dir, file), "-C", root], { stdio: "inherit" });
            const lib = path.join(root, file.slice(0, -".crate".length), "lib", "steam", "redistributable_bin", host.sdkLib);
            return fs.existsSync(lib) ? lib : NOT_FOUND;
        }
    }
    return NOT_FOUND;
}

const env = host.rustflags ? { RUSTFLAGS: host.rustflags } : {};

if (process.platform === "win32") {
    // See makeImportLibrary: steamworks-sys links steam_api.lib, and the SDK
    // only carries that for 32-bit. Its build script has to run again after the
    // import library is written, so both of its caches go in a fresh target.
    // Not `cargo clean -p`: on a cold cache that pulls the index down again
    // before there is anything to clean.
    for (const target of host.targets) {
        fs.rmSync(path.join(sidecarDir, "target", target, profile, "build"), { recursive: true, force: true });
    }
    let sdkLib = findVendoredLib();
    if (sdkLib === NOT_FOUND) {
        // A fresh runner has no crates yet, and the SDK travels inside one.
        console.log("> cargo fetch (the Steam SDK arrives with steamworks-sys)");
        execFileSync("cargo", ["fetch", "--target", host.targets[0]], { cwd: sidecarDir, stdio: "inherit" });
        sdkLib = findVendoredLib();
        if (sdkLib === NOT_FOUND) {
            // cargo fetch downloads the crate but does not unpack it, and the
            // library only exists inside the crate, so it is unpacked here.
            sdkLib = sdkLibFromCrate();
        }
    }
    if (sdkLib === NOT_FOUND) {
        console.error("The Steam SDK is not in the cargo registry, even after `cargo fetch`.");
        process.exit(1);
    }
    makeImportLibrary(sdkLib);
}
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

const vendored = findVendoredLib();
if (vendored === NOT_FOUND || !fs.existsSync(vendored)) {
    console.error(
        `Built the binary but could not find ${host.libs.join(" or ")} in the Steam SDK.\n` +
        `Looked in the steamworks-sys crate's lib/steam/redistributable_bin/${host.sdkLib} under the cargo registry.\n` +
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
