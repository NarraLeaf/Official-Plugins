# NarraLeaf Official Plugins

Source of the official NarraLeaf Studio plugins — the `narraleaf.*` ids.

| Plugin | Directory |
| ------ | --------- |
| `narraleaf.auto-highlight` | [`plugins/narraleaf.auto-highlight`](plugins/narraleaf.auto-highlight) |
| `narraleaf.performance-inspector` | [`plugins/narraleaf.performance-inspector`](plugins/narraleaf.performance-inspector) |
| `narraleaf.steam-achievements` | [`plugins/narraleaf.steam-achievements`](plugins/narraleaf.steam-achievements) |

Studio's plugin store lists them through the registry, [NarraLeaf/Plugins](https://github.com/NarraLeaf/Plugins), which reviews each release and republishes its zip. History before the move is kept here; it was developed in NarraLeaf/Plugins until the registry stopped holding sources.

## Working on a plugin

Each plugin resolves its own dependencies — there is no workspace:

```bash
cd plugins/<plugin-id>
corepack enable && yarn install && yarn typecheck && yarn build
cd ../..
node scripts/validate.mjs <plugin-id>        # port of Studio's manifest validator
node scripts/package-plugin.mjs <plugin-id>  # build + zip to .out/
```

Pull requests target `master`.

## Releasing

1. Bump `version` in the plugin's `manifest.json` **and** `package.json`, and merge to `master`.
2. Tag and push the tag — the push is what publishes:

   ```bash
   git tag <plugin-id>@<version>          # e.g. narraleaf.steam-achievements@0.5.0
   git push origin <plugin-id>@<version>
   ```

   The [release workflow](.github/workflows/release.yml) validates, builds (including native sidecars on each platform's runner), and attaches `<plugin-id>-<version>.zip` to a release of this repository.
3. **Registration.** The workflow opens the registration pull request in NarraLeaf/Plugins by itself, taking the store listing from the plugin's `package.json`, and sets it to auto-merge: once the registry's `Registry` check has compared the zip with the registration, GitHub merges it and the registry republishes the zip. Nobody needs to click — the code was reviewed here.

   It acts as the **registry GitHub App** when the `REGISTRY_APP_CLIENT_ID` variable and `REGISTRY_APP_PRIVATE_KEY` secret are set (an app installed on NarraLeaf/Plugins with Contents and Pull requests read/write), or else with a personal token in the `REGISTRY_TOKEN` secret. With neither, the run's summary gives the `register.mjs` command to run in a checkout of NarraLeaf/Plugins.

## Keeping the validator honest

`scripts/lib/plugins.mjs` is a copy of the registry's port of Studio's manifest validator. It gates releases here; the registry's copy is authoritative and checks every registration again, so a drift shows up as a refused registration rather than a broken install. Keep it in step with NarraLeaf/Plugins.

## License

The tooling is [MPL-2.0](LICENSE). Each plugin declares its own license in its `package.json`.
