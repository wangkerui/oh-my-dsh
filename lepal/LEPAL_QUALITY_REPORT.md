# LePal 仓库质量保障与修复报告

日期：2026-12-31

范围：以默认分支 `le-pal-rc` 为基线，盘点并依次运行仓库现有质量保障手段，记录本次已修复问题、剩余问题和 Windows 环境限制。

## 一、质量保障手段盘点

| 类别 | 命令 | 作用 |
| --- | --- | --- |
| 单元与集成测试 | `pnpm run test` | 运行各包测试与脚本测试 |
| 覆盖率门禁 | `pnpm run test:coverage` | CI 按源文件检查覆盖率 |
| 真实 API 测试 | `pnpm run test:e2e` | 无 `DEEPSEEK_API_KEY` 时自动跳过 |
| 进程级期望输出 | `pnpm run test:expected` | 校验 CLI、Desktop 等进程输出 |
| 录制会话快照 | `pnpm run test:snapshot` | 无密钥回放随附 profile 的模型请求与预期输出 |
| Web 集成测试 | `pnpm run test:web` | 构建 Web 后运行浏览器相关验证 |
| 快速文档检查 | `pnpm run test:docs` | 不构建的文档门禁聚合 |
| 类型检查 | `pnpm run typecheck` | 仓库类型检查 |
| 产物构建 | `pnpm run build:artifacts` | 编译 Host、Client、Desktop、Web 产物 |
| 聚合类型检查 | `pnpm run build:check` | 在最新产物上检查测试与脚本类型 |
| 静态检查 | `pnpm run lint` | 全仓库 lint；本机内存不足时执行 scoped lint |
| 重复代码检测 | `pnpm run duplication` | 跨文件 TypeScript/TSX 克隆检测 |
| 仓库卫生 | `pnpm run hygiene` | publint、workspace 约束、产品使用、依赖、NodeNext、i18n 等聚合 |
| 文档同步 | `pnpm run doc-sync` | 文档生成器、目录、链接、双语配对与站点构建 |
| 文档站点构建 | `pnpm run website:build` | VitePress 构建与死链检查 |
| CI 聚合 | `.github/workflows/ci.yml`、`scripts/run-gates.ts` | 在 CI 中复用同一批门禁 |

## 二、最终验证结果

以下结果是在已变基到最新 `origin/le-pal-rc` 的代码上复验得到的。

### 通过

- `pnpm run build:artifacts`：9 个门禁全部通过。
- `pnpm run build:check`：Host 与 Client 聚合类型检查全部通过。
- `pnpm run docs:build`：在 `NODE_OPTIONS=--max-old-space-size=4096` 下通过，5822 个内部片段引用与 213 个 raw Markdown 文件生成成功。
- `pnpm run duplication`：0 clones。
- 对 58 个变更的 TypeScript/TSX/JS/CSS 文件执行 scoped lint：0 warnings、0 errors。
- 文档与生成物门禁：`verify-config-catalog`、`verify-cordis-catalog`、`verify-doc-graphs`、`verify-export-jsdoc`、`verify-plugin-packages`、`verify-translation-pairing`（1632 对全部一致）均通过。
- 包与仓库约束门禁：`verify-locale-metadata`、`constraints`、`verify-product-use`、`verify-config-source-ownership`、`verify-plugin-entry-exports`、`verify-empty-catch`、`verify-no-unknown-casts`、`verify-package-dependencies`、`verify-client-packages` 均通过。
- 聚焦测试：32 个测试文件、434 个测试通过；`scripts/locale-dictionary-parity.spec.ts` 在单独以较长超时运行后 2 个测试通过，并行运行时因本机 I/O 竞争触发 60 秒超时。
- 本轮新增的 6 种语言技能市场字典通过 key 对称性与占位符检查。
- Windows x64 未签名桌面打包：`pnpm run package:desktop:win:x64:unsigned` 成功，版本 `0.3.0-rc.1`，构建阶段 11 个 gate 全部通过；运行时 smoke 覆盖 CLI 离线插件安装/移除、Office skills 加载与 DOCX/XLSX/PPTX 转换和计算。产物为 `apps/desktop/.desktop-build/targets/win-x64/unsigned-artifacts/lepal-0.3.0-rc.1-win-x64-unsigned.exe`，SHA256 `4498223E1175A606EBF09A049C8A1E8466C523E0E7F0B4DC23BDFFD610FE167B`。该包未签名，仅用于内部测试。

### 仍失败或未完整执行

- `verify-no-nested-ternary`：54 处发现。部分来自 LePal 分支既有代码，部分来自 `le-pal-rc` 合并后新增代码；其中有一些是 fork 全面把 `dsh` 改为 `lepal` 后，原有 baseline 的语法指纹失效，而不是新写入了对应的嵌套三元。
- `verify-typed-errors`：100 处未显式标注的内置 `Error` 使用。处理方式需要按模块决定使用 `HarnessError`、结构化错误码，或添加符合规则的局部 `/* plain-error: 原因 */` 说明；本次没有直接用扩大 baseline 的方式掩盖。
- `verify-node-next-types` 与 `verify-client-package-consumer-types`：Windows 当前用户没有创建符号链接的权限，`symlinkSync` 返回 `EPERM`，这两个门禁无法在本机完成。
- `verify-cordis-config`：`apps/cli/tests/profiles/acp/cordis.yml` 是 Git 符号链接，在无符号链接权限的 Windows 工作树上被检出为普通文本文件，因此被门禁误读为非法 Loader 数组；这是检出环境问题。
- `scripts/project-doc-site.spec.ts` 的 1 个用例（真实路径越界）同样因为 `symlinkSync` 权限失败；其余文档站点测试通过。
- 全量 `pnpm run lint` 在 8 GB 内存机器上因类型感知 lint 触发堆内存不足，未能完成；本轮使用 scoped lint 验证了全部变更文件。
- 全量 `pnpm run test` 曾在约 50 分钟后中止，主要失败来自符号链接 `EPERM`、真实 git/网络测试超时以及 locale/环境差异；未把该结果作为最终判定。
- `test:snapshot`、`test:expected`、`test:web`、`test:coverage`、`test:e2e` 未完整运行；快照夹具按 macOS/Linux 维护，e2e 需要真实 API key。修改过的 system prompt 快照已人工核对品牌文本。
- 全量 `pnpm run hygiene` 首轮为 23/34 通过；随后按单项修复并复验了相关门禁。当前仍剩上述两项既有基线债务和三项 Windows 符号链接环境阻断。

## 三、本次修复内容

### 文档与生成器

- 为 `lepalServices` 与 `lepalAuth` 服务补充文档角色、Cordis 子系统页归属、事件范围和类型链接映射，并重新生成图文档与 Cordis 目录：[gen-doc-graphs.ts](../scripts/gen-doc-graphs.ts)、[gen-cordis-catalog.ts](../scripts/gen-cordis-catalog.ts)。
- 更新中文图文档并记录双语配对：[capability-seams.zh.md](../docs/capability-seams.zh.md)。
- 修正导出 JSDoc，补齐 `lepal-auth/changed` 事件的 `@param reason`。
- 重新生成 `docs/config-catalog*.md` 与 Skill 插件包清单，保证生成型参考与源码一致。

### 配置来源与产品组合

- 细化配置来源门禁：允许通过 Cordis 上下文服务或启动环境快照读取凭据/端点，继续拒绝直接 `process.env` 和字面量凭据：[verify-config-source-ownership.ts](../scripts/verify-config-source-ownership.ts)。
- 将 WeKnora 行的环境读取迁到启动环境快照，并补充回归测试；保留最新默认分支中 WeKnora 行被 LeKnora 替代而禁用的行为：[cordis.patch.yml](../packages/bundle/web-app/cordis.patch.yml)。
- 为被 LePal 组合禁用的上游包和旧 WeKnora 配置页声明可选产品角色：[product-package-policy.ts](../scripts/product-package-policy.ts)。
- 为 5 个 LePal Client 包补充 LePal 来源仓库约束，要求保持可打包且省略公开 npm 发布配置；打包流程需要以工作区包形式打包这些依赖，因此不能直接设置 `"private": true`：[check-workspace-constraints.ts](../scripts/check-workspace-constraints.ts)。

### 包元数据与本地化

- 为 `ui-lepal-auth`、`ui-lepal-changelog`、`ui-lepal-skill-explorer`、`ui-lepal-weknora-config` 与 `lepal-services` 补齐 8 种 shipped locale 的插件元数据，并为技能市场的 75 个新 key 补齐日语、西班牙语、法语、德语、俄语、葡萄牙语翻译。
- 修正 LePal 包的文件清单与 locale 导出，使其通过 publint、包约束与客户端包检查。
- 将 `lepal-services` 与 `ui-lepal-auth` 的配置 schema 和解析实现移入内部模块，服务插件入口只保留插件类与合法的 `Config` 类型导出：[lepal-services](../packages/host/lepal-services)、[ui-lepal-auth](../packages/client/ui-lepal-auth)。
- 修复 Windows 桌面打包在运行时准备阶段因私有工作区包失败的问题：移除 5 个 LePal Client 包的 `private`，改为由工作区约束禁止 `publishConfig` 公开配置、要求 LePal 来源仓库，从而既不误发布也能被桌面打包。

### 代码与测试

- 修正测试中的 `as unknown` 断言，改用结构化的测试响应与完整的组件 props fixture。
- 重构 Skill Explorer 扫描逻辑并修复空 catch；修复默认分支新增代码中的 3 处空 catch。
- 为默认分支新增技能市场界面与 API 的镜像流程补充 jscpd 说明标记，使重复代码检测恢复为 0 clones；具体涉及市场安装页、Host/Client 共享的类型声明和技能市场路由。
- 修复 LePal 身份文案、系统提示词快照、`~/.lepal` 路径测试、React 18/19 混用、assembly 默认响应与代理 namespace、Windows asar 测试、CI workflow 环境变量、主题/语音/技能测试等问题。
- 修复 Skill Explorer 共用导入类型与表单分类过滤缺陷，提取重复路由辅助代码，清理跨文件重复实现。
- 解决变基冲突时保留了默认分支的 LeKnora 集成、LePal 访问授权服务以及 `static inject` 结构，并把本轮质量修复合入对应位置。

## 四、后续建议

1. 由领域负责人决定两项基线债务的处理策略：优先修复真正的嵌套三元和内置 `Error` 使用；对于品牌改名导致的 baseline 指纹失效，应只更新未改变行为的旧条目。
2. 在 Windows 开发机启用符号链接权限，或在 Linux/macOS runner 上执行依赖符号链接的门禁与测试。
3. 在 CI 中固定 `NODE_OPTIONS=--max-old-space-size=4096`，并对 CLI help 等冷启动命令保留足够的缓存预热或并发限制。
4. 对新增的本地化字典和技能市场文案补充不同语言的 UI 走查，尤其是长文案、占位符和布局溢出。
5. 后续合并上游或默认分支时，继续先变基再复验本轮涉及的门禁，避免旧基线指纹和品牌改名掩盖真实回归。
