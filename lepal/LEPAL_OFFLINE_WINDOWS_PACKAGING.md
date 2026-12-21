# Windows 桌面安装包 · 离线打包手册

在**全程不通外网**的 Windows x64 机器上，构建 `apps/desktop`（Electron + NSIS）安装包。

- 仓库：`D:\wang_kerui\lepal\le-pal`
- 产品版本：`0.2.2-rc.5`
- 产物：`apps\desktop\.desktop-build\targets\win-x64\unsigned-artifacts\lepal-0.2.2-rc.5-win-x64-unsigned.exe`
- 中转目录：`D:\dsh-offline`（本文所有"复制到离线介质"的内容都先落在这里）

全文分三段，按执行顺序阅读：

| 段 | 在哪台机器 | 产出 |
| --- | --- | --- |
| [1. 初始环境准备](#1-初始环境准备) | 两台机器 | 可编译的 Windows x64 工具链 |
| [2. 缓存准备](#2-缓存准备) | 联网机 | `D:\dsh-offline` 下的依赖与下载缓存 |
| [3. 离线编译打包](#3-离线编译打包) | 离线机 | 安装包 exe |

> 离线只能出 **unsigned** 包：签名包要做 DigiCert RFC3161 时间戳（`apps/desktop/scripts/windows-sign.mjs:193`），必须联网并有 EV 令牌。unsigned 包仅用于内部测试，不可发布、不参与自动更新。

---

# 1. 初始环境准备

两台机器（联网机、离线机）都必须完成本章，环境尽量同构：同为 Windows 11 x64、同仓库 commit、同 Node/pnpm 版本。

## 1.1 系统与磁盘

| 项 | 要求 |
| --- | --- |
| 系统 | Windows 10 1809+ / Windows 11，**x64**（`package-target.ts:181` 拒绝非 Windows x64 主机） |
| 磁盘 | 系统盘 ≥ 20 GB 空闲（VS Build Tools），数据盘 ≥ 40 GB（仓库 + `.desktop-build` + 缓存） |
| 权限 | 能安装 MSI/VS，能写 `%LOCALAPPDATA%` 与 `D:\` |
| 杀毒 | 建议把仓库目录、`D:\dsh-offline`、pnpm store 加入 Defender 排除项，否则依赖安装会慢数倍 |

## 1.2 工具链清单

| 组件 | 版本 | 用途 | 离线安装包 |
| --- | --- | --- | --- |
| Node.js | **24.21.0** win-x64（`engines` ≥ 24.9） | 构建主机运行时 | `https://nodejs.org/dist/v24.21.0/node-v24.21.0-win-x64.zip` |
| pnpm | **12.23.0** | 必须与根 `package.json` 的 `packageManager` 完全一致；版本不符时 pnpm 会尝试联网自取，离线直接失败 | `https://github.com/pnpm/pnpm/releases/download/v12.23.0/pnpm-win-x64.exe` |
| Git for Windows | ≥ 2.26（建议最新） | 打包会执行 `git rev-parse/status`，缺 `.git` 或 Git 直接失败；自带 openssl 可签证书 | `https://git-scm.com/download/win` |
| Python | 3.12.x x64 | 工具链（`PYTHON`），原生脚本兜底 | `https://www.python.org/downloads/windows/` |
| VS 2022 Build Tools | VCTools 工作负载 + Windows SDK | 编译安装器原生资源 `window-frame.dll`（`cl.exe`、`vcvars32.bat`） | `https://aka.ms/vs/17/release/vs_BuildTools.exe`，用 `--layout` 生成离线布局 |
| PowerShell | 7.x（可选） | 打包脚本与工具链预检；unsigned 非必需 | `https://github.com/PowerShell/PowerShell/releases` |

VS Build Tools 离线布局（联网机生成一次，约 5–10 GB）：

```powershell
D:\dsh-offline\vs_BuildTools.exe --layout D:\dsh-offline\vs-layout `
  --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --lang en-US
```

离线机安装时直接运行 `D:\dsh-offline\vs-layout\vs_BuildTools.exe`（同目录即离线源），勾选同样的工作负载。

## 1.3 安装后校验

```powershell
node -v            # v24.21.0
pnpm -v            # 12.23.0
git --version      # >= 2.26
python --version   # 3.12.x（若不在 PATH，设置 $env:PYTHON）
tar --version      # Windows 自带 bsdtar 即可
& "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" `
  -latest -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
```

`vswhere` 必须输出安装路径；为空说明缺 C++ 工具链，打包会在 `--check` 阶段直接拒绝。

## 1.4 环境准备阶段的常见坑

| 现象 | 处理 |
| --- | --- |
| `build: Node.js TypeScript type stripping is unavailable` | `NODE_OPTIONS` 里有 `--no-experimental-strip-types`，清空该变量 |
| pnpm 提示要下载 `packageManager` 指定的版本 | 本机 pnpm ≠ 12.23.0；装对版本，或 `pnpm config set manage-package-manager-versions false` |
| `vswhere: Visual Studio C++ build tools are not installed` | VS 安装时没勾 `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` 或 Windows SDK |
| `tar` 预检失败 | 用 Windows 10 1803+ 自带的 `C:\Windows\System32\tar.exe`，别装 GNU tar 覆盖 PATH |

---

# 2. 缓存准备

## 2.1 打包过程需要联网的 4 个点

| # | 阶段 | 访问目标 | 离线化方式 |
| --- | --- | --- | --- |
| 1 | 仓库依赖安装 `pnpm install` | npm registry（整个 workspace） | 预热的 pnpm store + `--offline` |
| 2 | `prepare:runtime` | nodejs.org、astral-sh/python-build-standalone、files.pythonhosted.org、Electron GitHub Release | `downloads` 里 15 个按 sha256 命名的文件 + `DSH_DESKTOP_ELECTRON_ARCHIVE` |
| 3 | electron-builder | GitHub Release：`nsis` / `nsis-resources` / `winCodeSign` | 复制 electron-builder 缓存目录 |
| 4 | `prepare:dsh` 运行时装包 | npm registry（**每次重新解析 lockfile**，无 offline 开关，见 `apps/desktop/scripts/prepare-dsh.ts:132-140`） | 本机 HTTPS npm 镜像（`DSH_DESKTOP_NPM_REGISTRY`） |

第 1–3 点已由联网机的一次完整构建产出；**第 4 点是唯一需要额外做一次预热的部分**（见 2.3）。

## 2.2 联网机现状（本轮已核对）

在联网机 `D:\wang_kerui\lepal\le-pal` 上已成功完整构建过一次：

| 项目 | 实测 |
| --- | --- |
| 产物 | `lepal-0.2.2-rc.5-win-x64-unsigned.exe`（+ `.blockmap`、`builder-debug.yml`） |
| `downloads` | 17 个文件、392.7 MB（15 个 sha256 命名资源 + Electron zip + SHASUMS） |
| 运行时装包 store | `apps\desktop\.desktop-build\pnpm-store`，36,557 个文件、735.4 MB |
| 仓库依赖 store | `D:\.pnpm-store\v11`（pnpm 12 的 store 根） |
| electron-builder 缓存 | `D:\electron-builder-cache`（不是默认的 `%LOCALAPPDATA%`，本机已改到 D 盘） |
| `.env.windows` | 仍是模板默认值：`APP_ID=com.lepal.harness`、`UPDATES_DISABLED=1`，**尚未配 `DSH_DESKTOP_NPM_REGISTRY`** |

## 2.3 唯一还需补的一步：预热 npm 镜像

`prepare:dsh` 每次都会新建工程、重新解析 lockfile，因此即使 store 已满，也必须有东西回答 npm 元数据请求。做法：在联网机上起一个 HTTPS 只读镜像，让构建走它一次，把元数据与 tarball 缓存下来。

### 2.3.1 安装 Verdaccio 与自签证书

```powershell
$Root = 'D:\dsh-offline'
New-Item -ItemType Directory -Force "$Root\verdaccio","$Root\tls" | Out-Null
npm install --prefix "$Root\verdaccio" verdaccio@6

& 'C:\Program Files\Git\usr\bin\openssl.exe' req -x509 -newkey rsa:2048 -nodes -days 3650 `
  -keyout "$Root\tls\localhost-key.pem" -out "$Root\tls\localhost-cert.pem" `
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
```

镜像必须是 **HTTPS**：`resolveNpmRegistry()` 只接受 `https:`、且不允许路径（`apps/desktop/scripts/desktop-release-environment.mjs:45-56`）。

### 2.3.2 镜像配置（联网机版本）

`D:\dsh-offline\verdaccio\config.yaml`：

```yaml
storage: D:\dsh-offline\verdaccio\storage
listen: 127.0.0.1:4873
url_prefix: https://localhost:4873
https:
  key: D:\dsh-offline\tls\localhost-key.pem
  cert: D:\dsh-offline\tls\localhost-cert.pem
uplinks:
  npmjs:
    url: https://registry.npmjs.org/
    cache: true
packages:
  '@*/*': { access: $all, publish: $none, unpublish: $none, proxy: npmjs }
  '**':   { access: $all, publish: $none, unpublish: $none, proxy: npmjs }
```

```powershell
node "$Root\verdaccio\node_modules\verdaccio\bin\verdaccio" --config "$Root\verdaccio\config.yaml"
```

### 2.3.3 让构建走镜像并预热

在 `apps\desktop\.env.windows` 末尾追加一行（**必须写文件里**，shell 环境变量会被 `loadDesktopPackageEnvironment()` 剔除）：

```ini
DSH_DESKTOP_NPM_REGISTRY=https://localhost:4873
```

```powershell
cd D:\wang_kerui\lepal\le-pal
$env:NODE_EXTRA_CA_CERTS = 'D:\dsh-offline\tls\localhost-cert.pem'
pnpm run package:desktop:win:x64:unsigned
```

跑完即完成预热（`D:\dsh-offline\verdaccio\storage` 会被填满）。

### 2.3.4 预演"无外网"镜像

1. 把 `config.yaml` 的 `uplinks` 改成 `uplinks: {}`，两个 `proxy` 改成 `proxy: []`；
2. 重启 Verdaccio；
3. 验证：

```powershell
$env:NODE_EXTRA_CA_CERTS = 'D:\dsh-offline\tls\localhost-cert.pem'
npm view --registry https://localhost:4873 "@earendil-works/pi-ai" version
```

能返回版本号说明缓存可用。**这一步不过，第三段打包必然失败。**

> 若内网已有 Nexus/Artifactory，可跳过 2.3.1–2.3.2，直接把 `.env.windows` 的 registry 指向它，并用同样方式预热。

## 2.4 复制到 `D:\dsh-offline`（离线必需项）

`.desktop-build` 下**只复制两项**，`targets\`（含已打的 tar、`dsh` 树、安装包）属于本机中间产物，不进离线包。

| 来源（联网机） | 目标（`D:\dsh-offline`） | 说明 |
| --- | --- | --- |
| `apps\desktop\.desktop-build\downloads` | `downloads\` | 17 个文件 / 392.7 MB |
| `apps\desktop\.desktop-build\pnpm-store` | `desktop-pnpm-store\` | 运行时装包 store，含 `v11\` |
| `D:\.pnpm-store\v11` | `pnpm-store\v11\` | 仓库依赖 store，`--store-dir` 指向 `pnpm-store` |
| `D:\electron-builder-cache` | `electron-builder-cache\` | `nsis-*` / `nsis-resources-*` / `winCodeSign-*` |
| `D:\dsh-offline\verdaccio` | `verdaccio\` | 含 `storage` 与可运行副本 |
| `D:\dsh-offline\tls` | `tls\` | 镜像证书 |
| `apps\desktop\.env.windows` | `env.windows` | 被 git 忽略，`git bundle` 不含它 |

对应命令（重跑安全，`/E` 不做删除）：

```powershell
$repo = 'D:\wang_kerui\lepal\le-pal'
$bd   = Join-Path $repo 'apps\desktop\.desktop-build'
$out  = 'D:\dsh-offline'

robocopy (Join-Path $bd 'downloads')        "$out\downloads"            /E /MT:32 /R:1 /W:1 /NFL /NDL /NP
robocopy (Join-Path $bd 'pnpm-store')       "$out\desktop-pnpm-store"   /E /MT:32 /R:1 /W:1 /NFL /NDL /NP
robocopy 'D:\.pnpm-store\v11'               "$out\pnpm-store\v11"       /E /MT:32 /R:1 /W:1 /NFL /NDL /NP
robocopy 'D:\electron-builder-cache'        "$out\electron-builder-cache" /E /MT:32 /R:1 /W:1 /NFL /NDL /NP
Copy-Item (Join-Path $repo 'apps\desktop\.env.windows') "$out\env.windows" -Force
```

源码用 git bundle 带走（`.git` 必须保留，否则 `readDesktopBuildCommit()` 失败）：

```powershell
cd D:\wang_kerui\lepal\le-pal
git bundle create D:\dsh-offline\le-pal.bundle --all
```

## 2.5 复制后的结构与校验

```text
D:\dsh-offline\
├─ downloads\                17 个文件（15 个 sha256 资源 + electron-v44.7.0-win32-x64.zip + SHASUMS）
├─ desktop-pnpm-store\v11\   运行时装包 store
├─ pnpm-store\v11\           仓库依赖 store
├─ electron-builder-cache\   nsis / nsis-resources / winCodeSign
├─ verdaccio\                镜像程序 + storage + config.yaml
├─ tls\                      localhost-key.pem / localhost-cert.pem
├─ env.windows               apps\desktop\.env.windows 副本
├─ le-pal.bundle             源码（含历史）
└─ vs-layout\                VS Build Tools 离线布局
```

校验要点：

```powershell
(Get-ChildItem D:\dsh-offline\downloads -File).Count          # 17
(Get-ChildItem D:\dsh-offline\desktop-pnpm-store -Recurse -File).Count   # 36557
Get-ChildItem D:\dsh-offline\electron-builder-cache | Select-Object Name # 含 nsis-*
Get-FileHash apps\desktop\.desktop-build\targets\win-x64\unsigned-artifacts\*.exe -Algorithm SHA256
```

> 复制 `pnpm-store` 时若 robocopy 返回 8（部分文件失败），先看 `_log-*.txt`：多为杀毒软件占用或超长路径；关掉扫描或重启后重跑同一条命令即可补齐（`/E` 幂等）。

---

# 3. 离线编译打包

以下全部在离线机上执行，路径与联网机保持一致。

## 3.1 安装工具链

按第 1 章安装 Node 24.21.0、pnpm 12.23.0、Git、Python 3.12、VS Build Tools（用 `D:\dsh-offline\vs-layout`），并完成 1.3 的全部校验。

## 3.2 还原源码与缓存

```powershell
robocopy E:\dsh-offline D:\dsh-offline /E /R:1 /W:1        # E: 换成离线介质盘符
git clone D:\dsh-offline\le-pal.bundle D:\wang_kerui\lepal\le-pal
cd D:\wang_kerui\lepal\le-pal
git rev-parse HEAD                                          # 必须有输出
```

缓存落位（目标位置必须与联网机一致，否则要改环境变量）：

```powershell
robocopy D:\dsh-offline\downloads              apps\desktop\.desktop-build\downloads        /E /MT:32 /R:1 /W:1
robocopy D:\dsh-offline\desktop-pnpm-store     apps\desktop\.desktop-build\pnpm-store       /E /MT:32 /R:1 /W:1
robocopy D:\dsh-offline\electron-builder-cache D:\electron-builder-cache                     /E /MT:32 /R:1 /W:1
Copy-Item D:\dsh-offline\env.windows apps\desktop\.env.windows -Force
```

`pnpm-store`、`verdaccio`、`tls` 保持在 `D:\dsh-offline\` 不动。

## 3.3 启动离线镜像

把 `config.yaml` 改为无 uplink，然后启动：

```yaml
uplinks: {}
packages:
  '@*/*': { access: $all, publish: $none, unpublish: $none, proxy: [] }
  '**':   { access: $all, publish: $none, unpublish: $none, proxy: [] }
```

```powershell
node D:\dsh-offline\verdaccio\node_modules\verdaccio\bin\verdaccio --config D:\dsh-offline\verdaccio\config.yaml
```

> Verdaccio 在某些版本下仍会尝试 uplink 并超时；若发现它不返回缓存包，用附录 C 的静态服务替代，其余步骤不变。

## 3.4 会话环境变量

```powershell
$env:DSH_DESKTOP_ELECTRON_ARCHIVE = 'D:\wang_kerui\lepal\le-pal\apps\desktop\.desktop-build\downloads\electron-v44.7.0-win32-x64.zip'
$env:NODE_EXTRA_CA_CERTS          = 'D:\dsh-offline\tls\localhost-cert.pem'
$env:DSH_TELEMETRY_DISABLED       = '1'
# 若 electron-builder 换位置，再补：$env:ELECTRON_BUILDER_CACHE = 'D:\electron-builder-cache'
```

- `DSH_DESKTOP_NPM_REGISTRY` **不在这里设**，它来自 `.env.windows`。
- 不要设置 `DSH_DESKTOP_PACKAGE_CACHE_DIR`，保持默认 `apps\desktop\.desktop-build`（`downloads`/`pnpm-store` 就在那里）。

## 3.5 安装仓库依赖（离线）

```powershell
pnpm install --frozen-lockfile --offline --store-dir D:\dsh-offline\pnpm-store
```

若报 `ERR_PNPM_NO_OFFLINE_*` / 找不到包，说明 store 不完整：回联网机重跑 2.4 的第 3 行后重拷。

## 3.6 配置与工具链预检

```powershell
pnpm run package:desktop:win:x64:unsigned --check
```

期望输出：

```text
desktop package: win-x64 would publish 0.2.2-rc.5; local configuration and toolchain valid, signing and notarization were not attempted
```

## 3.7 正式打包

```powershell
pnpm run package:desktop:win:x64:unsigned
```

成功标志：

1. 打印 `DESKTOP_PACKAGING_RECORD <run 目录>`；
2. 生成 `apps\desktop\.desktop-build\targets\win-x64\unsigned-artifacts\lepal-0.2.2-rc.5-win-x64-unsigned.exe`。

流程内含真实冒烟：payload 检查 → Host 启动 → Office DOCX/XLSX/PPTX 转换 → ASAR 完整性校验。

## 3.8 验收

```powershell
Get-FileHash apps\desktop\.desktop-build\targets\win-x64\unsigned-artifacts\*.exe -Algorithm SHA256
Get-ChildItem apps\desktop\.desktop-build\packaging-runs -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1 Name, LastWriteTime
```

再在干净虚拟机里安装、启动、打开设置页。冒烟通过 ≠ 可发布。

---

# 附录 A：运行时的 15 个资源（重建 `downloads` 用）

文件名即 sha256，无扩展名：

| 文件 | sha256 |
| --- | --- |
| `node-v24.21.0-win-x64.zip` | `158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541` |
| `cpython-3.12.14+20260901-x86_64-pc-windows-msvc-install_only_stripped.tar.gz` | `7c45c9622400d578709a9b2cddbe8124cc21d382409d9f13406d706d28e31b14` |
| `numpy-2.3.5-cp312-cp312-win_amd64.whl` | `86945f2ee6d10cdfd67bcb4069c1662dd711f7e2a4343db5cecec06b87cf31aa` |
| `pandas-3.0.1-cp312-cp312-win_amd64.whl` | `536232a5fe26dd989bd633e7a0c450705fdc86a207fec7254a55e9a22950fe43` |
| `pillow-12.3.0-cp312-cp312-win_amd64.whl` | `a2b55dd6b2a4c4b7d87ffa56bdb33fdc5fdb9a462173861a7bc097f17d91cb09` |
| `lxml-6.1.3-cp312-cp312-win_amd64.whl` | `3e9a00d1c2c30936f7add097c41afc5da6556c580909104aafd382cac92a855c` |
| `python_dateutil-2.9.0.post0-py2.py3-none-any.whl` | `a8b2bc7bffae282281c8140a97d3aa9c14da0b136dfe83f850eea9a5f7470427` |
| `six-1.17.0-py2.py3-none-any.whl` | `4721f391ed90541fddacab5acf947aa0d3dc7d27b2e1e8eda2be8970586c3274` |
| `tzdata-2025.2-py2.py3-none-any.whl` | `1a403fada01ff9221ca8044d701868fa132215d84beb92242d9acd2147f667a8` |
| `python_docx-1.2.0-py3-none-any.whl` | `3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7` |
| `python_pptx-1.0.2-py3-none-any.whl` | `160838e0b8565a8b1f67947675886e9fea18aa5e795db7ae531606d68e785cba` |
| `openpyxl-3.1.5-py2.py3-none-any.whl` | `5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2` |
| `xlsxwriter-3.2.9-py3-none-any.whl` | `9a5db42bc5dff014806c58a20b9eae7322a134abb6fce3c92c181bfb275ec5b3` |
| `typing_extensions-4.16.0-py3-none-any.whl` | `481caa481374e813c1b176ada14e97f1f67a4539ce9cfeb3f350d78d6370c2e8` |
| `et_xmlfile-2.0.0-py2.py3-none-any.whl` | `7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa` |

来源与校验和以 `scripts/primary-runtime/lock.json` 为准；也可让脚本自取：

```powershell
pnpm run prepare:primary-runtime -- --target win-x64 `
  --output D:\tmp\primary --cache D:\dsh-offline\downloads
```

---

# 附录 B：故障对照

| 现象 | 原因 / 处理 |
| --- | --- |
| `ERR_PNPM_*` / 找不到包（3.5） | store 不完整；回联网机重跑 2.4 后重拷 |
| `ECONNREFUSED localhost:4873`、`FETCH_*` | 镜像未启动 / 端口或 `url_prefix` 不一致 / 离线机仍配了 uplink |
| `self-signed certificate`、`UNABLE_TO_VERIFY_LEAF_SIGNATURE` | `NODE_EXTRA_CA_CERTS` 未设或指到了 key 文件 |
| `desktop package: ... must be set to a non-empty value` | `.env.windows` 缺 `DSH_DESKTOP_APP_ID` |
| `LePal requires DOWNLOAD_TEST_ORIGIN or ...` | 未设置 `LEPAL_PORTAL_URL` 时，`.env.windows` 需显式配置更新源，或设置 `DSH_DESKTOP_UPDATES_DISABLED=1`；设置 `LEPAL_PORTAL_URL` 会自动派生更新地址 |
| `Native installer helper compilation failed` | `cl.exe` / `vcvars32.bat` 不可用，或缺 Windows SDK |
| electron-builder 卡在下载 `nsis-*` / `winCodeSign-*` | `D:\electron-builder-cache` 未还原，或 `ELECTRON_BUILDER_CACHE` 指向错误 |
| `DSH_DESKTOP_ELECTRON_ARCHIVE does not exist` | 变量要指到 **zip 文件** |
| `desktop package: ... does not match dsh version` | `apps/desktop/package.json` 与根 `package.json` 版本不一致 |
| 签名相关报错 | 离线机不应签名；确认命令带 `--unsigned` |

---

# 附录 C：不用 Verdaccio 的静态镜像

若 Verdaccio 在无 uplink 时不返回缓存包，用下面这个只读静态服务直接托管同一份 `storage`（保存为 `D:\dsh-offline\static-registry.mjs`）：

```js
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:https'
import { join, normalize } from 'node:path'

const [root, certPath, keyPath] = process.argv.slice(2)
const listener = createServer(
  { cert: readFileSync(certPath), key: readFileSync(keyPath) },
  (request, response) => {
    // pnpm 请求：/@scope%2fname（元数据）与 /@scope/name/-/x.tgz（tarball）
    const path = decodeURIComponent(new URL(request.url, 'https://localhost').pathname)
    if (path === '/-/ping') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{}')
      return
    }
    const file = normalize(path.includes('/-/') ? join(root, path) : join(root, path, 'package.json'))
    if (!file.startsWith(normalize(root))) {
      response.writeHead(403)
      response.end()
      return
    }
    try {
      if (file.endsWith('.tgz')) {
        const stat = statSync(file)
        response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': stat.size })
        createReadStream(file).pipe(response)
        return
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(readFileSync(file))
    } catch {
      response.writeHead(404, { 'content-type': 'application/json' })
      response.end('{"error":"not found"}')
    }
  },
)
listener.listen(4873, '127.0.0.1', () => console.log('registry: https://localhost:4873'))
```

```powershell
node D:\dsh-offline\static-registry.mjs `
  D:\dsh-offline\verdaccio\storage `
  D:\dsh-offline\tls\localhost-cert.pem `
  D:\dsh-offline\tls\localhost-key.pem
```

---

# 附录 D：版本锚点

| 组件 | 版本 | 来源 |
| --- | --- | --- |
| 产品 / Desktop / dsh | `0.2.2-rc.5` | 根与 `apps/desktop` 的 `package.json` |
| 构建主机 Node | 24.x（建议 24.21.0） | `engines.node >= 24.9.0` |
| 根 pnpm（`packageManager`） | `12.23.0` | `package.json` |
| 载荷 Node | `24.21.0` | `scripts/primary-runtime/lock.json` |
| 载荷 Python | `3.12.14`（release `20260901`） | 同上 |
| 载荷 pnpm | `11.28.5` | 根 `devDependencies` |
| Electron | `44.7.0` | `apps/desktop` devDependency / `pnpm-lock.yaml` |
