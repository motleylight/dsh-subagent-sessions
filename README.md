# 子智能体会话树 · DSH Desktop 插件

**在侧栏以子会话的形式展示子智能体。执行过程更透明，可查看、可交互。**

[下载 v0.6.3 安装包](https://github.com/motleylight/dsh-subagent-sessions/releases/download/v0.6.3/dsh-local-subagent-tree-0.6.3.tgz) · [功能演示](https://motleylight.github.io/dsh-subagent-sessions/) · [从「发现」安装](#从-dsh-的发现页安装) · [图解安装](https://motleylight.github.io/dsh-subagent-sessions/#install) · [版本兼容性](COMPATIBILITY.md)

这是为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 开发的第三方插件。适用于 Windows x64 上的 DSH Desktop 0.3.0 系列起的版本。0.3.0 之前的版本不支持。

## 从 DSH 的「发现」页安装

1. 打开「插件」，找到「实验性插件」，开启「自定义插件索引」。
2. 进入「发现」，点击「添加索引源」。如果已有其他来源，可从左上角的来源菜单进入「管理索引源」。
3. 在「源地址」中粘贴下面的地址，点击「添加」。
4. 找到「子智能体会话树」，点击「安装」。确认来源为 `motleylight/dsh-subagent-sessions`，安装完成后点击「立即启用」。

```text
https://motleylight.github.io/dsh-subagent-sessions/index.json
```

也可以用 Git 仓库添加同一个索引。两种方式任选一种。

| 字段 | 填写内容 |
| --- | --- |
| 源地址 | `https://github.com/motleylight/dsh-subagent-sessions` |
| 索引文件路径 | `docs/index.json` |
| Git 引用 | 留空，使用默认分支 |

这是作者维护的单插件索引。安装时需要能够访问 GitHub。已经通过本地安装包启用的同版本插件无需重装。DSH 的[插件索引指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.zh.md)介绍了如何管理第三方索引源。

## 在侧栏查看执行过程

展开主会话，选中一个子智能体，主窗口就能看到它的完整对话和工具调用。这里复用 DSH 的原对话，支持续聊的任务可以直接提问、补充要求。标有「只读」的一次性任务只能查看。

右键可以打开父会话、在右侧栏查看对话或切换已读状态。折叠选择会保留到下次启动。

## 消息泳道图

会话实际调用过子智能体后，主会话和子智能体的标题栏会出现「关系图」。点击打开泳道图。普通子智能体和 DSH 自带的智能体团队都适用。

每个智能体占一列，时间从上往下。绿色箭头表示任务委派，蓝色表示消息，琥珀色虚线表示任务结果。点击连线可以读到交互全文，切换 Markdown 和源码，或跳回发送方、接收方的原对话查看上下文。

[![侧栏会话列表、消息泳道图和消息详情的桌面实测截图](media/01-DSH-Subagents.png)](https://motleylight.github.io/dsh-subagent-sessions/)

## 本地安装

1. 下载 [dsh-local-subagent-tree-0.6.3.tgz](https://github.com/motleylight/dsh-subagent-sessions/releases/download/v0.6.3/dsh-local-subagent-tree-0.6.3.tgz)，保存到固定目录，无需解压。隔离网络下可以直接拷贝这个文件。
2. 在 DSH Desktop 左侧打开「插件」，点击「添加插件」。粘贴文件的完整路径，去掉两端的引号。
3. 确认来源后点击「安装」和「立即启用」。如有提示，完全退出 DSH 再打开。
4. 在「已安装插件」中找到「子智能体会话树」，确认组件状态为「运行中」。请保留原路径下的安装包。

<details>
<summary>展开查看安装截图</summary>

![从添加插件到确认运行的四步操作](media/02-DSH-Install.png)

</details>

## 数据与权限

插件通过 DSH 读取会话目录和消息索引。点开连线时才读取对应正文，弹窗在内存中保留最近 12 条正文，刷新或关闭后释放。会话索引由 DSH 管理，包含对端标识、时间和事件位置等信息，不保存消息正文。卸载插件不会主动删除 DSH 的检查点。

手动折叠和展开的偏好按会话 ID 保存在桌面端本地存储中。插件没有独立的遥测或模型服务。续聊、权限审批与模型请求沿用 DSH 的配置。可在「插件」中停用或卸载。提交问题前请隐去会话内容、标识和本地路径。

## 开发

使用 Node.js 24，依次运行 `npm ci`、`npm run build`、`npm test`。在 Windows 上使用 PowerShell 7 运行 `./bundle/pack.ps1` 生成本地安装包。源码、真实会话回归方法和升级检查见[开发说明](DEVELOPMENT.md)。

## 许可证与依赖

插件代码采用 [MIT 许可证](LICENSE)，包括 v0.6.3。DSH 和第三方依赖保留各自的许可声明。

| 依赖 | 用途 |
| --- | --- |
| [Zod Mini 4.6.6](LICENSE.zod.txt) | 在 DSH 的宿主进程中校验会话索引数据。 |
| [micromark 4.0.2 和 micromark-extension-gfm 3.0.0](LICENSE.markdown.txt) | 识别 Markdown 图片标记，保留代码块和行内代码中的原文。 |
| esbuild 0.28.1 | 只在开发时打包客户端和宿主入口。 |

安装包随附 Zod 和 Markdown 解析依赖的 MIT 声明。React、React DOM、对话界面和 Markdown 渲染组件由 DSH 提供。使用已打包的插件无需另装这些依赖。
