<!-- Pull requests target `master`. Releasing is a tag; listing a release in Studio's store is a registration pull request to NarraLeaf/Plugins. -->

## What changed?

<!-- Plugin id and one or two sentences. -->

## Checklist

- [ ] `manifest.json` and `package.json` declare the same `version`
- [ ] `yarn.lock` is committed
- [ ] `yarn typecheck` and `yarn build` pass in the plugin directory
- [ ] `node scripts/validate.mjs` passes
- [ ] Every registered blueprint node / widget type is declared in `contributes`
- [ ] Installed and tested the packaged zip in Studio

## Permissions

<!-- Every entry in `permissions` and why it is needed; say which are new. Write "none" if empty. -->

none

## Compatibility

<!-- Does this remove or rename any contributed type, or remove a pin? Those require a major version bump. -->
