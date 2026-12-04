# 搜索计数与 VS Code 对齐

记录日期：2026-12-04。入口：`src/main/files/content-search.ts`、`src/renderer/src/pages/search/use-live-search-results.ts`。

## 为什么 20,000 和 52,930 不能直接比较

两张截图都提示结果已截断，都是搜索结果的子集。VS Code 默认 `DEFAULT_MAX_SEARCH_RESULTS` 也是 20,000，并非默认设置了 52,930。这个数字是当次搜索的可见匹配数，不应写成 Vessel 的固定上限。

VS Code 的 `SearchService.getOpenEditorResults` 会单独搜索打开文件的当前 model，每个 model 请求 `maxResults + 1` 个匹配，用额外一条判断截断；遇到某个 model 超限后，后面的 model 不再收集。磁盘搜索保留自己的预算。同一路径以 model 内容为准，包括“未保存内容已经没有匹配”的空结果。合并以后不再应用一次全局 20,000 截断，所以总数可以大于 20,000。

旧 Vessel 只覆盖磁盘结果中已经存在的文件，再把合并结果全局裁到 20,000，既漏掉磁盘子集以外的打开文件，也漏掉新增的未保存匹配。

来源（本次核对的是 VS Code main 源码，未来升级需要再次核对）：

- [默认上限](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/search/common/search.ts)
- [打开文件搜索及合并](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/search/common/searchService.ts)
- [ripgrep 参数与逐匹配计数](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/search/node/ripgrepTextSearchEngine.ts)

## 实现约束

- `maxResults` 约束磁盘匹配数和每个打开文件的匹配数，不约束合并总数。计数单位是匹配次数，不是匹配行数或预览行数。
- 搜索 model 来源为真实编辑器持有的 model，包括保留在后台的标签页；定义预览、Git 对比等临时 model 不参与。拆分编辑器共享同一 model，只统计一次。
- 打开文件不受 `.gitignore` 限制，与 VS Code 相同；但仍受当前项目、明确的文件范围、包含/排除过滤和 Vessel 排除设置约束。
- model 订阅独立于磁盘流式批次。不要把 `base.matches` 加回 effect 依赖，否则每批结果都会重复解析全部打开文件。保留编辑防抖、订阅释放和旧查询隔离。
- 过滤使用 Monaco 已附带的 VS Code glob 工具，不导入编辑器/语言 worker。逗号只在花括号、字符集之外分隔，避免拆坏扩展名组合过滤。普通目录名匹配同名子树，明确以 `./` 开头的模式才锚定根目录。
- ripgrep 按工作区局部忽略规则搜索，不读取外部配置、父目录忽略规则或全局 Git 忽略文件；开启符号链接跟随、CRLF 行尾识别，以及正则的自动 PCRE2 回退。全词匹配按 VS Code 的端点规则添加边界，不能简单替换成 `rg -w`。
- “包含被忽略文件”也解除原先写死的 `.git` 排除；用户明确填写的排除过滤仍生效。开启后宽泛查询可能更快达到结果上限。
- 搜索始终以工作区根目录作为 rg 遍历根。不能直接把子目录作为搜索根同时传 `--no-ignore-parent`，否则工作区 `.gitignore` 会被当成父级规则跳过，误搜子目录的依赖文件。限定范围通过排除其他兄弟路径缩小遍历；负向模式按真实文件名转义，不把路径里的方括号当成通配符。极宽目录的参数超过预算时，仅在接收匹配时过滤范围，防止超过操作系统命令行长度限制。
- 保留流式批次合并、取消、虚拟列表和明确的截断提示。清除结果后不能被仍打开的 model 覆盖结果重新填回。

## 验证及边界

- 主进程回归覆盖实际 ripgrep：大小写、字节到 UTF-16 列转换、忽略文件、隐藏文件、二进制、字面量/正则、CRLF、lookaround、全词边界、组合 glob、目录/文件范围、符号链接、精确上限/超限和取消。
- 独立参考命令以 VS Code 默认 rg 参数搜索完整测试工作区，再取指定子目录的匹配坐标，与 Vessel 的 45,000 个匹配逐项比较，不只检查总数。
- 另对用户 rszx 项目的 components 目录进行了只读抽样：搜索 `a`，上限调高到足够不截断，共 149,526 个匹配；与按 VS Code 参数执行的 rg 参考结果逐项比较路径、行、列一致。没有启动 VS Code UI，也没有复现截图当时的打开文件和设置状态。
- renderer 回归中 20,000 条磁盘结果加两个分别包含 20,000 / 12,930 条匹配的打开 model，合并为 52,930。这是验证合并规则的合成数据，不是对用户截图的实测复现。另用实际 Monaco model 验证未保存内容和匹配行列。

同一项目、同一文件版本、同一过滤和完整结果集下才能比较精确总数。如果两边都达到上限，ripgrep 并行遍历顺序、打开文件、未保存内容和自定义排除配置都会改变截断子集，不能承诺每次显示同一个数字。Vessel 仍有自己的排除设置；不会读取、导入或改写 VS Code 的用户设置。比较时需把两边的排除条件设为一致，或者都关闭排除规则。
