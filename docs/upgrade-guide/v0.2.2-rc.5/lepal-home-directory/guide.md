---
kind: upgrade-guide
description: "LePal is a standalone product whose default home is ~/.lepal instead of ~/.dsh."
---

# The default home moves to `~/.lepal`

English | [中文](guide.zh.md)

## Change

The default user-data home moves from `~/.dsh` to `~/.lepal`. LePal does not inspect, copy, merge, rename, or delete `~/.dsh`, and it displays no automatic migration prompt. `DSH_HOME` and an explicitly configured home still take precedence. The shared `~/.agents` configuration root is unchanged.

## Migration

1. To start with fresh LePal state, install LePal, launch it once, and use the new home. Existing `~/.dsh` data remains untouched.
2. To reuse a copy of existing data, back up `~/.dsh` first. Then copy it to `~/.lepal` while LePal and the upstream product are both closed. Do not rename or delete the source directory.
3. Alternatively, set `DSH_HOME` to the absolute path of a dedicated copied directory before launching LePal. Do not point LePal at a directory that either product is still using.
4. Confirm the selected home by creating a Session and checking that its files appear below the intended directory. Confirm that `~/.dsh` still exists unchanged.
