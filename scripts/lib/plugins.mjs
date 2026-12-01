/**
 * Shared helpers for the plugin registry tooling.
 *
 * Deliberately dependency-free so the repository root needs no install step:
 * `node scripts/<name>.mjs` works on a fresh clone.
 *
 * `validatePluginManifest` below is a port of Studio's authoritative validator
 * at src/shared/utils/pluginManifest.ts. If that file changes, this one must be
 * updated to match, otherwise CI will accept manifests Studio rejects at install.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    pluginIconExtension,
    pluginIconExtensionList,
    validatePluginIconBytes,
} from "./image.mjs";

export const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
export const pluginsDir = path.join(repoRoot, "plugins");
export const templateDir = path.join(repoRoot, "template");
export const indexPath = path.join(repoRoot, "index.json");

export const REPOSITORY_URL = "https://github.com/NarraLeaf/Official-Plugins";
/** Where the same repository serves raw file bytes. Must stay in step with REPOSITORY_URL. */
export const RAW_CONTENT_URL = "https://raw.githubusercontent.com/NarraLeaf/Official-Plugins";
export const INDEX_FORMAT_VERSION = 1;

/** Studio only understands manifestVersion 2. v1 is hard-rejected at install. */
export const PLUGIN_MANIFEST_VERSION = 2;
export const PLUGIN_ENTRY_TARGETS = ["studio", "runtime"];
/**
 * Contribution kinds whose value is an array of `<pluginId>.`-prefixed strings. `reservedSaveIds`
 * names save ids the plugin keeps for itself, which Studio leaves out of the player's save list.
 */
export const PLUGIN_CONTRIBUTES_TYPE_KEYS = ["blueprintNodes", "widgets", "runtimeData", "tests", "reservedSaveIds"];
/** Every recognized contributes key, including the object-shaped ones. */
export const PLUGIN_CONTRIBUTES_KEYS = [
    ...PLUGIN_CONTRIBUTES_TYPE_KEYS,
    "locales",
    "runtimeCapabilities",
    "sidecars",
    "buildDependencies",
    "buildConfig",
    "externalLinks",
    "network",
    "widgetText",
    "structs",
    "agentTools",
    "agentGuide",
];

/**
 * The field types a contributed struct may use: the ones a list's rows understand. Studio's
 * `UI_STRUCT_FIELD_TYPES` in src/shared/types/ui-editor/struct.ts.
 */
export const PLUGIN_STRUCT_FIELD_TYPES = ["string", "number", "boolean", "image", "color", "json"];

/**
 * A plugin agent tool's own name, and what an MCP client will take as the advertised one.
 *
 * Port of Studio's `AGENT_PLUGIN_TOOL_NAME_PATTERN` / `AGENT_MCP_TOOL_NAME_PATTERN` in
 * `src/shared/agent/pluginTools.ts`. The advertised name is the plugin id and the tool part with
 * every `.` and `-` turned into `_`, joined by `__` — dots are what some model APIs silently drop a
 * whole tool for, which is the only reason the mapping exists.
 */
const AGENT_PLUGIN_TOOL_NAME_PATTERN = /^[a-z0-9_.-]+$/;
const AGENT_MCP_TOOL_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const AGENT_PLUGIN_TOOL_SEPARATOR = "__";
/** Studio's own calls are named `__something`; a plugin may not land on one. */
const AGENT_INTERNAL_TOOL_PREFIX = "__";

/**
 * Schemes no declaration may name, whatever it says. Studio refuses these in
 * `EXTERNAL_LINK_PATTERN_DENIED_SCHEMES`, so a manifest carrying one fails to
 * install and is caught here instead.
 *
 * The first three are not addresses at all - they are script and inline content,
 * and handing one to the platform opener is how "open a link" becomes "run this".
 * `file:` is an address, and that is the point: the opener runs the file's
 * registered handler, which for an executable is the same thing.
 */
export const EXTERNAL_LINK_PATTERN_DENIED_SCHEMES = [
    "javascript:",
    "data:",
    "vbscript:",
    "file:",
];

/**
 * Schemes a `contributes.network` pattern may name. Studio's `NETWORK_ALLOWLIST_SCHEMES` in
 * src/shared/types/networkAllowlist.ts: the Fetch node reaches no others, so neither does a
 * declaration of where a plugin fetches from.
 */
export const NETWORK_PATTERN_SCHEMES = ["http:", "https:"];

/** How a build config value is typed. `secret` is stored on the author's machine, not in the project. */
export const PLUGIN_BUILD_CONFIG_TYPES = ["text", "secret"];
/** Which builds share one build config value. */
export const PLUGIN_BUILD_CONFIG_SCOPES = ["global", "variant", "platform", "variant-platform"];
/**
 * Every platform a build can target. Wider than BINARY_PLATFORMS below, which is
 * about binaries a plugin ships: a build config field is a value the author
 * types, so it applies to the web and mobile targets too.
 */
export const BUILD_CONFIG_PLATFORMS = ["windows", "macos", "linux", "web", "android", "ios"];

/**
 * Capability domains a plugin's `runtime` entry may declare. Closed list: an
 * unknown capability fails validation rather than being ignored, so a typo can
 * never read as "asked for nothing".
 */
export const PLUGIN_RUNTIME_CAPABILITIES = [
    "store",
    "events",
    "state.read",
    "state.write",
    "saves.read",
    "saves.write",
    "ui.overlay",
    "assets",
    "locale",
    "menu",
    "story.compile",
    "diagnostics",
    "process.memory",
];

/**
 * Permission kinds Studio *derives* from `contributes`. Writing one by hand is a
 * second source of truth for the same capability, which is how an install prompt
 * and a plugin's real reach drift apart — so it is rejected, not merged.
 */
export const PLUGIN_DERIVED_PERMISSION_KINDS = ["runtime", "sidecar", "buildDependency", "externalLink", "agentTools"];

/** Desktop only: web has no process to spawn and the mobile shells are WebViews. */
const BINARY_PLATFORMS = ["windows", "macos", "linux"];
const BINARY_ARCHS = ["x64", "arm64", "universal"];

/**
 * The one transport Studio accepts. Its validator refuses every other value at install, so this
 * port refuses them too: a manifest this check passed and Studio refused is a published plugin
 * nobody can install, which is how narraleaf.steam-achievements 0.2.0 shipped - it said `jsonl`, a
 * spelling only this port had learned.
 */
const SIDECAR_TRANSPORTS = ["stdio-jsonl"];

const SIDECAR_DEFAULTS = {
    kind: "executable",
    transport: "stdio-jsonl",
    autostart: "onGameStart",
    startupTimeoutMs: 5000,
    shutdownTimeoutMs: 3000,
    restart: { maxRetries: 3, backoffMs: 1000 },
};

const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
/** `dep:<buildDependencyId>/<path>` — an include served by a build dependency. */
const DEP_INCLUDE_PREFIX = "dep:";

const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
/** BCP-47-ish locale code: primary subtag plus optional hyphen-joined subtags. */
const LOCALE_CODE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/;

/** `<platform>-<arch>`, e.g. `windows-x64`. `universal` is macOS-only. */
export function isPluginBinaryPlatformKey(value) {
    const separator = typeof value === "string" ? value.lastIndexOf("-") : -1;
    if (separator <= 0) {
        return false;
    }
    const platform = value.slice(0, separator);
    const arch = value.slice(separator + 1);
    if (!BINARY_PLATFORMS.includes(platform) || !BINARY_ARCHS.includes(arch)) {
        return false;
    }
    return arch !== "universal" || platform === "macos";
}

/**
 * Registry-level categories. Kept small on purpose: a long tail of one-off
 * categories makes the future in-Studio browser worse, not better.
 */
export const PLUGIN_CATEGORIES = [
    "blueprint",
    "ui",
    "assets",
    "story",
    "workflow",
    "integration",
    "theme",
    "other",
];

export function readJson(filePath) {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
}

export function writeJson(filePath, value) {
    fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
}

/** Directory names under plugins/, sorted. Each must equal its plugin id. */
export function listPluginDirs() {
    if (!fs.existsSync(pluginsDir)) {
        return [];
    }
    return fs.readdirSync(pluginsDir, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && !entry.name.startsWith("."))
        .map(entry => entry.name)
        .sort();
}

export function pluginDir(id) {
    return path.join(pluginsDir, id);
}

/** `narraleaf.quick-save@1.2.0` — the tag that triggers a release build. */
export function releaseTag(id, version) {
    return `${id}@${version}`;
}

/** `narraleaf.quick-save-1.2.0.zip` — the asset name published to that release. */
export function releaseAssetName(id, version) {
    return `${id}-${version}.zip`;
}

/**
 * Deterministic from (id, version) alone, which is why index.json can be
 * generated and reviewed in the same PR that bumps a version — before the tag
 * is pushed and the release exists.
 */
export function releaseDownloadUrl(id, version) {
    return `${REPOSITORY_URL}/releases/download/${encodeURIComponent(releaseTag(id, version))}/${releaseAssetName(id, version)}`;
}

export function releasePageUrl(id, version) {
    return `${REPOSITORY_URL}/releases/tag/${encodeURIComponent(releaseTag(id, version))}`;
}

/**
 * Where the store fetches a plugin's thumbnail: the icon file as it stood at
 * the release tag.
 *
 * Pinned to the tag rather than to a branch for the same reason the download
 * URL is — an index entry describes one immutable version, so the picture it
 * carries should not change under it when the plugin's next version lands. Like
 * the download URL this is deterministic from (id, version) and therefore
 * reviewable in the PR that bumps the version, before the tag exists.
 */
export function iconUrl(id, version, icon) {
    const relative = icon.split(/[\\/]+/).map(encodeURIComponent).join("/");
    return `${RAW_CONTENT_URL}/${encodeURIComponent(releaseTag(id, version))}/plugins/${id}/${relative}`;
}

/** Split `<plugin-id>@<version>` back apart. Returns null when malformed. */
export function parseReleaseTag(tag) {
    const at = tag.lastIndexOf("@");
    if (at <= 0 || at === tag.length - 1) {
        return null;
    }
    const id = tag.slice(0, at);
    const version = tag.slice(at + 1);
    if (!PLUGIN_ID_PATTERN.test(id) || !VERSION_PATTERN.test(version)) {
        return null;
    }
    return { id, version };
}

export function isValidPluginId(id) {
    return typeof id === "string" && PLUGIN_ID_PATTERN.test(id);
}

export function isValidVersion(version) {
    return typeof version === "string" && VERSION_PATTERN.test(version);
}

function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record, key) {
    const value = record[key];
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Mirrors Studio's isSafeRelativeEntry: no absolute paths, no traversal. */
export function isSafeRelativeEntry(entry) {
    if (!entry || entry.startsWith("/") || entry.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(entry)) {
        return false;
    }
    if (entry.includes("\0") || entry.includes("?") || entry.includes("#")) {
        return false;
    }
    const segments = entry.split(/[\\/]+/).filter(Boolean);
    return segments.length > 0 && segments.every(segment => segment !== "." && segment !== "..");
}

/** Returns the number of declared capabilities; pushes any problems onto `errors`. */
function validateRuntimeCapabilities(value, errors) {
    if (value === undefined) {
        return 0;
    }
    if (!Array.isArray(value)) {
        errors.push("contributes.runtimeCapabilities must be an array of capability strings");
        return 0;
    }
    for (const item of value) {
        const capability = typeof item === "string" ? item.trim() : "";
        if (!capability) {
            errors.push("contributes.runtimeCapabilities entries must be non-empty strings");
            continue;
        }
        if (!PLUGIN_RUNTIME_CAPABILITIES.includes(capability)) {
            errors.push(`unknown runtime capability: ${capability} (known: ${PLUGIN_RUNTIME_CAPABILITIES.join(", ")})`);
        }
    }
    return value.length;
}

/** Returns the declared dependency ids, which sidecar `dep:` includes resolve against. */
function validateBuildDependencies(value, pluginId, errors) {
    if (value === undefined) {
        return [];
    }
    if (!Array.isArray(value)) {
        errors.push("contributes.buildDependencies must be an array of dependency objects");
        return [];
    }
    const ids = [];
    for (const item of value) {
        if (!isRecord(item)) {
            errors.push("contributes.buildDependencies entries must be objects");
            continue;
        }
        const id = typeof item.id === "string" ? item.id.trim() : "";
        if (!id || (pluginId && !id.startsWith(`${pluginId}.`))) {
            errors.push(`build dependency id must be prefixed with the plugin id: ${String(item.id)}`);
            continue;
        }
        if (ids.includes(id)) {
            errors.push(`contributes.buildDependencies declares "${id}" more than once`);
        }
        ids.push(id);

        if (!isRecord(item.targets) || Object.keys(item.targets).length === 0) {
            errors.push(`build dependency "${id}" must declare at least one platform target`);
            continue;
        }
        for (const [platformKey, target] of Object.entries(item.targets)) {
            const where = `build dependency "${id}" target "${platformKey}"`;
            if (!isPluginBinaryPlatformKey(platformKey)) {
                errors.push(`${where} has an unsupported platform key (expected <windows|macos|linux>-<x64|arm64>, or macos-universal)`);
                continue;
            }
            if (!isRecord(target)) {
                errors.push(`${where} must be an object`);
                continue;
            }
            const url = typeof target.url === "string" ? target.url.trim() : "";
            let parsed = null;
            try {
                parsed = new URL(url);
            } catch {
                parsed = null;
            }
            if (!parsed) {
                errors.push(`${where} url must be an absolute URL`);
            } else if (parsed.protocol !== "https:") {
                // The digest would catch swapped bytes, but the failure mode
                // should be "cannot be attacked", not "attack detected late".
                errors.push(`${where} url must use https`);
            }
            if (!SHA256_PATTERN.test(typeof target.sha256 === "string" ? target.sha256.trim() : "")) {
                errors.push(`${where} must declare a valid sha256`);
            }
            const archive = target.archive ?? "zip";
            if (archive === "none") {
                const fileName = typeof target.fileName === "string" ? target.fileName.trim() : "";
                if (!fileName || !isSafeRelativeEntry(fileName)) {
                    errors.push(`${where} fileName must be a relative path inside the dependency directory`);
                }
                continue;
            }
            if (archive !== "zip") {
                errors.push(`${where} archive must be "zip" or "none"`);
                continue;
            }
            if (!isRecord(target.files) || Object.keys(target.files).length === 0) {
                errors.push(`${where} must map at least one archive path in "files"`);
                continue;
            }
            for (const [inner, out] of Object.entries(target.files)) {
                const destination = typeof out === "string" ? out.trim() : "";
                if (!inner.trim()) {
                    errors.push(`${where} files keys must be non-empty archive paths`);
                }
                if (!destination || !isSafeRelativeEntry(destination)) {
                    errors.push(`${where} files["${inner}"] must be a relative path inside the dependency directory`);
                }
            }
        }
    }
    return ids;
}

/**
 * Build config field declarations: the values a plugin needs the author to
 * supply before a build can ship.
 *
 * Unlike the other contributed identifiers these keys are *not* prefixed with
 * the plugin id - the store is already per plugin - so uniqueness within the
 * plugin is the whole of what keys a value. Declaring a field grants nothing,
 * so nothing here feeds the derived permission kinds.
 */
function validateBuildConfig(value, pluginId, errors) {
    if (value === undefined) {
        return;
    }
    if (!Array.isArray(value)) {
        errors.push("contributes.buildConfig must be an array of field objects");
        return;
    }
    const seen = new Set();
    for (const item of value) {
        if (!isRecord(item)) {
            errors.push("contributes.buildConfig entries must be objects");
            continue;
        }
        const key = typeof item.key === "string" ? item.key.trim() : "";
        if (!key) {
            errors.push(`contributes.buildConfig entries must declare a key (plugin "${pluginId}")`);
            continue;
        }
        if (seen.has(key)) {
            errors.push(`contributes.buildConfig declares "${key}" more than once`);
        }
        seen.add(key);

        // The label is what the author sees; a blank one produces a field nothing
        // on screen identifies.
        const label = typeof item.label === "string" ? item.label.trim() : "";
        if (!label) {
            errors.push(`contributes.buildConfig["${key}"] must declare a label`);
        }
        if (!PLUGIN_BUILD_CONFIG_TYPES.includes(item.type)) {
            errors.push(`contributes.buildConfig["${key}"] type must be one of: ${PLUGIN_BUILD_CONFIG_TYPES.join(", ")}`);
        }
        if (!PLUGIN_BUILD_CONFIG_SCOPES.includes(item.scope)) {
            errors.push(`contributes.buildConfig["${key}"] scope must be one of: ${PLUGIN_BUILD_CONFIG_SCOPES.join(", ")}`);
        }
        if (item.platforms === undefined) {
            continue;
        }
        // An empty list is refused rather than read as "every platform": it is a
        // field that applies nowhere, so nothing would ever ask for it.
        if (!Array.isArray(item.platforms) || item.platforms.length === 0) {
            errors.push(`contributes.buildConfig["${key}"] platforms must be a non-empty array, or absent for every platform`);
            continue;
        }
        for (const platform of item.platforms) {
            const name = typeof platform === "string" ? platform.trim() : "";
            if (!BUILD_CONFIG_PLATFORMS.includes(name)) {
                errors.push(`contributes.buildConfig["${key}"] names an unknown platform: ${String(platform)} `
                    + `(known: ${BUILD_CONFIG_PLATFORMS.join(", ")})`);
            }
        }
    }
}

/**
 * Whether the leading label is a wildcard, and what has to be matched after it.
 *
 * A `*` is a wildcard only as the entire first label. `*x.example.com` is not one
 * and never becomes one - it is rejected rather than quietly read as a literal
 * host, which would be a declaration that looks like it grants something and
 * grants nothing.
 */
function splitWildcardHost(host) {
    const labels = host.split(".");
    const wildcards = labels.filter(label => label.includes("*")).length;
    if (wildcards === 0) {
        return { wildcard: false, labels };
    }
    if (wildcards > 1 || labels[0] !== "*") {
        return null;
    }
    return { wildcard: true, labels: labels.slice(1) };
}

/**
 * One declared pattern taken apart, or null when it is not a pattern at all.
 *
 * A port of Studio's `parseExternalLinkPattern` in
 * src/shared/types/externalLinkPattern.ts. Both sides parse rather than compare
 * strings, because a host is a suffix-structured name: `https://store.example.com`
 * is a *prefix* of `https://store.example.com.evil.test`, so a prefix test over
 * the whole address is not a prefix test over the authority.
 */
function parseExternalLinkPattern(raw) {
    if (typeof raw !== "string" || !raw.trim()) {
        return null;
    }
    let parsed;
    try {
        parsed = new URL(raw.trim());
    } catch {
        // Everything schemeless lands here, which is what "must name a scheme"
        // means: `store.example.com/*` is a string somebody hoped would work.
        return null;
    }
    if (EXTERNAL_LINK_PATTERN_DENIED_SCHEMES.includes(parsed.protocol.toLowerCase())) {
        return null;
    }
    // `https://store.example.com@evil.test/` reads as the store and goes to the
    // attacker, and no address a game hands a browser carries a password.
    if (parsed.username || parsed.password) {
        return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host && !splitWildcardHost(host)) {
        return null;
    }
    const path = parsed.pathname;
    // `scheme://*` is the one form that constrains nothing below the scheme. It
    // exists because `steam://run/480` and `steam://store/480` are different
    // *hosts* under one scheme, so "hand `steam:` addresses to Steam" has no
    // other spelling.
    const wholeScheme = host === "*"
        && parsed.port === ""
        && (path === "" || path === "/")
        && parsed.search === ""
        && parsed.hash === "";
    return {
        scheme: parsed.protocol.toLowerCase(),
        host,
        port: parsed.port,
        path,
        search: parsed.search,
        hash: parsed.hash,
        wholeScheme,
    };
}

/**
 * A canonical key for one pattern, or null when it is not a pattern.
 *
 * Only ever used to decide whether a manifest declared the same thing twice.
 * What the manifest keeps is what the author wrote, because that string is what
 * the install prompt shows.
 */
export function externalLinkPatternKey(pattern) {
    const parsed = parseExternalLinkPattern(pattern);
    if (!parsed) {
        return null;
    }
    if (parsed.wholeScheme) {
        return `${parsed.scheme}//*`;
    }
    const authority = parsed.host
        ? `//${parsed.host}${parsed.port ? `:${parsed.port}` : ""}`
        : "";
    return `${parsed.scheme}${authority}${parsed.path}${parsed.search}${parsed.hash}`;
}

/** Whether a string can be declared as an address pattern at all. */
export function isValidExternalLinkPattern(pattern) {
    return externalLinkPatternKey(pattern) !== null;
}

/**
 * Address patterns the plugin may hand to the player's browser or platform
 * handler. Returns the number declared; pushes any problems onto `errors`.
 *
 * Unlike the contributed identifier lists these carry no plugin-id prefix: they
 * name places in the world rather than things the plugin owns. Refusing a bad
 * one here matters more than elsewhere, because this list becomes an install
 * permission the author approves by name - a pattern that can never match would
 * be approved as a power and then be none, and a script scheme would be approved
 * as an address and not be one.
 */
function validateExternalLinks(value, pluginId, errors) {
    if (value === undefined) {
        return 0;
    }
    if (!Array.isArray(value)) {
        errors.push("contributes.externalLinks must be an array of address patterns");
        return 0;
    }
    const seen = new Set();
    for (const item of value) {
        const pattern = typeof item === "string" ? item.trim() : "";
        if (!pattern) {
            errors.push(`contributes.externalLinks entries must be non-empty strings (plugin "${pluginId}")`);
            continue;
        }
        const key = externalLinkPatternKey(pattern);
        if (!key) {
            errors.push(`contributes.externalLinks entry is not an address pattern: ${pattern}. `
                + "It must be absolute and name a scheme, must not carry credentials, may use `*` "
                + "only as a whole leading host label or as the entire host, and must not name "
                + `any of: ${EXTERNAL_LINK_PATTERN_DENIED_SCHEMES.join(", ")}`);
            continue;
        }
        if (seen.has(key)) {
            errors.push(`contributes.externalLinks declares "${pattern}" more than once`);
        }
        seen.add(key);
    }
    return value.length;
}

/**
 * Address patterns the plugin fetches from. Returns the number declared; pushes
 * any problems onto `errors`.
 *
 * A port of Studio's `validateNetworkPatterns`. The external-link rules apply and
 * two more sit on top, both because what comes back from a fetch runs inside the
 * game while an opened page does not:
 *
 *  - `http(s)` only. There is no storefront scheme to make room for here.
 *  - A host, and a written path. `https://api.example.com` is a pattern whose
 *    path is exactly `/`, which is almost never what an author fetching from an
 *    API meant - so it is refused with the spelling that does mean it rather
 *    than rewritten into it. The manifest text and the text the author approves
 *    at install have to be the same string.
 */
function validateNetworkPatterns(value, pluginId, errors) {
    if (value === undefined) {
        return 0;
    }
    if (!Array.isArray(value)) {
        errors.push("contributes.network must be an array of address patterns");
        return 0;
    }
    const seen = new Set();
    for (const item of value) {
        const pattern = typeof item === "string" ? item.trim() : "";
        if (!pattern) {
            errors.push(`contributes.network entries must be non-empty strings (plugin "${pluginId}")`);
            continue;
        }
        const key = externalLinkPatternKey(pattern);
        if (!key) {
            errors.push(`contributes.network entry is not an address pattern: ${pattern}. `
                + "It must be absolute, must not carry credentials, and may use `*` only as a "
                + "whole leading host label");
            continue;
        }
        // A pattern with a key is one the URL parser took, so this cannot throw.
        const parsed = new URL(pattern);
        if (!NETWORK_PATTERN_SCHEMES.includes(parsed.protocol.toLowerCase())) {
            errors.push(`contributes.network entry must be http or https: ${pattern}`);
            continue;
        }
        if (!parsed.hostname || parsed.hostname === "*") {
            errors.push(`contributes.network entry must name a host: ${pattern}`);
            continue;
        }
        if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
            errors.push(`contributes.network entry "${pattern}" names only the path "/". `
                + `Write "${parsed.protocol}//${parsed.host}/*" for the whole host.`);
            continue;
        }
        if (seen.has(key)) {
            errors.push(`contributes.network declares "${pattern}" more than once`);
        }
        seen.add(key);
    }
    return value.length;
}

/** A widget prop name, as Studio's `WIDGET_PROP_NAME_PATTERN`. */
const WIDGET_PROP_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Props a drawing writes itself, as Studio's `RESERVED_WIDGET_TEXT_PROPS`. */
export const RESERVED_WIDGET_TEXT_PROPS = ["runtimeTextOrigin", "runtimeTextUnit"];

/**
 * The props of each contributed widget that hold words a player reads. Pushes any problems onto
 * `errors`. A port of Studio's `validateWidgetText`: each key must be a declared widget, each entry
 * names a plain-identifier prop and optionally its key prop (`<prop>LocalizationKey` by default),
 * a label, labels per locale and `multiline`; no name may be used twice in one widget.
 */
function validateWidgetText(value, widgets, errors) {
    if (value === undefined) {
        return;
    }
    if (!isRecord(value)) {
        errors.push("contributes.widgetText must be an object keyed by widget type");
        return;
    }
    for (const [type, raw] of Object.entries(value)) {
        if (!widgets.includes(type)) {
            errors.push(`contributes.widgetText names a widget not declared in contributes.widgets: ${type}`);
            continue;
        }
        if (!Array.isArray(raw) || raw.length === 0) {
            errors.push(`contributes.widgetText["${type}"] must be a non-empty array of text props`);
            continue;
        }
        const claimed = new Set();
        for (const item of raw) {
            if (!isRecord(item)) {
                errors.push(`contributes.widgetText["${type}"] entries must be objects with a prop`);
                continue;
            }
            const prop = typeof item.prop === "string" ? item.prop.trim() : "";
            if (!WIDGET_PROP_NAME_PATTERN.test(prop) || RESERVED_WIDGET_TEXT_PROPS.includes(prop)) {
                errors.push(`contributes.widgetText["${type}"] has an invalid prop: ${JSON.stringify(item.prop)}`);
                continue;
            }
            const keyProp = item.keyProp === undefined
                ? `${prop}LocalizationKey`
                : typeof item.keyProp === "string" ? item.keyProp.trim() : "";
            if (!WIDGET_PROP_NAME_PATTERN.test(keyProp) || RESERVED_WIDGET_TEXT_PROPS.includes(keyProp)) {
                errors.push(`contributes.widgetText["${type}"] prop "${prop}" has an invalid keyProp: ${JSON.stringify(item.keyProp)}`);
                continue;
            }
            if (keyProp === prop) {
                errors.push(`contributes.widgetText["${type}"] prop "${prop}" keeps its key in itself`);
                continue;
            }
            for (const name of [prop, keyProp]) {
                if (claimed.has(name)) {
                    errors.push(`contributes.widgetText["${type}"] declares "${name}" more than once`);
                }
                claimed.add(name);
            }
            if (item.label !== undefined && typeof item.label !== "string") {
                errors.push(`contributes.widgetText["${type}"] prop "${prop}" label must be a string`);
            }
            if (item.multiline !== undefined && typeof item.multiline !== "boolean") {
                errors.push(`contributes.widgetText["${type}"] prop "${prop}" multiline must be true or false`);
            }
            if (item.localized !== undefined) {
                if (!isRecord(item.localized)) {
                    errors.push(`contributes.widgetText["${type}"] prop "${prop}" localized must be an object keyed by locale code`);
                    continue;
                }
                for (const [code, label] of Object.entries(item.localized)) {
                    if (!LOCALE_CODE_PATTERN.test(code)) {
                        errors.push(`contributes.widgetText["${type}"] prop "${prop}" localized has an invalid locale code: ${code}`);
                    } else if (typeof label !== "string" || !label.trim()) {
                        errors.push(`contributes.widgetText["${type}"] prop "${prop}" localized["${code}"] must be a non-empty string`);
                    }
                }
            }
        }
    }
}

/**
 * What a client will be offered a plugin tool as, or null when it cannot be offered at all.
 *
 * Port of Studio's `agentPluginToolMcpName`. A name that maps to something longer than 64
 * characters, to an empty tool part, to one with no letter or digit in it, or onto Studio's own
 * `__`-prefixed calls is refused rather than quietly dropped at `tools/list`.
 */
function agentPluginToolMcpName(pluginId, name) {
    if (typeof pluginId !== "string" || !pluginId) {
        return null;
    }
    if (typeof name !== "string" || !AGENT_PLUGIN_TOOL_NAME_PATTERN.test(name) || !name.startsWith(`${pluginId}.`)) {
        return null;
    }
    const local = name.slice(pluginId.length + 1);
    if (!local || !/[a-z0-9]/.test(local)) {
        return null;
    }
    const flatten = part => part.replace(/[.-]/g, "_");
    const mapped = `${flatten(pluginId)}${AGENT_PLUGIN_TOOL_SEPARATOR}${flatten(local)}`;
    return AGENT_MCP_TOOL_NAME_PATTERN.test(mapped) && !mapped.startsWith(AGENT_INTERNAL_TOOL_PREFIX) ? mapped : null;
}

/**
 * `contributes.agentTools`: the tools the studio entry may register for AI agents.
 *
 * Port of Studio's `validateAgentTools`. Returns the number declared; pushes any problems onto
 * `errors`. Every name is prefixed with the plugin id like any other contributed id, so one plugin
 * cannot name another's tool, and must survive the mapping to an advertised name - refused here so
 * the plugin's author finds out before anyone installs it. `write` is required rather than
 * defaulted: a declaration that left it out would be shown to the author as a reading tool whatever
 * the code does.
 */
function validateAgentTools(value, pluginId, errors) {
    if (value === undefined) {
        return 0;
    }
    if (!Array.isArray(value)) {
        errors.push("contributes.agentTools must be an array of { name, write }");
        return 0;
    }
    const advertised = new Set();
    for (const item of value) {
        if (!isRecord(item)) {
            errors.push("contributes.agentTools entries must be objects with name and write");
            continue;
        }
        const name = typeof item.name === "string" ? item.name.trim() : "";
        if (!pluginId || !name.startsWith(`${pluginId}.`)) {
            errors.push(`contributed agent tool must be prefixed with the plugin id: ${name || "(no name)"}`);
            continue;
        }
        if (!AGENT_PLUGIN_TOOL_NAME_PATTERN.test(name)) {
            errors.push(`contributed agent tool may use only lower-case letters, digits, "_", "." and "-": ${name}`);
            continue;
        }
        const mcpName = agentPluginToolMcpName(pluginId, name);
        if (!mcpName) {
            errors.push(`contributed agent tool ${name} cannot be offered to agents: its advertised name would be `
                + "longer than 64 characters, empty, or one of Studio's own");
            continue;
        }
        if (advertised.has(mcpName)) {
            errors.push(`contributed agent tool ${name} is declared twice (or collides with another once "." and "-" become "_")`);
        }
        advertised.add(mcpName);
        if (typeof item.write !== "boolean") {
            errors.push(`contributed agent tool ${name} must say whether it changes the project (write: true or false)`);
        }
    }
    return value.length;
}

/**
 * `contributes.structs`: the row shapes a plugin's nodes hand out, which a list in the author's
 * project can then use as its row shape. Pushes any problems onto `errors`. A port of Studio's
 * `validateStructContributions`: each entry has an id prefixed with the plugin id and not used
 * twice, a name, at least one field, and optionally a name per locale; each field has a key, not
 * used twice in the struct (a field is found by its key), and one of the field types a list
 * understands. Derives no install permission, so it needs no runtime entry.
 */
function validateStructs(value, pluginId, errors) {
    if (value === undefined) {
        return;
    }
    if (!Array.isArray(value)) {
        errors.push("contributes.structs must be an array of struct objects");
        return;
    }
    const seen = new Set();
    for (const entry of value) {
        if (!isRecord(entry)) {
            errors.push("contributes.structs entries must be objects with an id, a name and fields");
            continue;
        }
        const id = typeof entry.id === "string" ? entry.id.trim() : "";
        // Without a valid plugin id there is nothing to check the prefix against; that is
        // reported once, as the id's own error.
        if (!id || (pluginId && !id.startsWith(`${pluginId}.`))) {
            errors.push(`contributes.structs id must be prefixed with the plugin id: ${id || "(no id)"}`);
            continue;
        }
        if (seen.has(id)) {
            errors.push(`contributes.structs declares "${id}" more than once`);
            continue;
        }
        seen.add(id);
        const name = typeof entry.name === "string" ? entry.name.trim() : "";
        if (!name) {
            errors.push(`contributes.structs["${id}"] needs a name`);
        }
        if (!Array.isArray(entry.fields) || entry.fields.length === 0) {
            errors.push(`contributes.structs["${id}"] needs at least one field`);
        } else {
            const keys = new Set();
            for (const field of entry.fields) {
                const key = isRecord(field) && typeof field.key === "string" ? field.key.trim() : "";
                if (!key) {
                    errors.push(`contributes.structs["${id}"] has a field with no key`);
                    continue;
                }
                const type = isRecord(field) ? field.type : undefined;
                if (!PLUGIN_STRUCT_FIELD_TYPES.includes(type)) {
                    errors.push(`contributes.structs["${id}"] field "${key}" has an unsupported type: ${String(type)} `
                        + `(allowed: ${PLUGIN_STRUCT_FIELD_TYPES.join(", ")})`);
                }
                if (keys.has(key)) {
                    errors.push(`contributes.structs["${id}"] declares field "${key}" more than once`);
                }
                keys.add(key);
            }
        }
        if (entry.localized !== undefined) {
            if (!isRecord(entry.localized)) {
                errors.push(`contributes.structs["${id}"] localized must be an object keyed by locale code`);
                continue;
            }
            for (const [code, text] of Object.entries(entry.localized)) {
                if (!LOCALE_CODE_PATTERN.test(code)) {
                    errors.push(`contributes.structs["${id}"] localized has an invalid locale code: ${code}`);
                } else if (typeof text !== "string" || !text.trim()) {
                    errors.push(`contributes.structs["${id}"] localized["${code}"] must be a non-empty string`);
                }
            }
        }
    }
}

/** Returns the number of declared sidecars; pushes any problems onto `errors`. */
function validateSidecars(value, pluginId, dependencyIds, errors) {
    if (value === undefined) {
        return 0;
    }
    if (!Array.isArray(value)) {
        errors.push("contributes.sidecars must be an array of sidecar objects");
        return 0;
    }
    const seen = new Set();
    for (const item of value) {
        if (!isRecord(item)) {
            errors.push("contributes.sidecars entries must be objects");
            continue;
        }
        const id = typeof item.id === "string" ? item.id.trim() : "";
        if (!id || (pluginId && !id.startsWith(`${pluginId}.`))) {
            errors.push(`sidecar id must be prefixed with the plugin id: ${String(item.id)}`);
            continue;
        }
        if (seen.has(id)) {
            errors.push(`contributes.sidecars declares "${id}" more than once`);
        }
        seen.add(id);

        const kind = item.kind ?? SIDECAR_DEFAULTS.kind;
        if (kind !== "executable" && kind !== "node") {
            errors.push(`sidecar "${id}" kind must be "executable" or "node"`);
        }
        if (!SIDECAR_TRANSPORTS.includes(item.transport ?? SIDECAR_DEFAULTS.transport)) {
            errors.push(`sidecar "${id}" transport must be "stdio-jsonl"`);
        }
        const autostart = item.autostart ?? SIDECAR_DEFAULTS.autostart;
        if (autostart !== "onGameStart" && autostart !== "onRequest") {
            errors.push(`sidecar "${id}" autostart must be "onGameStart" or "onRequest"`);
        }
        for (const key of ["startupTimeoutMs", "shutdownTimeoutMs"]) {
            if (item[key] !== undefined && !(Number.isInteger(item[key]) && item[key] > 0)) {
                errors.push(`sidecar "${id}" ${key} must be a positive integer`);
            }
        }
        if (item.restart !== undefined) {
            if (!isRecord(item.restart)) {
                errors.push(`sidecar "${id}" restart must be an object`);
            } else {
                const { maxRetries, backoffMs } = item.restart;
                if (maxRetries !== undefined && !(Number.isInteger(maxRetries) && maxRetries >= 0)) {
                    errors.push(`sidecar "${id}" restart.maxRetries must be a non-negative integer`);
                }
                if (backoffMs !== undefined && !(Number.isInteger(backoffMs) && backoffMs > 0)) {
                    errors.push(`sidecar "${id}" restart.backoffMs must be a positive integer`);
                }
            }
        }

        if (!isRecord(item.targets) || Object.keys(item.targets).length === 0) {
            errors.push(`sidecar "${id}" must declare at least one platform target`);
            continue;
        }
        for (const [platformKey, target] of Object.entries(item.targets)) {
            const where = `sidecar "${id}" target "${platformKey}"`;
            if (!isPluginBinaryPlatformKey(platformKey)) {
                errors.push(`${where} has an unsupported platform key (expected <windows|macos|linux>-<x64|arm64>, or macos-universal)`);
                continue;
            }
            if (!isRecord(target)) {
                errors.push(`${where} must be an object`);
                continue;
            }
            const entry = typeof target.entry === "string" ? target.entry.trim() : "";
            if (!entry || !isSafeRelativeEntry(entry)) {
                errors.push(`${where} entry must be a relative path inside the package`);
            }
            if (!Array.isArray(target.include) || target.include.length === 0) {
                errors.push(`${where} must list the files it ships in "include"`);
                continue;
            }
            const packaged = [];
            for (const rawInclude of target.include) {
                const include = typeof rawInclude === "string" ? rawInclude.trim() : "";
                if (!include) {
                    errors.push(`${where} include entries must be non-empty strings`);
                    continue;
                }
                if (include.startsWith(DEP_INCLUDE_PREFIX)) {
                    const reference = include.slice(DEP_INCLUDE_PREFIX.length);
                    const separator = reference.indexOf("/");
                    const dependencyId = separator === -1 ? reference : reference.slice(0, separator);
                    const relative = separator === -1 ? "" : reference.slice(separator + 1);
                    if (!dependencyIds.includes(dependencyId)) {
                        errors.push(`${where} include references undeclared build dependency "${dependencyId}"`);
                    }
                    if (!relative || !isSafeRelativeEntry(relative)) {
                        errors.push(`${where} include "${include}" must name a path inside the dependency`);
                    }
                    continue;
                }
                if (!isSafeRelativeEntry(include)) {
                    errors.push(`${where} include "${include}" must be a relative path inside the package`);
                    continue;
                }
                packaged.push(include);
            }
            if (entry && !target.include.includes(entry)) {
                errors.push(`${where} entry "${entry}" must also appear in "include"`);
            }
            // Every package-relative include needs a digest. `dep:` entries are
            // pinned by the build dependency's own sha256 instead.
            if (!isRecord(target.sha256)) {
                errors.push(`${where} must declare sha256 digests for its shipped files`);
                continue;
            }
            for (const file of packaged) {
                const digest = typeof target.sha256[file] === "string" ? target.sha256[file].trim() : "";
                if (!SHA256_PATTERN.test(digest)) {
                    errors.push(`${where} is missing a valid sha256 for "${file}"`);
                }
            }
            const extra = Object.keys(target.sha256).filter(file => !packaged.includes(file));
            if (extra.length) {
                errors.push(`${where} declares sha256 for files it does not ship: ${extra.join(", ")}`);
            }
        }
    }
    return value.length;
}

/**
 * The plugin's name and description in the editor's languages. Pushes any
 * problems onto `errors`. A port of Studio's `validateLocalized`.
 *
 * Keys use the locale-code shape of `contributes.locales`, which is every code
 * Studio's language setting can hold. An entry that translates neither field is
 * refused rather than dropped: it is almost always a misspelt key (`title`,
 * `desc`), and dropping it would leave the author wondering why the plugin list
 * still shows the plain name.
 */
function validateLocalized(value, errors) {
    if (value === undefined) {
        return;
    }
    if (!isRecord(value)) {
        errors.push("localized must be an object keyed by locale code");
        return;
    }
    for (const [code, entry] of Object.entries(value)) {
        if (!LOCALE_CODE_PATTERN.test(code)) {
            errors.push(`localized has an invalid locale code: ${code}`);
            continue;
        }
        if (!isRecord(entry)) {
            errors.push(`localized["${code}"] must be an object with name and/or description`);
            continue;
        }
        const wrongType = ["name", "description"].filter(key => entry[key] !== undefined && typeof entry[key] !== "string");
        if (wrongType.length) {
            errors.push(...wrongType.map(key => `localized["${code}"].${key} must be a string`));
            continue;
        }
        if (!readString(entry, "name") && !readString(entry, "description")) {
            errors.push(`localized["${code}"] must declare a name or a description`);
        }
    }
}

/**
 * Port of Studio's validatePluginManifest.
 * Returns { ok: true, manifest } or { ok: false, errors: string[] }.
 */
export function validatePluginManifest(value) {
    const errors = [];
    if (!isRecord(value)) {
        return { ok: false, errors: ["manifest.json must be a JSON object"] };
    }

    if (value.manifestVersion !== PLUGIN_MANIFEST_VERSION) {
        errors.push(`manifestVersion must be exactly ${PLUGIN_MANIFEST_VERSION} (got ${JSON.stringify(value.manifestVersion)})`);
    }

    const id = readString(value, "id");
    if (!id || !PLUGIN_ID_PATTERN.test(id)) {
        errors.push("id must be namespaced lowercase, for example publisher.plugin-name");
    }

    if (!readString(value, "name")) {
        errors.push("name is required");
    }

    const version = readString(value, "version");
    if (!version || !VERSION_PATTERN.test(version)) {
        errors.push("version must be semver, for example 1.0.0");
    }

    // Only the shape is decidable here — the icon is a file, and whether those
    // bytes are a square image within the size limits is checked in loadPlugin,
    // which has the directory. Both halves have to hold for Studio to install it.
    if (value.icon !== undefined) {
        const icon = typeof value.icon === "string" ? value.icon.trim() : "";
        if (!icon || !isSafeRelativeEntry(icon)) {
            errors.push("icon must be a relative image path inside the plugin package");
        } else if (!pluginIconExtension(icon)) {
            errors.push(`icon must be one of: ${pluginIconExtensionList()}`);
        }
    }

    validateLocalized(value.localized, errors);

    const entries = value.entries;
    if (!isRecord(entries)) {
        errors.push("entries must be an object declaring at least one of: studio, runtime");
    } else {
        const unknown = Object.keys(entries).filter(key => !PLUGIN_ENTRY_TARGETS.includes(key));
        if (unknown.length) {
            errors.push(`unsupported entry target(s): ${unknown.join(", ")}`);
        }
        let declared = 0;
        for (const target of PLUGIN_ENTRY_TARGETS) {
            const raw = entries[target];
            if (raw === undefined) {
                continue;
            }
            const entry = typeof raw === "string" ? raw.trim() : "";
            if (!entry || !isSafeRelativeEntry(entry)) {
                errors.push(`entries.${target} must be a relative file path inside the plugin package`);
                continue;
            }
            declared += 1;
        }
        if (declared === 0 && !unknown.length) {
            errors.push("entries must declare at least one of: studio, runtime");
        }
    }

    if (value.contributes !== undefined) {
        if (!isRecord(value.contributes)) {
            errors.push("contributes must be an object");
        } else {
            const unknown = Object.keys(value.contributes).filter(key => !PLUGIN_CONTRIBUTES_KEYS.includes(key));
            if (unknown.length) {
                errors.push(`unsupported contributes key(s): ${unknown.join(", ")}`);
            }
            for (const key of PLUGIN_CONTRIBUTES_TYPE_KEYS) {
                const raw = value.contributes[key];
                if (raw === undefined) {
                    continue;
                }
                if (!Array.isArray(raw)) {
                    errors.push(`contributes.${key} must be an array of type strings`);
                    continue;
                }
                for (const item of raw) {
                    const type = typeof item === "string" ? item.trim() : "";
                    if (!type) {
                        errors.push(`contributes.${key} entries must be non-empty strings`);
                        continue;
                    }
                    if (id && !type.startsWith(`${id}.`)) {
                        errors.push(`contributes.${key} type must be prefixed with the plugin id: ${type}`);
                    }
                }
            }

            const locales = value.contributes.locales;
            if (locales !== undefined) {
                if (!Array.isArray(locales)) {
                    errors.push("contributes.locales must be an array of locale objects");
                } else {
                    const seen = new Set();
                    for (const item of locales) {
                        if (!isRecord(item)) {
                            errors.push("contributes.locales entries must be objects");
                            continue;
                        }
                        const code = typeof item.code === "string" ? item.code.trim() : "";
                        if (!code || !LOCALE_CODE_PATTERN.test(code)) {
                            errors.push(`contributes.locales entry has an invalid locale code: ${String(item.code)}`);
                            continue;
                        }
                        if (seen.has(code)) {
                            errors.push(`contributes.locales declares "${code}" more than once`);
                        }
                        seen.add(code);
                        const messages = typeof item.messages === "string" ? item.messages.trim() : "";
                        if (!messages || !isSafeRelativeEntry(messages)) {
                            errors.push(`contributes.locales["${code}"].messages must be a relative JSON file path inside the plugin package`);
                        }
                        if (item.dir !== undefined && item.dir !== "ltr" && item.dir !== "rtl") {
                            errors.push(`contributes.locales["${code}"].dir must be "ltr" or "rtl"`);
                        }
                    }
                }
            }

            const capabilities = validateRuntimeCapabilities(value.contributes.runtimeCapabilities, errors);
            // Build dependencies first: sidecar `dep:` includes resolve against them.
            const dependencyIds = validateBuildDependencies(value.contributes.buildDependencies, id, errors);
            const sidecars = validateSidecars(value.contributes.sidecars, id, dependencyIds, errors);
            validateBuildConfig(value.contributes.buildConfig, id, errors);
            const externalLinks = validateExternalLinks(value.contributes.externalLinks, id, errors);
            const network = validateNetworkPatterns(value.contributes.network, id, errors);
            const declaredWidgets = Array.isArray(value.contributes.widgets)
                ? value.contributes.widgets.filter(item => typeof item === "string").map(item => item.trim())
                : [];
            validateWidgetText(value.contributes.widgetText, declaredWidgets, errors);
            validateStructs(value.contributes.structs, id, errors);
            const agentTools = validateAgentTools(value.contributes.agentTools, id, errors);

            const agentGuide = value.contributes.agentGuide;
            if (agentGuide !== undefined) {
                const relative = typeof agentGuide === "string" ? agentGuide.trim() : "";
                if (!relative || !isSafeRelativeEntry(relative) || !relative.toLowerCase().endsWith(".md")) {
                    errors.push("contributes.agentGuide must be a relative path to a Markdown file inside the plugin package");
                }
            }

            // Capabilities, sidecars and addresses are powers of the *runtime*
            // entry. Declaring them without one asks the user to approve
            // something nothing can use.
            if (isRecord(entries) && typeof entries.runtime !== "string") {
                if (capabilities > 0) {
                    errors.push("contributes.runtimeCapabilities requires a runtime entry");
                }
                if (sidecars > 0) {
                    errors.push("contributes.sidecars requires a runtime entry");
                }
                if (externalLinks > 0) {
                    errors.push("contributes.externalLinks requires a runtime entry");
                }
                if (network > 0) {
                    errors.push("contributes.network requires a runtime entry");
                }
            }

            // Agent tools are the *studio* entry's: that is what registers them.
            if (agentTools > 0 && !(isRecord(entries) && typeof entries.studio === "string")) {
                errors.push("contributes.agentTools requires a studio entry");
            }
        }
    }

    if (value.permissions !== undefined) {
        if (!Array.isArray(value.permissions)) {
            errors.push("permissions must be an array");
        } else {
            for (const permission of value.permissions) {
                if (!isRecord(permission)) {
                    errors.push("permission entries must be objects");
                    continue;
                }
                if (permission.kind === "filesystem") {
                    if (!readString(permission, "path")) {
                        errors.push("filesystem permission requires a non-empty path");
                    }
                    if (!["read", "write", "readwrite"].includes(permission.mode)) {
                        errors.push("filesystem permission mode must be read, write, or readwrite");
                    }
                    if (typeof permission.recursive !== "boolean") {
                        errors.push("filesystem permission requires a boolean recursive flag");
                    }
                    continue;
                }
                if (permission.kind === "api") {
                    if (!readString(permission, "capability")) {
                        errors.push("api permission requires a non-empty capability");
                    }
                    continue;
                }
                if (PLUGIN_DERIVED_PERMISSION_KINDS.includes(String(permission.kind))) {
                    errors.push(`permission kind "${String(permission.kind)}" is derived from contributes and must not be declared by hand`);
                    continue;
                }
                errors.push(`unsupported permission kind: ${JSON.stringify(permission.kind)}`);
            }
        }
    }

    if (errors.length) {
        return { ok: false, errors };
    }
    return { ok: true, manifest: value };
}

/**
 * Load one plugin's manifest.json + package.json, cross-check the two, and
 * return the shape the index generator consumes.
 */
export function loadPlugin(dirName, { root = pluginsDir } = {}) {
    const dir = path.join(root, dirName);
    const errors = [];
    const manifestPath = path.join(dir, "manifest.json");
    const packagePath = path.join(dir, "package.json");

    if (!fs.existsSync(manifestPath)) {
        return { dirName, dir, ok: false, errors: ["missing manifest.json"] };
    }
    if (!fs.existsSync(packagePath)) {
        return { dirName, dir, ok: false, errors: ["missing package.json"] };
    }

    let manifest;
    let pkg;
    try {
        manifest = readJson(manifestPath);
    } catch (error) {
        return { dirName, dir, ok: false, errors: [`manifest.json is not valid JSON: ${error.message}`] };
    }
    try {
        pkg = readJson(packagePath);
    } catch (error) {
        return { dirName, dir, ok: false, errors: [`package.json is not valid JSON: ${error.message}`] };
    }

    const result = validatePluginManifest(manifest);
    if (!result.ok) {
        errors.push(...result.errors.map(message => `manifest.json: ${message}`));
    }

    if (result.ok && manifest.id !== dirName && root === pluginsDir) {
        errors.push(`directory name must equal the plugin id (expected plugins/${manifest.id})`);
    }
    if (result.ok && pkg.version !== manifest.version) {
        errors.push(`package.json version (${pkg.version}) must equal manifest.json version (${manifest.version})`);
    }
    if (!pkg.scripts || typeof pkg.scripts.build !== "string") {
        errors.push("package.json must define a \"build\" script");
    }
    if (!pkg.license) {
        errors.push("package.json must declare a license");
    }

    const meta = pkg.narraleaf ?? {};
    if (!isRecord(meta)) {
        errors.push("package.json \"narraleaf\" must be an object");
    } else {
        const categories = meta.categories;
        if (!Array.isArray(categories) || categories.length === 0) {
            errors.push("package.json narraleaf.categories must be a non-empty array");
        } else {
            for (const category of categories) {
                if (!PLUGIN_CATEGORIES.includes(category)) {
                    errors.push(`unknown category ${JSON.stringify(category)} (allowed: ${PLUGIN_CATEGORIES.join(", ")})`);
                }
            }
        }
        if (meta.studioVersion !== undefined && typeof meta.studioVersion !== "string") {
            errors.push("package.json narraleaf.studioVersion must be a semver range string");
        }
    }

    // The icon travels with the package, so it is checked here rather than left
    // for Studio to reject at install time — the same rules, one step earlier.
    if (result.ok && typeof manifest.icon === "string" && manifest.icon.trim()) {
        const icon = manifest.icon.trim();
        const iconPath = path.join(dir, ...icon.split(/[\\/]+/));
        if (!fs.existsSync(iconPath) || !fs.statSync(iconPath).isFile()) {
            errors.push(`icon file not found: ${icon}`);
        } else {
            const problem = validatePluginIconBytes(fs.readFileSync(iconPath), icon);
            if (problem) {
                errors.push(problem);
            }
        }
    }

    // A committed lockfile is what makes a plugin reproducible for other
    // contributors and for the release runner.
    if (!fs.existsSync(path.join(dir, "yarn.lock"))) {
        errors.push("missing yarn.lock (commit it — each plugin resolves its own dependencies)");
    }

    if (errors.length) {
        return { dirName, dir, ok: false, errors };
    }

    return { dirName, dir, ok: true, manifest, pkg, meta };
}

/** Build the index.json entry for a validated plugin. */
export function toIndexEntry(plugin) {
    const { manifest, pkg, meta } = plugin;
    const entry = {
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description ?? pkg.description ?? "",
        publisher: manifest.publisher ?? "",
        path: `plugins/${manifest.id}`,
        targets: PLUGIN_ENTRY_TARGETS.filter(target => typeof manifest.entries?.[target] === "string"),
        categories: [...(meta.categories ?? [])],
        keywords: [...(pkg.keywords ?? [])],
        license: pkg.license,
        contributes: {
            blueprintNodes: [...(manifest.contributes?.blueprintNodes ?? [])],
            widgets: [...(manifest.contributes?.widgets ?? [])],
            locales: (manifest.contributes?.locales ?? []).map(locale => locale.code),
        },
        permissions: manifest.permissions ?? [],
        release: {
            tag: releaseTag(manifest.id, manifest.version),
            page: releasePageUrl(manifest.id, manifest.version),
            download: releaseDownloadUrl(manifest.id, manifest.version),
        },
    };

    if (manifest.icon) {
        entry.icon = iconUrl(manifest.id, manifest.version, manifest.icon.trim());
    }
    if (meta.studioVersion) {
        entry.studioVersion = meta.studioVersion;
    }
    if (pkg.homepage) {
        entry.homepage = pkg.homepage;
    }
    if (meta.locales) {
        entry.locales = meta.locales;
    }
    return entry;
}

export function buildIndex(plugins) {
    return {
        $schema: "./schema/index.schema.json",
        formatVersion: INDEX_FORMAT_VERSION,
        repository: REPOSITORY_URL,
        plugins: plugins.map(toIndexEntry).sort((a, b) => a.id.localeCompare(b.id)),
    };
}
