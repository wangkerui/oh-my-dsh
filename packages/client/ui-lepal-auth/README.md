---
description: "Sign in to LePal through the system browser from the entry above Settings."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-auth

English | [中文](README.zh.md)

## Summary

This package adds LePal's own browser sign-in entry above the Settings entry in the sidebar footer. It opens the LePal authentication service in the system browser, receives the one-time authorization code on a loopback callback, exchanges it with PKCE on the local Host, and stores the resulting grant through the credentials service. The browser UI receives only safe account state. The shipped LePal compositions mount it as a built-in plugin.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The shipped LePal Web and Desktop compositions mount this package and expose a `Sign in` row directly above Settings, below the feedback entry. Activating the row opens the LePal account dialog. `Sign in with browser` opens the configured LePal authentication service; after the user registers or signs in there, the browser returns to the local callback and the dialog updates automatically. Accounts created on the service are stored by that service, not in LePal. `Sign out` removes the local grant and asks the service to revoke it.

### When to choose it

Choose this package when a LePal build should offer its own account sign-in through a self-hosted `lepal-auth-server`. It is not a model-provider credential flow and does not replace the model API-key settings. The package registers the `sidebar.footer.action` entry, its account dialog, the authenticated local account API, and the anonymous loopback callback.

### Minimal configuration

The shipped bundle sets `issuer` from `LEPAL_AUTH_SERVER_URL` and defaults to `http://127.0.0.1:4400`, the default origin of `lepal-auth-server`. Set the same variable in the LePal process environment, or a profile patch, when the service runs elsewhere. HTTP issuers are accepted only on loopback; use HTTPS for a remote deployment.

The Host also accepts `requestTimeoutMs` (default `15000`), `attemptTimeoutMs` (default `600000`), and `revokeTimeoutMs` (default `3000`). The browser tab and the local Host must share a machine: the Host advertises `${webServer.getOrigin()}/lepal-auth/callback`, which must be a loopback HTTP or HTTPS origin with an explicit port.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The browser half registers the `lepalAuth` dictionaries and one `sidebar.footer.action` entry with a user glyph and a portaled account dialog. Desktop calls `window.open` on the authorize URL after the local Host starts the attempt, which the existing Electron window-open handler sends to the system default browser. A plain browser preopens a tab during the click and navigates it after the start response; a blocked popup keeps the authorize link visible in the dialog. While an attempt is waiting or exchanging, the dialog polls the local state every second.

The Host registers authenticated `GET /lepal-auth/api/state` and `POST /lepal-auth/api/start`, `/cancel`, and `/logout` routes plus the anonymous exact callback `/lepal-auth/callback`. `start` creates a random state and PKCE verifier, derives the S256 challenge, and returns only the authorize URL, attempt id, phase, and expiry. The callback validates the state in constant time, consumes the single live attempt, exchanges the authorization code with the verifier at `/oauth/token`, reads `/oauth/userinfo`, and stores the grant under credential key `lepal-auth/account`. The callback HTML is a static localized completion page with no credential material.

The stored grant contains the access token, refresh token, expiry times, issuer, and display identity. These fields never appear in the route state. `getState()` refreshes an access token shortly before expiry, coalesces concurrent refresh calls so the rotating refresh token is presented once, and clears the local grant when the service rejects it. Transient refresh failures keep the grant for a later retry. Sign-out removes the local grant even if remote revocation is unreachable. The issuer is revalidated against the stored grant; a grant from another auth server is discarded.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Sidebar](../../client/ui-sidebar/README.md) — owns the footer seats around Settings.
- [Credentials](../../credentials/credentials/README.md) — owns the local grant record.
- [LePal product supplement](../../../lepal/LEPAL.md) — records the product layer and its authentication deployment.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package contributes account presentation and sign-in transport only. It adds no prompt, tool, skill, or model context.

#### KV Cache effect

None; no account state enters a model request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Loopback Host required** — the browser callback must reach the local Host, so a remote or non-loopback Web bind reports that browser sign-in is unavailable.
- **Two languages** — the entry and dialog ship English and Simplified Chinese; other locales fall back to English.
- **Separate account service** — account registration, password reset, email verification, and MFA are owned by `lepal-auth-server`; this package has no account database.
- **No model-provider integration** — LePal account state is not exchanged for model API keys, and model provider configuration remains in Settings → Models.

<a id="dev-note"></a>
### Dev Note

The companion service lives in the sibling `lepal-auth-server` directory outside this repository. Keep the loopback callback path, client id `lepal-desktop`, and `/oauth/*` field names aligned with that service and its README.
