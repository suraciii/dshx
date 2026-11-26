# dshx — agent instructions

Repository of DeepSeek Harness plugin bundles. Each directory under `plugins/` is one installable bundle; the template lives in `templates/plugin/`.

## Layout contract

- `plugins/<name>/` — bundle directory. Package `@dshx/<name>`, bundle row id `dshx-<name>`, English display title in sentence case, Chinese title in `locale/zh.json`.
- `package.json` — `type: module`; `dsh.bundle.patch` names `cordis.patch.yml`; `exports` cover `.`, `./client` for Web plugins, `./locale/*.json`, and `./icon`; `files` lists every runtime file.
- `cordis.patch.yml` — inserts exactly one row whose `name` is the package name.
- `locale/en.json`, `locale/zh.json` — `meta.title`, `meta.description`, optional `meta.detail`.
- `icon.svg` — original artwork, inside the package, at most 256 KiB.
- `docs/DETAIL.md` — detail page text. No raw HTML; relative links render as plain text.
- `tests/` — `node:test` files; the package `test` script runs them.

## Rules

- **No build step.** Committed ESM JavaScript is the runtime code. Do not add a compiler, bundler, or `lib/` output.
- **No runtime imports from `@deepseek-ai/*`.** Host services arrive through `ctx`; client code requires `react` from the module table only.
- **No shared internal packages.** Each bundle is installed alone from a git subdirectory or npm, so `workspace:*` dependencies and cross-plugin imports must not appear.
- **Registrations are effects.** Register every resource with `ctx.effect` / `ctx.on` and return its cleanup.
- **Keep `engines.dsh` current.** It must accept the DSH version the target profile runs; update it with the DSH floor in the same change.
- **Route visible UI text through the client locale service.** No hardcoded copy; keep `locale/*.json` in sync.
- **Fill scaffold placeholders.** `pnpm check` rejects `TODO` in `meta.title`, `meta.description`, and `docs/DETAIL.md`; run it together with `pnpm test` before proposing a commit.
- **Never edit a DSH profile directly.** Installation, removal, and enabling go through `dsh plugin` or the Plugins page. Do not install into the user's profile unless asked.

## Scaffold

```sh
pnpm new-plugin <name> [--ui] [--title <title>] [--description <text>]
```
