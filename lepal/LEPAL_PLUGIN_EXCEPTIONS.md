# LePal plugin exceptions

English | [中文](LEPAL_PLUGIN_EXCEPTIONS.zh.md)

This supplement records the LePal-specific plugin surface exceptions. The inherited package READMEs, user guide, and upstream Agent Notes that describe the upstream defaults stay unchanged; this file is the source of truth for the LePal exceptions.

## Default-enabled optional bundles

New Web and Desktop profiles enable three optional bundles by default:

- `@deepseek-ai/dsh-experimental-plugin-market-bundle` (Custom plugin indexes)
- `@deepseek-ai/dsh-client-ui-connectors` (Connectors)
- `@deepseek-ai/dsh-session-auto-resume` (Session auto-resume)

They remain optional bundles in the plugin manager, so the Experimental plugins switches can still turn each one off. Desktop profiles reuse the Web template and append `@deepseek-ai/dsh-desktop-host`.

Existing Web and Desktop profiles receive each newly shipped default once. Web profile loading applies the defaults through `withDefaultOptionalBundles` in `packages/boot/app-boot/src/profile.ts`; Desktop profile preparation calls the same helper from `apps/desktop/src/project-manager.ts`. Each missing default is inserted at its template position and recorded in `dsh.profile.defaultOptionalBundles`. A bundle omitted from the profile afterward is not re-added, so switching one off persists. New profiles start with the same template order.

## Hidden official connectors catalog

The LePal Connectors tab hides the official connector catalog on the page while keeping its functionality:

- The list view shows only the Custom MCP servers section and its Import MCP servers and Add MCP server actions.
- `OFFICIAL_CONNECTORS_VISIBLE` in `packages/experimental/client-ui-connectors/src/client/connectors.ts` is `false`. `ConnectorsTab` accepts `showOfficialConnectors` to render the catalog again for an explicit composition or test.
- Connector status reads, installation, enablement, detail pages, the Host connector service, and the official connector bundles are unchanged. Only the catalog UI is hidden.

## Built-in internal plugin index

The `plugin-market-bundle` configures the `plugin-market` row with a built-in internal index source in `packages/experimental/plugin-market-bundle/cordis.patch.yml`:

```yaml
config:
  indexes:
    - https://internal-plugin-index.invalid/index.json
```

The address is a placeholder until the LePal internal index is published. Replace only that entry when the real address is provided. The index list remains a profile setting, so a user's saved sources take precedence over the bundle default.

## Verification

The [official-bundles tests](../packages/util/official-bundles/tests/official-bundles.spec.ts), [app-boot profile tests](../packages/boot/app-boot/tests/profile.spec.ts), [Desktop project-manager tests](../apps/desktop/tests/project-manager.spec.ts), [optional-bundle composition tests](../scripts/optional-bundles.spec.ts), and [Connectors tab tests](../packages/experimental/client-ui-connectors/tests/connectors-tab.client.spec.tsx) cover these exceptions.
