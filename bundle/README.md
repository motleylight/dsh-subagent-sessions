# 子智能体会话树

子智能体以子会话形式显示在 DSH Desktop 左侧栏。展开主会话，点击子会话进入原生对话。右键可打开父会话、在侧栏查看、复制会话 ID 或执行当前会话允许的操作。手动折叠或展开后，下次启动保留选择。一次性任务只读，能否继续对话由 DSH 决定。

从会话标题栏的“关系图”或右键菜单进入消息泳道图。每列对应一个智能体，时间向下，箭头指向接收方。长列名保留首尾。点击圆角列头固定该列，再点取消。固定列不影响箭头。选中消息时，其余箭头统一变淡，收发双方列头跟随连线着色，时间列与数据行同步高亮。开启系统的减少动态效果选项可关闭切换动效。悬停或用键盘聚焦列名查看全名。阅读区分两行显示收发双方。绿色表示委派，蓝色表示消息，琥珀色虚线表示结果。点击一行查看完整正文，选择「源码」或「Markdown」。长消息优先显示源码。Markdown 中仅对图片语法转义，代码原样显示。源码和复制保留完整消息。窄窗口在图下阅读。可切换前后消息、复制、打开任务子会话，或定位消息的发送和接收记录。跳转时原对话会尽量居中显示目标，并以圆角描边标出。没有唯一匹配时会提示。定位标记在下次点击或按键时清除。可筛选任务委派、消息和任务结果，或切换到层级关系。

子智能体之间已经送达的消息也会显示。返回的实际回复显示为「任务结果」。仅包含状态的结束通知和省略回复的提示不会重复显示。

索引由 DSH 会话投影维护。首次读取较长的历史可能需要重建索引。打开泳道图后点击“刷新”获取新增记录。当前索引不保存消息正文，点击箭头时才从本地会话读取内容。弹窗保留最近 12 条正文，刷新或关闭即清空。切换视图时保留阅读位置。

## 安装与管理

将 .tgz 文件保存到长期保留的本地目录，在 DSH 的“插件”页面安装第三方插件，输入文件的绝对路径。插件管理器负责安装、启停和卸载。若桌面版提示重启，请完全退出后重新打开。已使用旧版脚本注册同一插件时，先用旧版移除脚本解除注册，避免重复加载。

## Subagents as subsessions

Expand a parent in the sidebar to open the original conversation. Use the context menu or the Map button to inspect the hierarchy and message flow. Select a column heading to highlight the lane. Select it again to clear the highlight. Select a row to read the full message and hover or focus a lane heading to read its full name. Switch between Markdown and source without reloading the message. Use the navigation buttons to read adjacent messages, open the subagent or locate the original send or receipt. If there is no unique match, the original conversation opens with a notice. Refresh the map to include new activity.
