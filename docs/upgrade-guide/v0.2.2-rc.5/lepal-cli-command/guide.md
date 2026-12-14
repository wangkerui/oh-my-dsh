---
kind: upgrade-guide
description: "The public CLI executable changes from dsh to lepal, and no dsh alias is installed."
---

# The public CLI executable changes from `dsh` to `lepal`

English | [中文](guide.zh.md)

## Change

The CLI package now installs the executable `lepal` instead of `dsh`; no npm `dsh` executable or compatibility alias is installed. The Python SDK and runtime are unchanged and keep their own developer `dsh` command. Help, usage examples, diagnostics, the Desktop shim, and command-management UI use `lepal`. Package names, profile names, `engines.dsh`, internal runtime directories, and the `DSH_HOME` environment variable do not change.

## Migration

1. Replace every user-facing or automated `dsh` invocation with `lepal`, for example `dsh web` becomes `lepal web` and `dsh plugin --profile web list` becomes `lepal plugin --profile web list`.
2. In Desktop, use the application menu’s **Manage LePal Command…** control to install the command, and remove any old entry that points to a `dsh` executable.
3. Confirm with `lepal --version`, `lepal --profile web --help`, and `command -v lepal` (macOS) or `where lepal` (Windows). Confirm that `command -v dsh` or `where dsh` no longer resolves to a LePal launcher.
4. Scripts that must remain on the upstream product should keep calling its separately installed `dsh`; LePal does not take over that executable.
