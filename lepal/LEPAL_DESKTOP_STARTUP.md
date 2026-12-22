# LePal Desktop 启动页

本补充文件记录 LePal 特有的 Desktop 启动界面。描述上游账号引导流程的继承版[Desktop README](../apps/desktop/README.zh.md)保持不变。

## 每次启动

每次 Desktop 进程启动后，在 Host 返回语言和主题偏好之后、工作区出现之前，打开品牌启动页。此时启动页是唯一可见窗口；工作区窗口一直隐藏到用户操作为止。

- 选择“开始使用”会打开工作区并关闭启动页。
- 未进入工作区就关闭启动页时，Windows 退出应用；macOS 保留进程驻留 Dock，再次激活应用会重建该页面。
- 取消从启动页发起的退出会重新显示该页面。
- 进入工作区后，Dock、托盘和 `lepal://open` 激活都显示工作区而不是启动页。

## 启动策略

`desktop/settings.json` 的 `startupPage` 选择页面何时出现：`every-launch`（默认）、`once` 或 `signed-out`。设置 → 通用提供同一选项，下次启动生效。`once` 读写更早的 `welcome.json` 完成记录。`signed-out` 通过本地 Host 的 `/lepal-auth/api/state` 检查 LePal 登录状态；认证不可用、请求失败或状态无效时按未登录处理，因此仍会显示页面。

## 文案

主标题为 **LePal** /ˈlə pæl/（LUH-pal），your **Le**asing **Pal**。Montserrat Medium 500 用于 LePal、Le 和 Pal，Light 300 用于其余字母，因此名称释义不需要额外字体资源。公司愿景替代继承的产品标语：中文“成为金融租赁行业的领先者”，英文“To become a leader in the financial leasing industry”。

## 进入工作区

进入操作会记录启动窗口是已经存在还是仍在打开。即使进入操作在页面加载完成前结束，工作区仍会收到 `dsh-desktop:enter-workspace`；较晚完成的打开过程会先清理过期窗口引用，再关闭窗口。

## 更新重启

Windows 安装器携带 `--updated` 重启应用时显示与普通启动相同的页面。进入工作区使用普通激活行为；壳不额外请求置前，也不启用永久置顶。其他平台遵循相同路径。

## 历史完成状态

启动时不再读取或写入 `welcome.json`。更早的一次性欢迎页留下的记录会被忽略，且不会被删除。

## 验证

Desktop 渲染、窗口、启动和主生命周期测试覆盖该界面，Conversation 标题测试覆盖使命文案。[每次启动显示品牌页的决策](../.agents/notes/implemented/feature/2026-12-07-lepal-recurring-brand-startup.zh.md)记录理由与备选方案。
