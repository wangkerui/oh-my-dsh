# LePal desktop update server

English | [中文](LEPAL_UPDATE_SERVER.zh.md)

This guide specifies the HTTP service that a LePal Desktop installation needs for automatic updates. The Desktop client already contains the behavior described here; the missing part is the service that serves the feeds, packages, and mandatory-update decisions. Treat this document as an implementation specification for that service, not as a description of a deployed endpoint.

The client behavior is owned by [Desktop updates](../apps/desktop/README.md#updates), [Desktop publication](../apps/desktop/publishing/README.md), and [mandatory update policy](../apps/desktop/README.md#mandatory-update-policy). LePal packaging restrictions are recorded in [LEPAL.md](LEPAL.md).

## Current capability and code-change boundary

LePal packages default to `DSH_DESKTOP_UPDATES_DISABLED=1`. Such a package contains no update feed, no mandatory-update policy, and no update check entry. A LePal package can enable the shared updater only when `DSH_DESKTOP_AUTO_UPDATE_ENV=test` and both the update origin and policy configuration name explicit LePal-owned HTTP(S) origins; unsigned Windows and macOS packages are supported. The `production` deployment is fixed to `https://download.deepseek.com`, and LePal packaging rejects it.

| Goal | Client or packaging code change | Required work |
|---|---|---|
| Internal pilot using the existing updater | None | Enable the test deployment, keep one release ID, and implement the endpoints below; unsigned Windows/macOS packages and HTTP test origins are supported |
| Internal production service with stable URLs | Required | Add a configurable LePal production origin, accept a LePal production deployment, and use anonymous production policy |
| Publish from this repository to an internal HTTP server | Required or external tooling | The `upload:*` commands write Tencent COS only; replace that transport or upload with separate release tooling |

### Unsigned builds and plain HTTP

- Unsigned Windows packages use the shared NSIS updater without publisher verification. Unsigned macOS packages use the ZIP replacement updater: Desktop extracts and verifies the feed ZIP, stages the bundle beside the installed application, then swaps it after the process exits and relaunches it. Local unsigned defaults keep updates disabled unless the platform release file explicitly sets `DSH_DESKTOP_UPDATES_DISABLED=0`; macOS ZIP replacement requires a writable application parent directory.
- The test deployment accepts HTTP(S) origins for the update, policy, page-origin, and login-origin configuration; production remains HTTPS. Plain HTTP with unsigned packages has no transport or publisher authentication, so use it only on trusted test networks.

### Enable the test deployment now

Set these values in the target platform's release configuration (`.env.macos` or `.env.windows`, or the selected machine preset). Packaging reads release fields from those files, not from shell variables.

```sh
DSH_DESKTOP_UPDATES_DISABLED=0
DSH_DESKTOP_AUTO_UPDATE_ENV=test
DSH_DESKTOP_UPDATE_CHANNEL=stable
DOWNLOAD_TEST_ORIGIN=https://updates.intranet.example
DOWNLOAD_TEST_RELEASE_ID=0123456789abcdef0123456789abcdef
DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN=https://updates.intranet.example
DSH_DESKTOP_MANDATORY_UPDATE_CONFIG={"allowedAuthOrigins":["https://sso.intranet.example"],"allowedPageOrigins":["https://updates.intranet.example"]}
DSH_DESKTOP_PUBLISHER_NAME=Your legal entity
```

- Both origins must be absolute HTTP(S) origins without credentials, path, query, or fragment; production requires HTTPS. A `deepseek.com` host or its subdomain is rejected.
- `DOWNLOAD_TEST_RELEASE_ID` must contain 32 lowercase hexadecimal characters. It becomes part of the feed URL embedded in the package. Every later version offered to the same installed client set must use the same ID; a replaced package with a different ID points to a different feed and does not update the old installation.
- The test policy requires a nonempty `allowedAuthOrigins` array. The same JSON object may also define `allowedPageOrigins`, `intervalMs`, `timeoutMs`, `maxBackoffMs`, and `jitter`. Packaging rejects `origin` and `authentication` inside this JSON.
- Signed LePal packages also require `DSH_DESKTOP_PUBLISHER_NAME` and the platform signing credentials. Unsigned builds can enable updates through the test deployment when their platform file sets `DSH_DESKTOP_UPDATES_DISABLED=0`; local unsigned defaults keep updates disabled.
- `DSH_DESKTOP_UPDATE_CHANNEL` sets the channel marker embedded in the package and the default runtime channel. Settings → General also offers Stable and Development without unlocking and Nightly after the unlock sequence. Every channel a user can select must have a feed; the serialized feed selections are described below.

### Code changes required for internal production

A production-grade internal service needs these changes in the shared Desktop code. The current implementation does not contain them.

1. `apps/desktop-publisher/src/desktop-auto-update-environment.mjs` hardcodes the production origin. Add a LePal-owned production origin selected by configuration; keep rejecting upstream DeepSeek origins and paths.
2. `apps/desktop/scripts/desktop-package-environment.mjs` rejects the production deployment for `com.lepal.harness`. Allow production for that application identity only with an explicit LePal-owned origin.
3. The production policy is anonymous and uses `DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN`; the current packaging already requires that origin. Verify the LePal build reaches this path after the production update support is added.
4. Publication needs a transport for the internal store. The current uploader uses `cos-nodejs-sdk-v5` against Tencent COS in `ap-beijing`; it cannot write an arbitrary HTTP server without a new transport or a separate uploader.
5. The fixed installer aliases are inherited `dsh-latest-*` names under `/desktop/`. Renaming them to LePal names is a separate client and publishing change; feed-based updates do not depend on those aliases.

## Client request surfaces

The client makes independent requests to three surfaces. The update origin and policy origin may be the same host, but their configured origins are separate settings.

| Surface | Request | Authentication |
|---|---|---|
| Feed metadata | `GET {updateOrigin}/{feedPrefix}/{channel}{suffix}.yml` | None |
| Package and blockmap | `GET` or `HEAD {updateOrigin}/{binaryPrefix}/{filename}` | None |
| Mandatory policy | `GET {policyOrigin}/api/v0/check_client_update?scenario={scenario}` | Anonymous for production; gateway cookies for test |
| Fixed installer alias | `GET {updateOrigin}/desktop/{alias}` | None; optional archive path |

### Object prefixes and feed filenames

The update origin must be an HTTP(S) origin without a path; production requires HTTPS. The paths below are relative to that origin.

- The test deployment prefix is `dsh-desk/<release-id>`. The production prefix is `dsh-desk`. Keep the literal `dsh-desk` segment; it is part of the URL embedded by the client and is not configurable per deployment.
- The target is `mac-arm64`, `mac-x64`, or `win-x64`. The inherited `linux-x64` target supports only the test nightly feed.
- `feedPrefix` is `<prefix>/feeds/<target>`. `binaryPrefix` is `<prefix>/bin/<target>/<channel>` for `stable` and `develop`; for `nightly` it is `<prefix>/bin/<target>`.
- The platform suffix of a feed filename is empty for Windows, `-mac` for macOS, and `-linux` for Linux. The feed is `<channel><suffix>.yml`.
- Examples: Windows stable uses `feeds/win-x64/stable.yml`; macOS arm64 stable uses `feeds/mac-arm64/stable-mac.yml`; Linux x64 nightly uses `feeds/linux-x64/nightly-linux.yml`.

| Target and channel | Feed path (test deployment) | Payload path (test deployment) |
|---|---|---|
| Windows x64 stable | `/dsh-desk/<release-id>/feeds/win-x64/stable.yml` | `/dsh-desk/<release-id>/bin/win-x64/stable/lepal-<version>-win-x64.exe` |
| macOS arm64 stable | `/dsh-desk/<release-id>/feeds/mac-arm64/stable-mac.yml` | `/dsh-desk/<release-id>/bin/mac-arm64/stable/lepal-<version>-mac-arm64.zip` |
| macOS x64 develop | `/dsh-desk/<release-id>/feeds/mac-x64/develop-mac.yml` | `/dsh-desk/<release-id>/bin/mac-x64/develop/lepal-<version>-mac-x64.zip` |

Production removes `<release-id>` from both paths. The feed must reference the payload URL for its own target.

### Feed metadata response

The feed is one YAML document. The existing uploader starts from the electron-builder-generated metadata file, replaces the payload URL with an absolute URL, and publishes it under the channel filename. A server that generates the feed must produce the fields the updater consumes.

```yaml
version: 0.2.1
files:
  - url: https://updates.intranet.example/dsh-desk/0123456789abcdef0123456789abcdef/bin/win-x64/stable/lepal-0.2.1-win-x64.exe
    sha512: <base64 SHA-512 of the payload>
    size: 123456789
path: https://updates.intranet.example/dsh-desk/0123456789abcdef0123456789abcdef/bin/win-x64/stable/lepal-0.2.1-win-x64.exe
sha512: <base64 SHA-512 of the payload>
releaseDate: '2026-12-17T08:00:00.000Z'
stagingPercentage: 10
```

- `version` is the packaged Desktop version in complete SemVer, including prerelease identifiers.
- `files` contains exactly one entry for the target update payload. Its `url` is an absolute HTTP(S) URL, `sha512` is the base64 SHA-512 digest of that payload, and `size` is its byte length.
- `path` and the top-level `sha512` are legacy fields still consumed by the updater. The existing publication sets `path` to the absolute payload URL and preserves the digest. Keep both fields.
- `releaseDate` is optional. `stagingPercentage` is optional and limits the eligible installation percentage; omit it to offer the version to all installations.
- Serve the document with HTTP 200 and a YAML content type. Require no authentication and do not redirect. Do not cache it for long; a stale feed delays update discovery. A `404`, `5xx`, timeout, or invalid YAML fails the check.
- Publish in this order: payload and blockmap first, then the feed. Never point the feed at missing or unverified bytes. Retain old versioned packages and blockmaps for clients that are still installing.
- The client compares the feed version with the installed version using SemVer and offers only versions greater than the installed one. Publishing a lower version does not downgrade. Prerelease versions are accepted.

### Package and blockmap response

- Serve the exact payload bytes referenced by `files[0].url`. The Windows payload is the NSIS `.exe`; the macOS payload is the `.zip` (signed for release builds, unsigned for internal test builds); the Linux payload is the AppImage. The macOS `.dmg` is a manual installer, not the update payload.
- Return `Content-Length` and `Accept-Ranges: bytes`. Honor `Range` with HTTP 206 and `Content-Range`; differential updates request byte ranges from the payload and its blockmap. The blockmap URL is the payload URL followed by `.blockmap` (`...zip.blockmap` for macOS and `...exe.blockmap` for Windows). The uploader publishes it at the same binary prefix.
- Do not authenticate these requests and do not require cookies, CORS, or an interactive browser challenge. Do not alter bytes after the feed publishes their digest.
- Serve versioned payloads with long-lived caching. Retain at least the previous version needed by a differential update. The updater verifies SHA-512 and reports a checksum failure instead of installing corrupt bytes.
- Stream responses without buffering delays. The client fails a request after 60 seconds without response headers or response bytes; downloads have no total duration deadline. Interrupted downloads require a new user action, so avoid idle timeouts at proxies.
- The optional fixed installer aliases are `/desktop/dsh-latest-macos-arm64.dmg`, `/desktop/dsh-latest-macos-x64.dmg`, and `/desktop/dsh-latest-windows-x64.exe`. If served, return the installer with `Content-Disposition: attachment; filename="<versioned installer name>"`. These aliases are not read by the updater feed.

## Mandatory update policy API

The policy endpoint returns the mandatory-update decision for the installed client. It does not advertise a target version, select a package, or replace the feed. The client checks it independently of the update feed.

```http
GET /api/v0/check_client_update?scenario=launch HTTP/1.1
Host: updates.intranet.example
x-client-platform: desktop-win
x-client-version: 0.2.1
x-client-bundle-id:
x-client-locale: zh_CN
x-client-timezone-offset: 28800
x-client-arch: x64
x-client-update-channel: stable
x-client-bundled-dsh-version: 0.2.1
```

Desktop sends every listed header on every policy request. The values describe the installed application; `x-client-bundle-id` is always empty. Validate platform, architecture, channel, and SemVer values. Missing or invalid required values must produce an explicit error, never a no-force decision.

| Scenario query | Trigger |
|---|---|
| `launch` | Application startup |
| `periodic` | Scheduled poll after the interval or backoff |
| `manual` | User-initiated check or mandatory-update refresh |
| `foreground-or-resume` | Window foreground or system resume |
| `channel-change` | Successful channel selection |
| `login-return` | Return from the test login window |

The server may log the scenario or ignore it. It must not change a decision for otherwise identical client headers only because the scenario changed.

No-force response (HTTP 2xx, `application/json`):

```json
{
  "code": 0,
  "msg": "",
  "data": {
    "biz_code": 0,
    "biz_msg": "",
    "biz_data": null
  }
}
```

Mandatory response (HTTP 2xx, `application/json`):

```json
{
  "code": 40005,
  "msg": "Client version too low",
  "data": {
    "show_content": {
      "title": "Update LePal",
      "detail": "This version is no longer supported. Download and install the new version."
    },
    "desktop_app_link": "https://updates.intranet.example/download"
  }
}
```

- The client checks the top-level `code`; `40005` is a response-body value, not an HTTP status. The client treats `40005` as blocking even when the message fields are absent: `data.show_content.title` (up to 256 plain-text characters) and `data.show_content.detail` (up to 16,384 plain-text characters) replace local fallback copy when valid, and `data.desktop_app_link` must be an HTTPS URL of at most 2,048 characters whose origin is listed in `allowedPageOrigins`.
- A valid no-force response has top-level `code: 0`, `data.biz_code: 0`, and `data.biz_data: null` on an HTTP 2xx response. It clears a previously established block.
- An absent or disallowed `desktop_app_link` does not clear a block; the client omits the external-page action. Keep the block until a request matches the current decision.
- Any other status, body, parse failure, or timeout leaves an existing block in force and records an unavailable error. A service error must never look like success, because success can clear a block.
- Evaluate the current client on every request. Match platform, architecture, channel, complete Desktop version, and bundled dsh version using server-owned ranges and SemVer comparison. Do not infer a downgrade trigger from a lower version. Do not persist blocks; a process restart performs a fresh check.
- A server may always return the no-force response. If it enables a mandatory decision, publish the resolving feed and package first and include a working approved download page; otherwise the client can be blocked without a usable route.
- Use `Cache-Control: no-store`. Do not share a policy response across client versions, platforms, architectures, channels, or login states based only on the URL.
- The client polls every 600,000 ms by default with up to 20% jitter and backs off to one hour after failures. Size capacity for recurring checks from every online installation, not only for the periodic interval; 100,000 online clients average roughly 167 requests per second before startup, manual, and resume triggers.

## Test deployment authentication

The test deployment's policy authentication mode is `feishu-test`. The client sends policy requests with gateway cookies from a dedicated Electron session. The feed and package requests never use that session or those cookies.

- To request login, return HTTP 401 with `{"error":{"code":"UNAUTHENTICATED"}}`. The client offers login only when the local `updates.allowTestAuthPopupWindow` setting is `true` (default `false`) and only for user-initiated checks and the initial startup check. With the setting disabled, the authentication error remains and an existing block is retained.
- The login window opens the policy origin's `/` in a sandboxed window. Navigation is allowed only to the policy origin and the origins in `allowedAuthOrigins`. Reaching `/` or `/feishu_auth_callback` on the policy origin completes login; the client then sends a fresh policy request. Cookies belong to that process and are discarded when it exits.
- Policy requests reject redirects. The policy route must return JSON directly; do not redirect it to a login page.
- If the internal server does not require login, never return 401 `UNAUTHENTICATED`. Return the normal policy JSON for anonymous requests. Packaging still requires a nonempty `allowedAuthOrigins` array of valid HTTP(S) origins in the test deployment. A real SSO origin is required only if login is actually offered.

## Publishing interface

The server must make objects visible at the public paths above. It may receive them from object storage, a file system, or an internal upload API. The Desktop client never calls the publishing interface.

The repository's `upload:*` commands currently write Tencent COS and cannot target an arbitrary HTTP endpoint. For an internal HTTP server, add a transport or upload with separate release tooling. If the server provides its own write interface, keep it on an internal authenticated route and satisfy the following operations.

| Operation | Contract |
|---|---|
| `PUT /internal/v1/objects/{key}` | Authenticated streaming upload. Require `Content-Length` and verify `Content-MD5` or the feed's SHA-512. Accept only keys under the configured `dsh-desk` prefix. Return 201 on create, 200 on an identical retry, 409 for a conflicting overwrite of an immutable versioned object, and 400 for invalid keys. |
| `HEAD /internal/v1/objects/{key}` | Return 200 with `Content-Length` and `X-Object-Sha512` for an existing object, or 404. Use this for publisher readback before feed publication. |
| Feed replacement | Write the feed only after every referenced payload and blockmap exists with the expected size and digest. Serialize replacements per target and channel. Reject a version lower than the current feed version unless an operator explicitly rolls back. |

- Artifacts and blockmaps are immutable; the feed is the mutable publication point. Never rewrite a versioned payload whose digest has already appeared in a feed.
- Keep internal write credentials out of client-visible configuration, packaging artifacts, logs, and browser-accessible routes. Client feed and package routes must remain unauthenticated.
- If the server is an object store or CDN with no HTTP publish route, define the same checks in the release pipeline. The public paths and publication order remain the contract.

## Operations and acceptance

- Production requires an HTTPS certificate trusted by the managed desktop images, including any corporate root certificate. Test deployments may use HTTP; prefer HTTPS with a trusted CA. The client rejects untrusted HTTPS certificates; an internal hostname alone is not sufficient.
- Monitor feed availability and freshness, package GET and range success, policy latency and error rates, and publication failures. Alert on feed 404/5xx, digest mismatches, and policy errors.
- Keep feeds uncached or short-lived with explicit purge on publication. Cache versioned bodies aggressively. Confirm that proxies and CDNs preserve `Range`, `206`, `Content-Range`, and `Content-Length`, and that no gateway buffers responses long enough to trigger the 60-second idle deadline.
- Accept the service when a package (signed or unsigned) built with the settings above embeds the internal update origin and policy origin, makes no request to DeepSeek hosts, and passes end-to-end checks on Windows x64 and macOS arm64/x64 for discovery, download, hash verification, signed-code verification when applicable, restart, and data retention. Verify a lower feed version does not downgrade, a bad digest is rejected, feed and policy failures retain the documented behavior, and the server delivers feeds for every user-selectable channel.
- The local `test:updates:local` qualification uses a loopback server and does not validate a deployed internal service or real installer replacement. Perform the installed upgrade acceptance on the target platforms before enabling production traffic.
- For an isolated packaged self-test, set `DSH_DESKTOP_USER_DATA_DIR` to a private directory and `DSH_HOME` to a private data home; packaged launches honor the user-data override and skip default protocol registration. Place an unsigned macOS test copy in a user-writable directory so the ZIP updater can stage and replace it.
