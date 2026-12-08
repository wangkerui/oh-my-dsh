# Agent Note: LePal 每次启动显示品牌页

Status: implemented

[English](2026-12-07-lepal-recurring-brand-startup.md) | 中文

## 问题

[P0 独立品牌决策](../architecture/2026-11-29-lepal-p0-independent-brand.zh.md)把品牌页设为一次性首启，并在 Electron 用户数据中保存完成状态。产品现在要求每次启动都展示名称释义和公司愿景；持久化的跳过逻辑会在首次启动后隐藏这些品牌信息。

## 决策

启动页主标题为“LePal, your Leasing Pal”。现有 Montserrat Medium 500 用于强调 LePal、Le 和 Pal，其余字母使用 Light 300，不新增字体。公司愿景替代继承的产品标语。新会话空白页以使命作为标题，中文为“服务实体 装备未来”，英文为“Serves the Real Economy, Equips the Future”。

每次 Desktop 进程启动都会在 Host 偏好就绪后、工作区出现前显示原生品牌页。选择“开始使用”进入工作区，不保存完成状态；历史 `welcome.json` 不再读取，也不删除。进入工作区后，Dock、托盘和协议激活不会重新打开该页面。安装器重启遵循相同路径，不额外请求置前。

进入工作区时会记录品牌窗口是已经存在还是仍在打开。即使进入操作在 `loadFile` 完成前结束，工作区仍会收到 `dsh-desktop:enter-workspace`；较晚完成的打开过程会先清理过期窗口引用，再关闭窗口。

## 后果

用户每次进程启动都需要确认进入一次。关闭品牌页、启动失败、语言和主题选择以及取消退出后的恢复均保持现有行为。不执行完成状态迁移或删除。

本决策部分替代 [P0 独立品牌决策](../architecture/2026-11-29-lepal-p0-independent-brand.zh.md)中的启动策略。该记录继续指导独立应用身份、命令、数据目录、打包和文档边界。

## 考虑过的备选方案

- 拒绝保留持久化的一次性跳过逻辑，因为后续启动会隐藏品牌释义和愿景。
- 拒绝新增 Montserrat Bold 700，因为现有 Medium 500 已能提供所需强调，无需增加字体资源。
- 拒绝每次激活都重新打开品牌页，因为需求针对进程启动，而不是进入工作区后的重复打断。

## 验证

Desktop 渲染、窗口、启动和主生命周期测试覆盖文案、每次启动进入、历史状态排除、IPC 归属和打开竞态。Conversation 测试与 Web 快照覆盖使命标题。构建产物、类型检查、文档检查和真实渲染截图覆盖组合后的结果。
