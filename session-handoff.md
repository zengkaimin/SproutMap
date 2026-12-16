# Session Handoff

## 当前目标
- 实现 Obsidian 原生插件 **Sprout Map**（`sprout-map`）：使用 Pele（`pele/core` + `pele/diagrams/mindmap`）将标准 Markdown 多级列表实时渲染为 MindNode 风格思维导图，并支持双向编辑回写、零新格式。

## 完成标准
- 纯 Obsidian 原生接口（`TextFileView`、`Menu`、`Notice`、`PluginSettingTab`、`registerHoverLinkSource` 等）+ `pele` 渲染引擎
- 不创建任何新文件格式，保留 frontmatter、周边正文、缩进风格、任务复选框、有序列表与续行备注
- `npm run build`、`npm run lint`（0 errors）、`npm test` 全部通过

## 不做
- 不劫持 `.md` 默认打开方式（保持 Markdown 默认体验，按需一键切换或分屏同步）
- 不引入第三方 UI 框架或自定义文件格式

## 已完成
- [x] Markdown 多级列表双向解析/序列化/树操作/内联文本与链接解析（`src/model/`）
- [x] Pele `mindmap` 渲染封装与 MindNode 视觉装饰（`src/render/pele-renderer.ts`）
- [x] 平滑缩放平移视口（`src/view/viewport.ts`）与 IME 友好行内编辑浮层（`src/view/editor-overlay.ts`）
- [x] 思维导图编辑操作与空间方向键导航（`src/view/map-operations.ts`）
- [x] `TextFileView` 双向同步视图、拖拽改父级、右键菜单、悬浮工具栏、撤销重做（`src/view/sprout-map-view.ts`）
- [x] 命令、Ribbon、右键菜单、设置页与 4 套明暗配色（`src/main.ts`、`src/commands/index.ts`、`src/settings.ts`、`styles.css`）
- [x] `manifest.json`、`package.json`、`versions.json`、`README.md` 更新（`author: zengkaimin`、`minAppVersion: 1.8.7`）
- [x] 与 `obsidian-csv-deck` 家族化视觉与交互动态对齐（34 枚 Linear 几何双色调 `.sm-duo` 图标、快捷键速查弹窗 `?`、桌面端原生状态栏统计、复制成功 `is-copied` 微动效、统一色彩层级与曲线动画）
- [x] 键盘导航复用 SVG 和加号，连续新增只提交一次，编辑器由 CSS Grid 自动适应输入内容。已更新并重载 knowledge_base 桌面插件。
- [x] 触摸手势限定在导图内容区，接入原生按钮、窗格菜单和安全区变量，按分屏宽度收纳操作。已重载 knowledge_base 桌面插件并核对笔记内容和撤销记录。
- [x] ~~选中主题的 × 删除按钮~~、~~+ 放在折叠徽标下方~~：已被下方“节点控件精简”取代。触摸时以手指中心下的控件为准（elementFromPoint）仍保留。
- [x] 单元测试（79/79 通过）、生产构建（`main.js`）、ESLint 检查（0 errors，设置页有 1 条既有警告）
- [x] UI 打磨：工具栏移入顶栏不再被状态栏遮住；提示条和空状态按状态栏避让；`#tag` 改为节点内彩色标签块；首次打开按真实尺寸重新居中；新窗格文字宽度漂移自动重排；备注浮层跟随节点、靠底部时翻到上方并避开状态栏；手机端备注打开后把主题移到浮层下方；手机首次打开单侧导图时中心主题靠边、分支铺满；快捷键弹窗加宽并精简文案；手机标签胶囊视觉 32px、触控区仍为 44px。
- [x] 分屏双向定位（`src/view/editor-link.ts` CM6 扩展 + `src/model/line-index.ts`）：导图选中 → Markdown 高亮并滚动；Markdown 光标 → 导图选中（折叠内的主题选中折叠祖先）。
- [x] 导图内查找 ⌘F（`src/model/search.ts`、`MapSearchBar`）：view Scope 覆盖 Obsidian 的 Mod+F，回车/Shift+回车逐个定位，搜索打开的折叠在结果移走或关闭时重新折叠。
- [x] 备注框拼写检查跟随 Obsidian 设置；Tab 焦点顺序与焦点环实测。
- [x] 重新解析笔记后用 `src/model/remap.ts` 把选中、折叠、当前搜索结果映射到新 id（分屏输入不再让导图跳回根节点）。
- [x] MindNode 式导图样式面板（工具栏画笔按钮，`src/view/style-panel.ts`）：样式页（主题外观、字号、最大宽度）、布局页（6 种布局、间距紧凑/标准/宽松、分支曲线/直角、粗细均匀/渐细）、配色页。每篇笔记单独保存到 `data.json` 的 `noteStyles`（旧 `noteLayouts` 自动迁移），设置页只管默认值，“恢复默认”清除该笔记覆盖。非 Pele 布局或非标准间距由 `src/render/layout.ts` 重排（标准间距逐像素复现 Pele，`tests/layout.test.ts` 对照真实 Pele 验证）。桌面浮层、窄窗格拉伸、手机底部抽屉（44px 触控）。
- [x] 工具栏重排（`buildToolbar`、`openMoreMenu`、`updateFoldUi`）：查找、撤销 ｜ 缩放胶囊（`72% ⌄`，菜单含放大/缩小/自适应/实际大小）、专注、展开/折叠合一按钮（有折叠分支时为“展开全部”，否则“折叠全部”，图标切换带 200ms 动效）、样式 ｜ 分享、更多。`sm-tool-wide`（≤640 隐藏：缩放、分享、分隔线）和 `sm-tool-mid`（≤460 隐藏：专注、展开折叠）按窗格宽度让位，“更多”菜单按按钮是否可见补上被隐藏的操作。快捷键提示条改为左下角 `? 快捷键` 小胶囊，悬停或键盘聚焦时展开常用按键，点击打开速查；工具栏不再有帮助按钮。
- [x] 分屏联动高亮打磨：Markdown 里对应行去掉左侧色条，改为从列表符号（或任务复选框）起的描边块，用主题圆角 `--radius-s`、7% 主题色底和 40% 主题色细描边，180ms 淡入（减少动效时关闭）。`editor-link.ts` 的 `linkedInset` 插件测量可见列表符号位置写入 `--sm-linked-inset`，嵌套、任务、源码模式都对齐。和主题自带的当前行底色（如 flexoki 片段给 `.cm-active` 加 6% 主题色）区分得开。
- [x] 多语言补全（`src/i18n.ts`、`src/ui/keys.ts`、`tests/i18n.test.ts`）：新增繁体中文表（`zh-TW`/`zh-HK`/`zh-Hant` 走繁体，其他语言回落英文）；“新建思维导图”示例分支、空主题/未命名/备注标题兜底文字改走翻译；快捷键速查描述并入翻译表；工具栏、查找、备注底栏、快捷键胶囊的按键用 `formatKeys`/`withKeys` 按平台显示（Apple 键盘 `⌘⇧F`，其他 `Ctrl+Shift+F`），翻译文本里不再写死 ⌘ 等符号；英文状态栏单复数（`tCount`）。快捷键胶囊加 `max-width` 并让放不下的按键整个换到被裁掉的第二行。

- [x] 节点控件精简（参考 MindNode，用户批准全部 4 项 + 手机删除按钮）：去掉画布 ×，删除改走 ⌫/Delete、右键、长按、手机底栏新增“删除”（中心主题时禁用），快捷键胶囊加“⌫ 删除”。折叠改为分支起点的圆点（`circle.sm-collapse-dot`，居中在节点边框上，分支色，悬停/选中才显示且隐藏时不可点），折叠后为同色描边计数小圆。+ 改为分支色描边圆，选中时在虚化短分支末端；有可见子节点时放在分支分叉处、止于最近子节点前（`reach`），否则越过折叠控件向外。几何在渲染第 4 步按布局算好存进 `NodeLayout.addHandle`（`branchAxis`/`collapseGeometry`/`addHandleSpec`，紧凑布局用右侧，放射布局沿离根方向）。备注徽标去掉圆底和阴影，改为节点右上角外侧的浅灰小图标。导出 SVG/PNG 里折叠计数也改为分支色描边。

- [x] 移动端导出（用户选：手机走系统分享面板，电脑保持下载）：原来 PNG/SVG 都靠 `<a download>`，Obsidian 手机端网页容器不处理，文件不知去向却仍提示“已导出”。新增 `src/view/export-delivery.ts` 的 `deliverExport`：电脑照旧下载；手机用 `navigator.share({ files })` 弹系统分享，用户取消则什么都不做，不支持分享或被拒（如渲染太久、点击的用户激活过期 NotAllowedError）时按附件设置存进库（`getAvailablePathForAttachment` + `createBinary`），提示“已保存到 路径”，点提示打开文件。`tests/export-delivery.test.ts` 6 项。

- [x] 滚轮快速缩放渲染修复：Chromium 在 Obsidian 全局 `text-rendering: optimizeLegibility` 下会缓存并放大旧缩放级别的 SVG 字形位图，快速滚轮时文字以错误尺寸合成、直到重绘失效才恢复（实测快速往返缩放中标签偏差 22.9%）。`.sprout-map-stage` 改用 `geometricPrecision` 后字形按当前 CTM 精确重绘，48 组往返缩放探针偏差降到 0.5%、无错帧，0.62 倍截图文字贴合节点框。回归入口：`tests/gestures.test.ts` 覆盖视口，字形行为靠 Obsidian 内探针实测。

- [x] 修复“放一会儿再移动就错位”：根因是窗格隐藏（display:none，如后台标签页里 Obsidian Sync 拉来改动触发 setViewData → renderMap）时 Chromium 的 getBBox 返回 0，无框叶子主题的盒子冻成 44×28 最小值，自定义布局按错误盒宽把子主题放得太靠左，可见后文字按真实宽度绘制就压到父主题；原来的自愈检查只比对文字度量（可见后已一致）发现不了。修复：渲染时 getBBox 为 0 改用 canvas 文字度量估算盒宽（`measureTextWidth`）；`scheduleTextCheck` 增加 `hasStaleLabelBoxes`（可见后比对每个节点盒宽与标签实际 getBBox 宽度，正常盒子有 ≥16 单位余量）和 `renderedWhileHidden` 标记，切回标签页/尺寸变化时自动重渲染精确修正。`tests/text-check.test.ts` 4 项。

## 未完成
- [ ] 完成移动端与桌面端人工交互验收。

## 未验证
- [ ] 移动端导出：iOS/Android 真机上分享面板能否弹出、大图渲染后用户激活是否过期（过期会退回存库）都未测，只有单元测试。电脑端实测：导出触发 Electron 下载事件（_sprout_map_e2e_test.png，image/png，230 KB），Obsidian 没有自己的下载处理，按 Electron 默认会弹系统“存储”对话框（测试时拦截取消，没让对话框弹出）；“已导出”提示在选择保存位置前就出现，用户选择保持现状。
- [ ] 节点控件精简：只在桌面 Obsidian 实测（6 种布局 × organic/card × 紧凑/标准间距无重叠；鼠标命中 +、圆点、折叠计数；深浅色截图）。真机触摸、pill 外观、宽松间距、导出文件里的折叠计数未实测；测试笔记没有带备注的主题，备注图标只看了截图。
- [ ] 多语言：Obsidian 语言在会话内固定，只实测了简体中文界面；繁体中文和英文界面靠单元测试（每个键三种语言都有译文、繁体表无简体字、无写死 Mac 符号）。Windows/Linux 键名只在 macOS 上用替换文本量过宽度（英文 + Ctrl 键名在 660px 窗格隐藏最后一个按键，700px 起全显示）。“新建思维导图”未在库里实际新建（避免同步产生文件）。
- [ ] iOS 和 Android 原生侧栏手势与软键盘、物理键盘与系统中文输入法、触控板手势及分屏写盘联动。浏览器触摸模拟无法验证原生容器拦截手势。
- [ ] 真机：iPad 分屏双向定位、外接键盘 ⌘F、搜索框输入法与软键盘、手机“在旁边打开 Markdown”（仅在桌面手机模拟中验证过切到新标签）、备注拼写检查。
- [ ] 样式面板：真机底部抽屉、读屏软件朗读、按笔记样式导出 PNG/SVG 的实际文件（代码走当前笔记样式，未实际导出核对）。

## 关键文件
- `src/view/style-panel.ts`、`src/map-style.ts`、`src/render/layout.ts`、`tests/layout.test.ts`、`tests/map-style.test.ts`
- `src/view/map-gestures.ts`、`tests/gestures.test.ts`、`tests/note-popover.test.ts`、`src/render/text-check.ts`
- `src/main.ts`、`src/i18n.ts`、`src/settings.ts`、`src/commands/index.ts`
- `src/ui/icons.ts`、`src/ui/shortcuts-modal.ts`
- `src/view/editor-link.ts`、`src/model/line-index.ts`、`src/model/search.ts`、`src/model/remap.ts`、`tests/line-index.test.ts`、`tests/remap.test.ts`
- `src/model/types.ts`、`src/model/parse.ts、`src/model/serialize.ts`、`src/model/tree.ts`、`src/model/inline.ts`
- `src/render/pele-renderer.ts`、`src/render/layout.ts`、`src/render/taper.ts`、`src/render/math.ts`、`src/render/export.ts`
- `src/view/viewport.ts`、`src/view/editor-overlay.ts`、`src/view/note-popover.ts`、`src/view/image-preview.ts`、`src/view/map-operations.ts`、`src/view/sprout-map-view.ts`
- `styles.css`、`manifest.json`、`tests/model.test.ts`、`tests/operations.test.ts`、`tests/keyboard.test.ts`、`tests/editor-trigger.test.ts`、`tests/ui-family.test.ts`

## 下一步（给下一个 agent）
先在真机上检查从边缘平移、拖拽中加入第二指、缩放后单指平移、横屏备注键盘和浮动导航栏。保持 Obsidian 标题栏与侧栏入口可用。

1. 在测试笔记中以系统中文输入法连续输入、选词、Tab 新建子节点、Shift+Enter 新建同级、Esc 取消，再检查分屏 Markdown 和撤销顺序。
2. 如需消除 `src/settings.ts` 的 1 条 ESLint warning，可在确认目标 Obsidian 版本支持后补充 `getSettingDefinitions()`。

## 决策 / 约束
- 采用 `pele/core` + `pele/diagrams/mindmap` 按需引入，通过 `parse()` 骨架 + 直接赋值 `MindmapModel` 节点的 `descr`/`icon`/`class`，彻底避免 Markdown 特殊符号破坏 Mermaid 语法解析。
- 虚拟根节点（`file` 模式）编辑时调用 `app.fileManager.renameFile` 原生重命名笔记；单顶层父节点（`item` 模式）直接编辑列表根节点文本。

## 最近更新
- 2026-12-16 12:56：修复隐藏窗格渲染导致的节点错位（见“已完成”）。实测：把窗格 display:none 重渲染（旧逻辑会冻成 44 宽盒子），新逻辑 canvas 估算出 199.76，自愈后精确值 199.7656，父子间距恢复 36。135/135 测试、lint 0 错误。测试笔记哈希未变（`8103163a…`）。- 2026-12-16 11:56：为提交 Obsidian 社区目录做合规修改并发布 v1.0.1：LICENSE 版权人改为 zengkaimin（原 sample 的 Dynalist Inc.）；manifest/package 的 description 改为动作开头、去掉 MindNode 商标，136 字符、句号结尾；README 增加 License 段并标注打包了 Pele（MIT, © 2026 kepano, obsidianmd/pele）。提交入口为 community.obsidian.md（需 Obsidian 账号 + 关联 GitHub），不再向 obsidian-releases 提 PR。未改动 `src/settings.ts` 的 `getSettingDefinitions()` warning（当前 obsidian 类型未提供该 API，保留 1 条 warning）。
- 2026-12-16 11:40：按用户反馈修复滚轮快速放大缩小时文字渲染错位（见“已完成”）。根因是 Chromium 在 `optimizeLegibility` 下把 SVG 文字当合成位图按旧缩放复用；修复为导图舞台声明 `text-rendering: geometricPrecision`（styles.css）。构建、131/131 测试、lint 0 错误 1 条既有警告；已同步 knowledge_base 并重载，48 组快速往返缩放探针 bad:0、最大偏差 1.005，0.62 倍截图正常。测试笔记哈希仍为 `8103163a…`，未动。真机触摸板 pinch 未实测。
- 2026-12-16 11:22：用户问手机端导出的 PNG 去哪了。查明 `<a download>` 在手机端无效且误报成功；按用户选择改为手机走系统分享面板、不支持时存进附件文件夹（本库为 `Attachments/`），电脑保持下载。131/131 测试、lint 0 错误。库里没有写入导出文件。测试笔记在 11:15:47 由本机 Mac mini 改动（Standalone SVG 下 3 个测试子主题被删，哈希现为 `8103163a…`），发生在上一轮结束后、本次操作前，推测为用户试删除，未动。真机未测。
- 2026-12-16 11:14：节点控件精简（见“已完成”）。实测发现紧凑间距平衡布局子节点离父节点边框只有约 25 单位，圆点放边框外时 + 会压到子节点，所以圆点居中在边框上。DOM 量测 6 布局 × 2 外观 × 2 间距：圆点、+、折叠计数与其他节点无重叠；elementFromPoint 命中 + → add-child、选中圆点 → toggle-collapse、未选中隐藏圆点 → 节点本身；派发真实 pointerdown 点圆点后折叠成功。手机删除按钮在中心主题时禁用。125/125 测试（新增 + 几何 42 项、配色 1 项）、lint 0 错误 1 条既有警告、impeccable detect 无问题。测试笔记哈希仍为 `487693fa…`，主题仍为 system，截图已删。
- 2026-12-16 10:53：按用户要求补全多语言（见“已完成”）。审计发现 5 处缺口：新建导图示例为英文、兜底文字未翻译、快捷键符号写死 macOS、只有简体和英文、英文状态栏不分单复数，用户选择全部修复。中文界面实测：工具栏、查找按钮、快捷键胶囊、状态栏、备注底栏、速查弹窗 20 行与改动前一致。86/86 测试（新增 i18n 7 项）、lint 0 错误、impeccable detect 无问题。测试笔记哈希仍为 `487693fa…`，主题仍为 system。
- 2026-12-16 10:42：按用户反馈打磨分屏联动高亮（见“已完成”）。原样式 11% 底色 + 3px 左色条，和用户 flexoki 片段给当前行加的 6% 主题色底混在一起。现为从列表符号起的描边块。深浅色截图、根/嵌套/任务行、光标在同一行、源码模式已核对；79/79 测试、lint 0 错误、impeccable detect 无问题。测试笔记哈希仍为 `487693fa…`，主题仍为 system。其他社区主题和真机未测。
- 2026-12-16 10:45：按用户反馈重排导图工具栏和快捷键提示条（见“已完成”）。桌面全宽、824px 分屏、430px、手机模拟 390×844（4 个 44px 按钮）、平板模拟 820 已核对；展开/折叠合一按钮实测切换正确；三个菜单内容用桩函数核对，“更多”在真实原生菜单下已打开（原生菜单会向右展开，可能伸出窗口右缘，属 macOS 原生行为）；深浅色次要文字对比度 5.19 / 4.97。79/79 测试、lint 0 错误、impeccable detect 无问题。测试笔记在 10:24:56 被外部改动（删掉一行），哈希现为 `487693fa…`，未动。真机未测。
- 2026-12-16 10:19：按用户“参考 MindNode 设置项”的要求，新增导图样式面板（画笔按钮）。用户选定：面板 + 设置页、每篇笔记单独保存；新增项由 agent 判断，加了直角分支、间距三档、面板内字号与最大宽度，未做文字对齐。标准间距下自绘布局与 Pele 逐像素一致；紧凑间距卡片兄弟节点约 1px 贴边，Pele 原生同样如此。桌面深浅色、524px 窄窗格、手机模拟 390×844 底部抽屉已截图核对；全部 外观×布局×间距×分支 组合渲染无报错，最长 218ms。79/79 测试、lint 0 错误 1 条既有警告、impeccable detect 无问题。测试笔记哈希被外部改为 `3880f7cd…`，未动；`noteStyles` 已清空，主题仍为 system。真机未测。
- 2026-12-16 09:49：按用户反馈将品牌标志改为 B「叶脉」。README 和插件使用与 B 提案一致的轮廓。已构建并重载 knowledge_base，确认深浅主题下实际侧栏（16 px）和导图标签（14 px）显示新图形，67/67 测试通过。
- 2026-12-16 09:48：按用户选择用 A「芽尖 S」替换品牌标志。README 使用 `brand/sprout-map.svg` 的翡翠绿版本，侧栏、导图标签和右键菜单共用 `src/ui/icons.ts` 中继承主题颜色的图标，沿用原 ID。已构建并同步至 knowledge_base，桌面重载后在深浅主题核对侧栏（16 px）和导图标签（14 px）。右键菜单接入点已核对，移动端未实测。67/67 测试通过，lint 0 错误、1 条既有设置页警告。
- 2026-12-16 09:37：Sprout Map 品牌首轮提案见 `brand/concepts/sprout-map.png`，同目录有 A 芽尖 S、B 叶脉、C 一行三枝的图形和横版字标 SVG。已核对单色、反白及 16/32/64 px 渲染，推荐 A，待用户选择并确认是否制作完整标志包。未更换插件图标，未在 Obsidian 内实测新标志，未做商标检索。
- 2026-12-16 02:23：新增分屏双向定位、导图内查找 ⌘F、备注拼写检查跟随设置，并修复审查发现的 7 条问题：点导图搜索框被抢焦点（实测复现并修复，旧版按键会落到画布改笔记）；重新解析后 id 全换导致选中/折叠/搜索结果重置（新增 remap，分屏输入实测保持）；手机“在旁边打开 Markdown”切回导图把新标签藏起（手机模拟实测改为显示新标签）；关闭第二个导图清掉第一个的高亮；编辑器重载回调合并（100ms）；编辑器换文件高亮不残留、换回后恢复；搜索边输边展开的分支会重新折叠。67/67 测试、lint 0 错误、impeccable detect 无问题。测试笔记哈希因用户 iPhone 01:56 实测改为 `de97af6e…`，未动；主题仍为 system。真机未测。
- 2026-12-16 02:10：用户要求按精品插件标准全面打磨 UI 和交互。修复：工具栏原悬浮在右下被 Obsidian 状态栏盖住 15px，现放进顶栏；提示条和空状态读取状态栏实际重叠高度（`--sm-status-clear`）；标签圆点改为 `#tag` 彩色标签块（链接、URL、代码、数字、色值内不识别）；首次渲染文字宽度漂移（Chromium 在隐藏窗格里排版）用 `labelTextDrift` 检测后重排；备注浮层旧版只在打开时定位一次，平移后脱离节点，放上方时还会压住节点，现按真实高度选边并随视口跟随；快捷键弹窗中文单字换行，已加宽到 720px 并精简文案，“剪贴板与缩放”改为“剪贴板与撤销”。新增 6 项回归测试（备注定位 4、单侧导图打开 1、标签识别 1）。桌面深浅色、380/620/全宽、手机模拟 390×844 已截图核对，impeccable detect 无问题。真机未测。测试中临时切换过主题，已按 Sync 历史恢复为 `system`。
- 2026-12-16 01:15：用户反馈折叠徽标与 + 在桌面和移动端重叠。实测旧版 + 在横向布局盖住徽标 2.8 单位，点徽标有 3–6/9 落到 +。父子横向间距只有 32–36 单位（Pele 平衡布局 32，自定义 36），放不下“徽标 + 加号”并排，所以横向布局把 + 放到徽标下方，竖向和紧凑放在徽标后方，+ 点击半径在有徽标时缩到 12.5。另发现 Chromium 触摸会把手指范围内的点击改投到 + 上（半径 12/20px 时点徽标也触发 +），pointerdown 对触摸改用 elementFromPoint 的控件。6 种布局 × 展开/折叠共 24 种情况，鼠标点击全部命中；触摸半径 1/6/12/20px 都命中。真机 iOS/Android 未测。
- 2026-12-16 01:00：用户反馈“没有删除功能”。实测 ⌫/Delete 和右键菜单末项本来可删，缺的是节点上的可见入口。新增选中主题的 × 按钮（`g.sm-delete-btn`，`data-action="delete-node"`），位于父侧分支端点；放在上下方会挤到相邻兄弟节点。中心主题不显示。导出时剥离。`deleteNode` 删除失败会弹回撤销快照。桌面 Obsidian 用鼠标点击和 CDP 触摸点按删除测试笔记节点，确认写盘后撤销，文件哈希恢复。真机未测。
- 2026-12-16 00:16：移动端画布改用独立触控区域，单指拖空白或未选中节点可平移，先选中再拖可改父级。桌面分屏按容器宽度调整。浏览器完成触摸与缩放模拟。桌面 Obsidian 里以 320、390、768、844 像素模拟手机样式，验证操作栏与模拟原生导航间隔 8px，按钮中心均可命中。真机待验。
- 2026-12-16 00:01：桌面 Obsidian 6 种布局通过模拟操作检查。161 节点纵向图预热后取 7 次同步按键耗时中位数，方向键 27.5 → 0.1 ms，Tab 34.9 → 23.4 ms，编辑后 Shift+Enter 75.8 → 22.9 ms。测试前先完成上一操作的布局，不含上屏和磁盘写入。新增 5 项回归检查。插件目录 main.js 和 styles.css 已与本地构建核对一致。
- 2026-12-15 21:55 by Antigravity：对齐同作者插件 `obsidian-csv-deck` 的家族设计语言与动态交互风格：① 重构 `src/ui/icons.ts` 为 34 枚 `100×100` 光学网格、`stroke-width="7.6"` + `.sm-duo` 主题自适应双色调几何图标（全量替换工具栏、移动端底栏、顶栏、Ribbon、浮层与右键菜单中的原生 Lucide 字符串）；② 新增中英双语两栏快捷键速查弹窗 `src/ui/shortcuts-modal.ts`（`?` 键、工具栏 `?` 按钮与命令面板呼出，机械立体 `<kbd class="sprout-map-kbd">` 键帽）；③ 新增桌面端底部原生状态栏（实时展示主题数、任务完成度与当前布局）；④ 对齐 `styles.css` Linear 表面/边框/焦点环变量（`--sm-*`）、`28×28` `7px` 圆角工具按钮、悬停图标微放大与双色调提亮、复制成功 `is-copied` 绿色勾选回弹微动效（`sm-icon-pop`）及浮层 `sm-pop-in` / 移动端 `sm-sheet-up` 动效曲线；⑤ 对齐 `manifest.json`（`author: zengkaimin`、`minAppVersion: 1.8.7`）与 `getLanguage()` 语言检测；新增 `tests/ui-family.test.ts`（26/26 单测通过，构建与 lint 0 errors）。
- 2026-12-15 18:18 by Antigravity：排查并修复鼠标与按键无法触发编辑的 5 处根因：① `pointerdown` 未 `preventDefault()` 导致 `mouseup` 焦点回退至 `viewportEl` 立刻触发编辑框 `blur` 自毁（新建空节点甚至被瞬间删除）；② 单击未选中节点时 `selectNode -> renderMap` 销毁原 SVG 节点导致原生 `dblclick` 目标脱落误触 `fitToView`；③ 右键菜单 `Menu.hide()` 异步归还焦点抢走编辑框/备注框焦点；④ `revealLeaf` / 标签页切换后焦点停在 `.workspace-leaf` 而非 `viewportEl` 导致键盘按键失效；⑤ 空笔记「添加分支」按钮冒泡至 `viewportEl` 被 `setPointerCapture` 吞掉 `click`。新增焦点保护回归单测 `tests/editor-trigger.test.ts`（24/24 通过）。
- 2026-12-15 18:01 by Antigravity：完成全量图标、UI 细节、移动端适配与交互精修：通过 `addIcon` 注册 9 枚 Sprout Map 定制图标（品牌标志、6 种布局示意图、专注、自适应），统一 MindNode 圆形任务复选框与父进度环，放大 `+`/折叠/备注隐形点击热区；新增移动端拇指区快捷操作栏、双指捏合无缝接管、460ms 长按呼出菜单、软键盘安全上半屏居中与 16px 防 iOS 缩放、单行渐隐标签栏、顶部贴边移动浮层、撤销按钮状态、`:focus-visible` / `:active` / `safe-area-inset` 与 `prefers-reduced-motion`；22/22 单测通过，构建（`main.js` 161 KB）与 lint 0 errors。
- 2026-12-15 17:54 by Antigravity：优化连接线为 MindNode 现代简约细线风格（默认 `branchStyle: 'minimal'`，2.1px / 1.6px / 1.35px 层次清晰，可选轻微渐细）；主分支起点沿中心药丸圆弧自然分散不打结，水平连线精确吸附到节点外框边缘（Organic 风格直接顺滑衔接到末级下划线），修复连线伸入卡片内部的穿帮；22/22 单测、构建与 lint 0 errors。
- 2026-12-15 17:48 by Antigravity：新增 6 种自动布局（双向平衡 / 向右树形 / 向左树形 / 向下垂直组织树 / 紧凑大纲树 / 放射状 360°），支持插件设置默认布局、画布工具栏一键切换、按笔记路径保存在 `data.json`（随重命名/删除自动清理、零 `.md` 污染），并完成 6 种布局的空间方向键导航适配；22/22 单元测试通过，构建与 lint 0 errors。
- 2026-12-15 17:40 by Antigravity：完成第二批 MindNode & Obsidian 深度特性：Visual Tags + 标签高亮过滤（`#tag` 彩色圆点 + 左上角标签栏）、分享导出（高清 2× PNG 导出/复制为剪贴板图片/自包含主题 SVG 导出）、LaTeX 公式渲染（Pele `MathResolver` + Obsidian 原生 MathJax 懒加载）、节点图片预览浮层（`![[img.png]]` / 外链图片）与中英双语自动本地化；20/20 单元测试通过，构建与 lint 0 errors。
- 2026-12-15 17:27 by Antigravity：完成第一批 MindNode 特性增强：渐细有机分支（Tapered Branches）+ 3 套全局视觉风格预设（Organic 下划线 / Soft pill / Crisp card）、Focus Mode 专注模式（`⌘⇧F` / 工具栏 / 右键 / `Esc` 退出）、Notes 节点备注浮层（读写标准 Markdown 缩进续行，`⌘⇧N` / 节点右上角备注徽章）、父节点子任务进度环；17/17 单元测试通过，构建与 lint 0 errors。
- 2026-12-15 17:04 by Antigravity：修复编辑态双框重叠与 Obsidian 黑色 `Edit topic` 提示框问题；编辑时隐藏底层 SVG 节点、单框贴合分支配色与圆角、随输入自适应宽高，并增加选中直接打字编辑（含中文 IME）、再点选中节点即编辑、编辑态单击切换其他节点免二次点击。
- 2026-12-15 16:50 by Antigravity：完成 Sprout Map 全部核心模块、样式、测试与构建验证；因本机未运行 Obsidian 实例，留待实机安装验收。
