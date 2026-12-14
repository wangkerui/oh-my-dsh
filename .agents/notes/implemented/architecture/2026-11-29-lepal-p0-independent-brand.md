# Agent Note: LePal P0 independent product identity

Status: implemented

English | [中文](2026-11-29-lepal-p0-independent-brand.zh.md)

## Problem

The fork inherits DeepSeek Harness product identity across the Web shell, desktop application, CLI, installer, user-data path, protocol handler, first-run flow, and release automation. A partial rename leaves mixed brands, colliding application identities, and unclear credential or update ownership. The earlier `le-pal-dev` attempt also mixed branding with a private model gateway, a third-party skill explorer, and broad CI rewrites, so those changes could not be reviewed or synced independently.

## Decision

P0 creates a narrow independent LePal product on the `dsh-v0.2.2-rc.5` upstream baseline. The implementation plan records the complete surface and acceptance criteria in [LEPAL_P0_PLAN.md](../../../../lepal/LEPAL_P0_PLAN.md).

The product uses LePal display copy, a dedicated Client brand occupant, LePal PWA and application artwork, an independent `com.lepal.harness` application ID, LePal Electron user data, `LePal.app`/`LePal.exe`, `lepal-*` artifacts, and only the `lepal://` protocol.

The public CLI command becomes `lepal` with no installed `dsh` alias. The TypeScript SDK reads `bin.lepal`; the Python SDK and runtime remain untouched and continue to target the upstream `dsh` developer contract, so Python support is not a P0 LePal launch surface. Package names, profile names, `dsh` manifest fields, `DSH_*` variables, internal runtime paths, SDK type names, session formats, wire protocols, and DeepSeek provider identifiers remain unchanged.

User data defaults to `~/.lepal`. LePal does not inspect or migrate `~/.dsh`; `DSH_HOME` remains the explicit override. Desktop and the CLI share the selected LePal home, while official DeepSeek Harness remains separately installable.

Startup uses a brand-only page with one Get started action and performs no account, credential, endpoint, or model-discovery operation. [Recurring brand startup](../feature/2026-12-07-lepal-recurring-brand-startup.md) owns the per-process launch policy and the removal of completion persistence. The LePal Web and Desktop compositions omit the account routes and account UI while keeping the API-key provider available for later configuration in Models.

P0 packages with updates disabled. A packaging run can opt into the shared updater with the test deployment and an explicit LePal-owned origin, which embeds the mandatory-update policy but produces no usable feed for an unsigned build; production deployments and upstream DeepSeek origins are rejected. Otherwise it writes no update feed or mandatory-update policy, performs no automatic or user-initiated check, and exposes no Web update settings. The shared updater implementation remains dormant for a future LePal-owned service. Signed builds require an explicit publisher name in addition to platform signing credentials.

All real LePal packaging paths reject `com.deepseek.*`. Windows command registration uses a LePal owner key and receipt while retaining the shared PATH mutex, so LePal and official DSH do not remove each other's commands.

## Consequences

The fork keeps upstream sync viability because it adds a product layer rather than renaming the engine. Internal DSH terminology remains visible in package names, internal paths, and developer documentation; that is intentional and signals shared engine compatibility.

The CLI rename is an externally breaking change covered by the [LePal command upgrade guide](../../../../docs/upgrade-guide/v0.2.2-rc.5/lepal-cli-command/guide.md), the [home migration guide](../../../../docs/upgrade-guide/v0.2.2-rc.5/lepal-home-directory/guide.md), and the [Desktop identity guide](../../../../docs/upgrade-guide/v0.2.2-rc.5/lepal-desktop-identity/guide.md).

Formal signed artifacts remain blocked until the legal publisher, Desktop version, Windows signing credentials, macOS Developer ID, Team ID, and notarization credentials are supplied. No signed release is claimed from an unsigned local package.

Upstream documentation is not rewritten: LePal behavior lives in the `lepal/LEPAL.md` supplement, new upgrade guides, and generated reference pages. Account and welcome modules remain in the source tree, and legacy account e2e files are skipped rather than deleted, so merges conflict mainly on the small product composition surface. Packaging, signing, and installation commands are handed to the release owner instead of being treated as locally verified.

## Alternatives considered

- Continuing on `le-pal-dev` was rejected because its branding, private gateway, bundled third-party plugin, and CI policy changes cannot be reviewed or reverted independently.
- Renaming `@deepseek-ai/dsh-*` packages and internal `DSH_*` identifiers was rejected because it breaks plugin compatibility and upstream merging without improving user-visible identity.
- Keeping the upstream account flow and API-key welcome was rejected because it depends on external `dsh://` completion pages and contradicts the brand-only entry.
- Keeping automatic updates pointed at the upstream service was rejected because LePal has no ownership of that namespace or signing identity.

## Verification

Verified by the LePal brand plugin tests, client composition boot, Desktop startup and welcome lifecycle tests, CLI built-bin acceptance, Desktop packaging tests, documentation gates, `build:artifacts`, and `build:check`. The detailed evidence and unresolved release inputs remain in [LEPAL_P0_PLAN.md](../../../../lepal/LEPAL_P0_PLAN.md).
