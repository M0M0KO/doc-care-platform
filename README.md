# 意识障碍照护平台

[打开照护平台](https://momokoyjt.top/doc-care-platform/) · [看图试用](https://momokoyjt.top/doc-care-platform/try.html) · [GPT 演示站](https://doc-care-platform-design.momokoyjt.chatgpt.site/doc-care-platform/)

照护平台第 98 版 · 中文 / English · 自有域名与 GPT 演示站

这是用于体验患者与家属、志愿者、工作人员和管理员操作流程的交互原型。从登录页进入演示管理员，在演示工作区通过「管理首页 → 切换演示角色」选择已启用的示例账号。

仅使用虚构资料，请勿填写真实患者信息、上传真实病历或使用真实密码。默认使用本地演示。获授权的测试人员可登录演示管理员，进入「系统设置」的「模拟库同步」连接模拟库。协作时请使用同版本页面，避免旧版写回覆盖新字段。平台不会拨打电话、发送真实通知或提供临床诊断。

This interactive prototype uses synthetic data only. Do not enter real medical records or passwords. Local by default. Use the same release in every connected test session.

The `docs/` directory contains the static GitHub Pages release.

## 本地试用 · Local preview

使用 Node.js 20.19+（20.x）或 22.12 及以上版本，先运行 `npm ci`。只体验角色流程无需配置密钥。
Run `npm ci` with Node.js 20.19+ (20.x) or 22.12 and later. To explore roles without a key, use the demo administrator and sample accounts only.

| 命令 · Command | 入口 · Entry | 用途 · Purpose |
| --- | --- | --- |
| `npm run dev` | Vite 终端显示的地址 · URL printed by Vite | 本地界面 · Local UI |
| `npm run demo` | `127.0.0.1:4182/` | 平台演示 · Platform demo |
| `npm run agent:test` | `127.0.0.1:5186/platform/` | 独立测试服务 · Separate assistant test service |

仅在需要测试外部模型时生成临时授权，调用可能计费。
Create a temporary grant only for external model tests. Calls may incur charges.

<details>
<summary>版本说明与历史操作路径 · Release notes and earlier workflows</summary>

### 第 98 版 · 按角色试用智能体 · Try assistants by role

- 管理员打开[智能体](https://momokoyjt.top/doc-care-platform/#admin-assistants)，可按工作人员、家属、志愿者查看 13、1、2 个智能体的用途、资料范围和输出。先选任务，再选内置患者与资料日期。缺少对应记录时可切换到推荐病例。
- 管理员与工作人员可按子菜单人数筛选患者。报告在患者列表中查看。管理员可按角色筛选账号，在团队工作量中点姓名查看负责的患者、完成情况和待办。
- The administrator can preview 16 assistants across three roles using the 24 synthetic patients. Each task needs matching records. The GPT demo supports previews. To run a model, use the main site or the local trial service and grant temporary access first.

### 第 81 版 · 按工作内容分开页面 · Separate views for each task

- 工作人员在「电话随访」分别查看随访列表、随访日历和志愿者审核。「手表监测」「资料管理」「综合报告」「已处理记录」也按子菜单分开。患者问答仅在当前账号和患者可用时出现。
- 家属在「首页」切换今日概览、今日清单和照护历程。在「记一笔」查历史记录，在「看报告」做复诊准备，在「联系工作人员」查看回复或提交求助。「看手表」和「问助手」分别提供连续监测和照护知识页。
- 志愿者可直接进入今日随访、我的患者或随访记录。任务和患者范围沿用原有分配。
- 展开侧栏时，子菜单直接切换右侧内容。手机或收起侧栏时，在页内切换。同一列表的筛选和针对当前记录的操作仍放在列表里。

Each submenu opens a dedicated page. Staff can switch between call lists, calendars and volunteer reviews. Families can check today's tasks, look back at care history or prepare for a visit. Volunteers can switch between today's calls, assigned patients and call history. On narrow screens and with the sidebar collapsed, the same destinations appear in the page.

### 第 80 版 · 管理导航和模拟库设置同步 · Admin navigation and shared defaults

- 在「管理首页 → 切换演示角色」选择账号，切换为工作人员、家属或志愿者。在「账号管理」维护账号，在「操作记录」筛选权限变更。
- 在「全部患者」选分区，再点患者姓名进入对应档案。「概况」保留全部档案，其他分区只列出有相应内容的患者。时间轴略过只有建档登记的档案，随访包括已安排的预约和历史随访。资料和报告按有内容的日期打开，手环保留有历史数据的患者。档案内切换分区时，患者下拉框和「下一位患者」跟随当前分区及筛选条件。
- 「数据统计」直接汇总当前工作区的记录。「任务完成与响应」按日期查看办结、通话和回复时效。「待跟进清单」可展开具体记录。本地演示使用现有 24 位患者，切换角色可在同一标签页继续处理，统计和导出随操作更新。
- 管理员在「数据统计 → 团队工作量」点工作人员或志愿者姓名，可查看当前负责或获授权的患者、待办和待接手任务。日期筛选只影响办结任务和通话记录。志愿者的通话标明审核状态。点患者姓名可打开只读档案。
- 「多中心研究」分为采集概览、中心分配、科研队列、授权与记录。点击概览数字或中心名称，在原页核对患者、访视和采集项目。
- 在「智能体」选择患者和资料日期，可直接查看资料来源、待核对或补采项目、已签发简报和已有报告版本。查看资料仅使用本地记录，不消耗模型额度。
- 「团队管理」和「系统设置」也按子菜单独立打开。手机和收起侧栏时可用页内分区切换。
- 在自有域名上，先从「系统设置 → 模拟库同步」连接。连接或断开会重新加载页面。保存照护提醒、随访与时限后，使用同一模拟库账号的会话会共享这些设置。「模型与 API → 保存默认参数」仅保存供应商、模型、思考强度、调用次数及输出上限。每个标签页需单独生成临时授权，密钥、授权、剩余额度和到期时间不共享。保存默认参数不会调用模型或更改已有授权。
- 已有演示库升级时，先在含有 `public.care_demo` 和 `bounded_demo` 约束的演示项目上应用[设置同步迁移](supabase/migrations/202612270001_demo_settings.sql)。事务内使用临时表和虚构样例验证。保留原有行级权限、保存接口和修订号冲突检查。

In **Statistics → Team workload**, administrators can select a staff member or volunteer to see their patients, open work and incoming handovers. The date filter applies to closed tasks and calls. Volunteer calls show their review status. Select a patient’s name to open the read-only file.

In **Research**, select an overview metric or a site to see matching patient visits and collection items. In **Assistants**, choose a patient and visit to review sources, gaps, released briefs and saved report versions on the same page. Reviewing records makes no model calls.

In the demo workspace, sign in as the demo administrator and select an enabled sample account under **Administration → Switch demo role**. On the custom domain, connect under **System settings → Demo sync** before creating a grant. Shared defaults cover care and follow-up rules, the provider, model, reasoning effort and request/output limits. Each tab needs its own grant. Saving defaults makes no model call and leaves existing access unchanged.

### 第 72–79 版 · 四个角色的工作流程 · Releases 72–79 · Role workflows

桌面端用左侧菜单切换页面，在右侧处理当前任务。侧栏收起或使用手机时，页面保留相应的快捷入口。中英文均支持大字显示。

- **工作人员**可以在待办中直接回复家属、核对资料，点「详情」查看分工与交接。从患者列表打开对应的时间轴，切换档案分区时保留患者和已选访视。
- **管理员**从首页查看未分配、逾期、待接手和待回复事项，在团队管理中分别处理成员分工与任务分配。
- **患者与家属**在首页查看今日清单、预约和回复。从助手转交问题时保留求助草稿，附带对话需主动勾选。
- **志愿者**优先处理到期随访和退回记录。后续预约与待认领任务单独列出，在随访记录中查看审核和转交进度。

On desktop, use the sidebar to move between pages and the main panel to act on the current task. Shortcuts remain available with the sidebar collapsed and on phones. Both languages support larger text.

- **Staff** can reply or review documents directly from a task and open its details for assignments and handovers. Patient files retain the selected visit across sections.
- **Administrators** can see unassigned work, overdue tasks, pending handovers and unanswered requests on Home. Team members and task assignments have separate views.
- **Families** can check today's care, callbacks and replies on Home. Forwarding a question preserves the existing draft. Sharing chat history is optional.
- **Volunteers** see due calls and returned records first. Upcoming calls and available work are listed separately. Call history shows review and referral progress.

### 第 71 版 · 树形侧栏 · Release 71 · Sidebar navigation

桌面端点击菜单名称进入页面，点击右侧箭头展开子菜单。展开或收起菜单会保留当前页面填写的内容。工作人员可从「电话随访」进入随访日历和志愿者审核，家属可从「首页」查看今日清单和照护历程，管理员可从「团队管理」查看分工和待接手的任务。手机端保留原有图文菜单。

On desktop, select a menu label to open its page or use the arrow to browse shortcuts without leaving a draft. Staff can open the calendar and volunteer reviews under **Follow-up calls**. Families can find the daily checklist and care history under **Home**. Administrators can find members and handovers under **Team**. Phones keep the illustrated menu.

### 第 70 版 · 多角色智能体与本机文件分析 · Release 70

默认启用 16 项任务。管理员可在「智能体」分别调整模型、思考强度、提示词、资料范围、调用次数和输出上限。留空的模型沿用系统设置。修改后点「保存到下次授权」，再点本页顶部「配置 API Key」生成新的临时授权。

在同一标签页从「管理首页 → 切换演示角色」切换到工作人员、志愿者或家属账号。工作人员可在档案、报告或分析工具中核对资料摘要并生成草稿。志愿者在获派随访中使用提纲和记录整理。每个任务同时受总授权和分项限额约束。

「分析工具」可在浏览器内计算虚构 EEG、MRI 和 PET 的工程指标。文件不上传。核对后可纳入报告草稿，勾选并核对将发送的摘要后再调用模型。家属只看到人工签发的简报。详见下文「工作人员本机计算」。

On the custom domain, 16 tasks share one tab-scoped grant. Staff can review local measurements from synthetic EEG, MRI and PET files, then opt in to include checked metrics in a model request. Volunteers can draft outlines and call notes for assigned follow-ups. Clinician sign-off is required to share a brief with the family.

### 域名版临时授权与家属问答 · Temporary access and family Q&A

1. 登录演示管理员，如需共享设置请先连接模拟库，再打开[模型与 API](https://momokoyjt.top/doc-care-platform/#admin-settings/api)。选择 OpenAI 或 DeepSeek，填写你可用的模型 ID 和一把短期、低额度的测试密钥。域名版的接口地址由服务端固定。
2. 设置 1–100 次调用和未来 24 小时内的失效时间，按需调整思考强度和输出上限。点「生成临时授权」时不会请求模型。连接测试可跳过，发往供应商的每次请求都占一次，包括失败的请求，供应商可能计费。
3. 在同一标签页从「管理首页 → 切换演示角色」切换到家属，打开「问助手」，勾选「用 AI 解读记录」，核对「查看将发送的资料摘要」后再提问。仅限内置模拟患者。未启用时继续使用本地回答。管理员可查看余量或停用授权，退出、刷新或关闭标签页会丢弃授权。
4. 密钥通过 HTTPS 交给本站的 Supabase 函数处理。浏览器内存仅保留加密授权包，不把密钥写入代码、浏览器存储或模拟库。不要与他人共享标签页或授权包。平台限额仅用于本次授权，请另在供应商端管理密钥。请勿输入真实患者资料。

On the [custom domain](https://momokoyjt.top/doc-care-platform/#admin-settings/api), sign in as the demo administrator. Connect to the demo database first if sharing defaults. Pick OpenAI or DeepSeek, enter your model ID and a low-budget test key, set the limit and expiry, then choose **Create grant → Administration → Switch demo role → Switch to family → Ask AI about these records**. Review the summary before sending. Creating access is free of model calls. Tests and questions consume the same allowance and may incur provider charges. The key passes through the site's Supabase function. Access stays in this tab until you reload, leave, sign out, revoke access or reach a limit. Use fictional data only.

### 第 68 版使用路径 · Release 68

- 工作人员从「今日待办」处理家属反馈、行为复评、补采、手环核实与到期复核。在「患者管理」打开档案，首次复核「照护智能体 · 变化摘要」后，后续变化按患者合并提醒。摘要采用演示规则，报告签发、调整清单、确认阶段结局各自保留独立的人工确认。
- 在「长期恢复历程」设置基准日与阶段计划，或按日期对照照护、量表、检查、手环覆盖和联系记录。原有患者需按需开启阶段计划。手环缺测可单独提交核实，补传与办结分别记录。
- 家属在首页查看清单和新消息，点击相关记录回看来源。志愿者认领本人任务后按提纲随访，审核通过后才回填相关事项。管理员可在统计页展开照护、资料质量、手环和分阶段随访的明细。

Staff can review linked tasks and open a patient's care summary. After the first review, subsequent changes are grouped by patient. The rule-based summary keeps report release, care decisions and outcome confirmation separate. Enable milestone windows per patient and compare dated evidence in the recovery view. Backfill and gap resolution are independent. Families can revisit shared updates. Volunteers receive tailored questions for accepted calls, with responses linked after review. Administrators can drill into quality metrics.

工作人员在患者档案下查看「长期恢复历程」并记录阶段结局，家属可看已核对量表的跨访视趋势和明确分享的小结。管理员在「多中心研究」筛选内置模拟访视，查看质控与时间跨度，单次授权后可下载去标识清单。研究设置、队列和授权日志仅保留在当前标签页。

Staff can record follow-up milestones. Families see checked longitudinal assessments and explicitly shared updates. The admin research view includes demo centers, cohorts, quality, collection intervals and single-use export approval. Research metadata and audit events stay in the current tab.

「手表监测」支持设备流转、日周月趋势、模拟心率、PPG、活动和贴肤温度，以及缺测、补传与时间对照。手环报告按已结束的访视日与已核对的检查时段生成。样本全部为虚构数据，不连接真实设备。

The wristband demo covers device assignment, gaps, backfill, daily to monthly views and time alignment. Every signal is synthetic. Reports use closed visit days and checked examination times.

家属可在「照护知识」学习 SECONDs 相关日常观察，通过「记一笔」请团队复核。助手结合清单与回复给出提示。志愿者有随访提纲和缺项提醒，专业人员可关联复评并复核照护安排。家属和志愿者的反馈不会变成正式分数。

The observation lesson includes a silent bilingual example and practice. A checklist guide, volunteer prompts and professional review connect observations to care tasks without scoring them.

第 10 位模拟患者保留预置 MRI 处理示例。另可在本地演示工作区独立运行虚构文件的计算和质控。「分析工具」与「综合报告」按访视汇总已核对的各模态资料，可下载单项和综合报告，比较签发版本。新增量表会刷新草稿。工作人员可模拟医生审核，家属仅收到确认后的简报。既有资料汇总独立更新。

Case 10 includes a separate preset MRI workflow. Local demo staff can run separate signal and image checks on synthetic files. Each visit keeps reviewed calculations separate from preset records. Staff can compare and download reports and simulate clinician sign-off. Only released briefs are shown to families alongside the existing record summary.

</details>

## 采集与照护

- 工作人员打开「资料管理 → 多模态采集」，或在患者档案的「补资料」中按访视查看。分开登记各项的实际采集起止时间、原始数据、书面报告和分析结果，支持只填日期。临床信息可登记具体病因、受伤时间、用药及干预。计划内已收按项目计算，登记不代表原件已经上传或通过分析质控。
- 「需跟进」筛选待核对、缺项和补采任务。指定补采原因、负责人和期限后，可从「今日待办 → 资料补采」返回对应患者和访视。取消继续跟进会保留历史。前九位虚构患者提供不同的登记与缺项示例。
- 行为量表保存实际日期、可选时刻和所属访视。综合报告使用该访视当天及此前六天内明确归属该访视的评估。更早的记录保留在评估历史中。
- 工作人员从档案中安排照护或复核计划，确认依据后再答复或调整。家属可在「今日照护清单」查看变动并反馈困难。无手环或检查报告时仍可使用照护功能。

In **Records → Multimodal collection**, staff track planned and received materials, quality checks and follow-up requests separately for each visit. Assessments retain the visit and optional time. Staff can review a care plan and reply to feedback from the family checklist. The demo keeps the original files with their provider.

## 日常管理

- 工作人员打开「电话随访 → 随访日历」，按月查看安排，点日期看当天电话。「安排随访 → 重复安排」可设 1 至 365 天的间隔及结束日期。预计日期仅供排期。本轮完成后才生成下一轮，志愿者提交的结果需先审核通过。未接通时继续安排本轮重试。
- 志愿者在本人任务中填写电话随访表。接通、未接通、约回拨和转交问题会显示相应选项。工作人员可核对原记录、退回补充，或接手问题。
- 管理员在「全部患者」或「团队管理」跨页勾选并批量分配。「团队管理」可设置请假替班。页面打开时按北京时间检查排班，期满归还仍由替班人代管的未结任务。关闭页面期间没有后台定时任务，下次进入时更新。「全部患者」按随访状态筛选「已归档」后可只读查看或恢复档案。
- 家属在「首页 → 今日清单」查看当日计划和观察记录。可以添加当天事项、标记完成、撤销和回看往日清单。
- 工作人员在「已处理记录 → 工作统计」、管理员在「数据统计 → 任务完成与响应」选择时段，查看电话接通率、时限内首次回复和首次审核、志愿者随访一次通过率。导出的 CSV 包含汇总和团队成员统计，省略患者姓名、编号及通话原文。

Staff can plan repeat calls in the calendar and review structured volunteer follow-ups. Administrators can assign work in batches, arrange temporary cover and archive or restore patient files. Families can track daily care on the home page. Staff and administrators can export aggregate quality metrics as CSV.

## 工作人员和管理员

工作人员在桌面左侧或手机「工作菜单」打开以下八项功能。

- 在「今日待办」查看优先事项，在「患者管理」按姓名或编号打开档案。
- 在「电话随访」记录通话结果，在「家属求助」回复和办结请求，在「手表监测」核实提醒或查看佩戴记录。相同的手表提醒共用一条任务，完成后到「已处理记录」查看。
- 在「资料管理」补充或导入资料，切到「综合报告」查看同一患者、同一日期的报告，按需进入「分析工具」核对资料准备情况。

### 分工、随访与患者时间轴

- 「今日待办」默认显示团队当天、已逾期和未定时的任务。用「我的待办」看本人负责的任务，用「待分配」认领。任务负责人可以发起交接，对方确认前仍由原负责人跟进。管理员在「团队管理」填写改派原因后可直接指派或退回待分配。同一患者的不同任务分别指派。
- 「电话随访」可按时间筛选，或从今日待办的「后续计划」查看明天及以后的电话。点「安排随访」设置患者、类型、时间和要点。保存时保留现有负责人，无人负责的任务由保存者领取。常规随访、回拨和补资料共用该患者当前一轮计划，手表提醒的回拨独立记录。所有时间按北京时间（UTC+8）处理。
- 未接通时安排「内部重试」，待补资料时安排下次联系。只有与家属约好的回拨才选「已约好回拨」，普通计划和内部重试不在家属预约中显示。已核对后可同时安排下一轮，已完成的通话保留在「已处理记录」。在患者档案中可改约或取消预约，取消不会清除原来未完成的随访。
- 在「患者管理」或任务详情打开「时间轴」，可按类型、日期和关键词查看这位患者不同资料日期的随访、检查报告、量表、家属求助与回复、手表、照护和分工。旧记录缺少日期时单独列在最后，筛选日期后不显示。
- 新开的本地演示会话有林晓和周岚两名工作人员。可以在同一标签页切换两个演示账号体验交接。旧记录中只有姓名或原账号不可用的分工会提示确认。分工筛选不改变工作人员原本的访问范围。

### 四个角色如何协作

1. 管理员从首页的「账号管理」开户或停用账号。在「团队管理」为志愿者分配可随访的患者，按需直接改派工作。在「全部患者」管理分组和负责人。首页的未分配、逾期、待接手和待回复数字可以点开查看。「操作记录」可查权限、资料变更和任务交接。进入工作台预览时为只读。
2. 工作人员可将一轮随访交给已获该患者授权的志愿者，自己仍负责跟进。换班时可选一项或多项工作提交交接并说明原因。接班人确认后责任才转移。交接前可撤回，接班人也可说明原因退回。
3. 志愿者在「今日随访」「我的患者」「随访记录」查看分配范围内的患者编号、计划和本人记录。已指定的志愿者可直接操作，其他获授权的志愿者须先「认领本轮」。每轮限一位志愿者，无法执行时点「退回任务」填写原因，等负责人重新分配。工作人员自行记录前要先收回已派出的任务。接通后由工作人员审核，审核退回后可补充重交。未接通时先设内部重试时间，审核与重试分别处理。选择「转交工作人员」时，单独填写家属可见的问题，内部通话备注不会展示给家属。
4. 家属从首页查看当天安排、预约和新回复，可在「联系工作人员」提交期望时间、申请改约和继续追问。在「消息中心」按未读筛选并逐条标记已读。进入页面不会自动清空未读，管理预览不改变已读状态。已读标记按工作区、账号及患者保存在当前标签页。改约确认前原预约有效，办结后的追问会关联原记录。首页还提供近期变化、待补资料、复诊准备和照护历程。
5. 管理员在「智能体」调整家属快捷提问，在「系统设置」调整提醒和回拨快捷时间或连接模拟库。偏好保存在本地。「团队超时提醒」默认求助回复和随访审核各 24 小时，交接确认 2 小时。可分别改为 1 至 720 小时。家属连续追问时从最早未回复的问题开始计算。工作人员和管理员可从「已逾期」查看等待时间和逾期原因。同一任务即使有多个原因也只计一次。历史记录只有日期时不推断小时级超时。

Each round has one volunteer caller. Volunteers can return a task with a reason. Staff handovers require acceptance, while admins can reassign directly with a reason. Families see agreed callbacks and can mark replies as read individually in their current tab. Internal retries stay in the team workspace. Default in-app deadlines are 24 hours for replies and reviews and 2 hours for handovers.

### 统计与数据边界

工作人员在「已处理记录」查看工作统计，管理员打开「数据统计」。完成率按所选期间的办结数除以该数与当前到期、未定时待办之和计算。随访覆盖率按期间内成功随访的不同患者数除以当前可随访人数计算，含档案已有的随访日期。志愿者接通记录须审核通过才计入完成。逾期数反映当前状态，平均求助用时只纳入有明确提交和办结时间的记录。详情见页面的「这些数字怎么算？」。

连接同一模拟库后，随访计划、分工、审核、求助和回复随演示快照同步。新建账号与密码留在当前标签页，跨站体验请使用两站都有的演示账号。原文件和本地文件登记不会随时间轴上传。角色限制用于界面演示，正式使用需要独立的身份验证、服务端授权和审计。

## 本地开发

主站和看图试用页共用一个 Vite 项目。界面采用原生 JavaScript 模块、HTML 和 CSS，助手回复通过 Marked 和 DOMPurify 排版。使用 Node.js 20.19+（20.x）或 22.12+ 和 npm，在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址，主站入口为 `/`，看图试用入口为 `/try.html`。修改 `src/` 后浏览器会刷新。直接双击离线文件的方式见下文。

### 本机测试照护智能体

安装依赖后运行 `npm run demo`，以演示管理员打开[系统设置 → 模型与 API Key](http://127.0.0.1:4182/#admin-settings/api)。也可以在「智能体」页右上角点「配置 API Key」，收起后保留原来的患者和资料日期。此模式每次启动都需要重新授权。离线文件和普通静态构建不提供密钥输入框。

Run `npm run demo` and sign in as the demo administrator. Open [System settings → Model & API key](http://127.0.0.1:4182/#admin-settings/api) or use **Configure API key** on the Assistants page. The local service keeps the key in memory until expiry, revocation or restart.

如需沿用本机配置文件或试写两组预设交班草稿，单独运行 `npm run agent:test`，打开[测试服务设置](http://127.0.0.1:5186/platform/#admin-settings/api)或[交班测试](http://127.0.0.1:5186/)。

1. 在「模型与 API Key」选择 OpenAI、DeepSeek 或其他兼容接口。核对地址、模型名称后输入测试密钥。仅在 5186 测试服务中可选择「沿用本机配置」，不用再输入密钥，也无法把它转发到另一个地址。
2. 设置调用上限和失效时间（本机时间，最长 30 天）。「更多生成设置」可指定思考强度和输出上限。点击「生成临时授权」不会调用模型。新授权替换当前授权。试连、交班草稿和各智能体共用总次数，每次请求送达供应商前扣一次，失败也计次。刷新管理页可查看余量，也可手动停用。
3. 在「管理首页 → 切换演示角色」切换到模拟家属，打开「问助手」。勾选「用 AI 解读记录」，展开查看资料摘要，再输入问题或点快捷问题。也可以点「试问三类记录有哪些变化」填入示例问题后再发送。只有一次额度时可直接提问，跳过试连。
4. 在 5186 测试服务中选择「打开交班测试」可单独试写两组预设的交班草稿。交班测试与家属助手都支持 Markdown。

#### 工作人员本机计算 · Local file analysis

1. 登录演示工作人员，打开「分析工具」，选择虚构患者和访视。在「原始数据分析」选检查类型和「运行样例」，或选本机虚构文件。计算在浏览器后台线程进行，无需模型授权。每次计算限时 60 秒。
2. 查看曲线、首帧切片（如有）、指标和限制。核对后可纳入单项和综合报告草稿，或按检查类型从草稿移除。每次访视的同一类型只保留一组当前结果。已签发的报告保留当时的内容。内置样例是通用测试信号，不代表该患者的既往检查，不改变资料登记和补采任务。
3. 计算阶段不上传文件。人工核对后，本地只保存指标、限制和核对信息，不保留原始文件、文件名、波形、像素或文件头。需要模型整理时，在工作人员 AI 区勾选发送已核对的指标并检查本次摘要，按已授权范围和摘要长度截取。刷新浏览器后，需要重新计算并核对才可发送。

| 本机输入 | 支持范围 | 输出与限制 |
| --- | --- | --- |
| EEG | [EDF](https://www.edfplus.info/specs/edf.html) 或连续 EDF+C，至多 64 MiB，有 EEG 前缀的通道，统一整数采样率 80–4096 Hz，至少 2 秒 | 可用窗、频谱、主峰、分频段功率，不判断发作或意识状态 |
| 结构 MRI | 3D 影像 | 非空层、强度分布，不进行组织分割或病变识别 |
| 静息态、任务态 fMRI | 至少两帧 | 时间信噪比、帧间差异，不做头动校正、连接或激活分析 |
| 弥散 MRI | 4D DWI 及配套 [bval 与 bvec](https://bids-specification.readthedocs.io/en/stable/modality-specific-files/magnetic-resonance-imaging-data.html#required-gradient-orientation-information)，各至多 256 KiB | 方向 ADC，符合张量拟合条件时汇总 FA、MD，不做运动或畸变校正 |
| PET | 静态或多帧重建图像 | 强度与正负值占比，不计算 SUV |

影像接受 [NIfTI-1 单文件](https://nifti.nimh.nih.gov/nifti-1/documentation/nifti1fields.html) `.nii` 或 `.nii.gz`，解压前后均不超过 128 MiB，最多 33,554,432 个标量样本。不支持 DICOM 或设备原始采集流。仅供虚构数据工程测试，未进行临床验证。

In the local demo, open **Staff → Analysis tools → Raw data analysis**. Choose a synthetic sample or file, review the results, then add the measurements to the current visit’s draft. Browsers process continuous EDF/EDF+C (64 MiB) or NIfTI-1 .nii/.nii.gz (128 MiB expanded, up to 33,554,432 samples). DWI requires matching .bval and .bvec files. Only explicitly selected, reviewed summaries can be sent to an authorized model. Reloading requires a fresh computation and review for model use. Built-in test signals do not represent patient measurements. These checks have no clinical validation.

#### 多角色智能体

自有域名支持本地和已连接的模拟工作区，本机测试服务仅支持本地演示工作区。GPT 演示站可以浏览智能体和预览摘要，点击「在主站配置并试用」可在主站打开相同角色的智能体菜单。两站不共享密钥、授权或患者选择。

1. 以演示管理员打开「智能体」，选择任务，设置开关、模型、思考强度、补充提示词、可读摘要、调用次数和单次输出上限。点「保存到下次授权」，再点本页顶部「配置 API Key」生成新的临时授权。修改草案不改变已发出的授权。如需立即停止调用，在系统设置中停用当前授权。各项上限与总授权同时生效。
2. 在「智能体」中从 24 位内置演示患者中选择未归档的病例。工作人员问答可用全部 24 例，其他任务按资料和权限决定能否测试。可先用 DOC-0001 查看 PET，用 DOC-0010 查看弥散 MRI，或用 DOC-0002 查看志愿者随访提纲。展开摘要核对后点「测试一次」，每次占用一次额度，服务商可能计费。可对照同一任务、患者、访视和问题最近两次成功的结果。测试不会写入患者档案。「调用记录与用量」在本标签页保留最近 100 条智能体请求的任务、模型、时间、耗时、供应商返回的用量和失败类别，日志不收录问题、资料正文、回复或密钥。
3. 从「管理首页 → 切换演示角色」切换到工作人员端。在患者档案或报告打开「AI 患者问答与报告草稿」，核对将发送的文字摘要。DOC-0001 可试临床、量表、手环、EEG、功能 MRI 和 PET，DOC-0010 可试结构与弥散 MRI 的预置质控小结。摘要限定当前患者、访视及允许的来源，每类最多 10 条，整体限制约 18 KB。未发送原始影像、脑电文件或内部自由文本。医生审核时可以编辑两版草稿，填写模拟审核人并确认签发后，家属端只显示家属简报。
4. 志愿者只能在本人负责的本轮模拟随访里生成提纲，或根据本次已填选项与获准的补充记录生成草稿。请核对后手动追加、提交，仍需工作人员审核。转交给工作人员的家属问题单独处理。家属问答同样受各项授权和余量限制。

家属 AI 仅对前九个样例家属开放。管理员只读预览和 GPT 演示站不提供模型问答。每次只发送本次问题与回答语言、当前访视的报告目录和通过核对的评估与示例检查要点、手环状态与当日模拟趋势、照护清单和近期观察摘要。仅提取选项、测量值和与预设案例原文完全一致的观察或检查摘要。自填长文本、原始文件、内部备注及聊天历史不随问题发送。请勿在问题中填写真实姓名、联系方式、病历或密钥。

紧急情况和用药等关键词命中本地提示时不调用模型。演示问答无法承担分诊或临床判断。回答和当时的资料摘要留在本机演示会话中，不写入报告。离开页面后迟到的答复不会保存，已发出的请求仍可能计费。

使用本机服务时，页面输入的密钥只保留在本机服务进程内存中。授权仅供当前浏览器使用，不能更改供应商端的密钥、账单或配额。平台账号是演示身份，仅适合本人在可信电脑上测试。服务重启后临时授权和停用状态都会失效。只有 `npm run agent:test` 会重新读取本机文件或环境变量中的配置。

**可选的文件配置**。在仓库根目录创建已被 Git 忽略的 `.env.agent.local`，填写以下三项。

```dotenv
DOC_CARE_API_BASE=
DOC_CARE_MODEL=
DOC_CARE_API_KEY=
```

- 使用可信服务商提供的 HTTPS 接口前缀（含版本路径）或完整的 `/chat/completions` 地址。仅填写域名时默认添加 `/v1/chat/completions`。只有本机回环地址允许 HTTP。选择支持 `system`、`user` 消息和非流式文本回复的模型。
- 默认通过 `max_completion_tokens` 请求限制输出，连接测试为 64，交班草稿为 768。若服务商仅支持旧参数，可在同一配置文件里增加 `DOC_CARE_TOKEN_FIELD=max_tokens`。实际支持情况及费用以服务商为准。
- 保存后点「重新读取配置」，核对服务商与模型，再点「测试连接」。选择「量表变化」或「检查与手环缺测」，点「生成草稿」。两种调用各发一条请求，可能计费，失败不重试。测试结束后清空密钥，终端按 Ctrl+C 停止。
- 测试脚本只监听本机，使用独立虚构输入和平台的照护摘要规则。不会读取在线档案、上传影像或写回报告。密钥保存在本机明文文件中，文件不存在时从同名环境变量读取。测试服务不打包进网站或离线版。

Run `npm run agent:test` and open `/platform/#admin-settings/api` as the demo administrator. Choose a provider, model, request count and expiry. Create a temporary grant and select **Administration → Switch demo role → Switch to family**. Enable **Ask AI about these records** and review the summary before asking a question. This feature is limited to nine synthetic family profiles in the local demo. It sends the question and a selected summary of the current visit, wristband and care records. It omits chat history, original files and free-text notes. Use fictional questions only. Answers stay in the demo session and do not update reports.

Connection tests, the two handover scenarios at `/` and family AI questions share the grant. Failed calls count too. New keys stay in local server memory. A restart restores the original file or environment settings. Local limits do not change provider billing or key validity.

## 修改入口

| 需要调整的内容 | 对应文件或目录 |
| --- | --- |
| 主站初始化、页面注册 | [src/main.js](src/main.js)、[src/app/context.js](src/app/context.js) |
| 顶栏、侧栏、语音、切换页面 | [src/app/](src/app/)、[src/config/routes.js](src/config/routes.js) |
| 登录、账号、权限、管理员只读预览 | [src/features/accounts/](src/features/accounts/) |
| 家属、工作人员、志愿者工作区 | [family/](src/features/family/)、[staff/](src/features/staff/)、[volunteer/](src/features/volunteer/) |
| 照护变化摘要与人工复核 | [src/features/insights/](src/features/insights/) |
| 团队分工、交接、随访审核与统计 | [src/features/coordination/](src/features/coordination/) |
| 资料录入、量表与折线图、报告 | [records/](src/features/records/)、[assessments/](src/features/assessments/)、[reports/](src/features/reports/) |
| 照护助手、手表提醒、其他工具 | [assistant/](src/features/assistant/)、[watch/](src/features/watch/)、[tools/](src/features/tools/) |
| 按钮、表单控件、插图、样式 | [src/ui/](src/ui/)、[src/assets/](src/assets/)、[src/styles/index.css](src/styles/index.css) |
| 初始数据、存储与旧记录兼容 | [src/data/](src/data/)、[src/demo/](src/demo/) |
| 模拟库连接、读取与版本冲突处理 | [src/services/demo-cloud.js](src/services/demo-cloud.js) |
| 看图试用的题目、交互和样式 | [src/trial/](src/trial/)、[trial.css](src/styles/trial.css) |

新增主站页面时，在 `src/features/` 的对应功能中用 `ui.register` 登记页面，在 `src/main.js` 注册功能，并核对页面标题、导航入口和 [角色路由范围](src/features/accounts/routes.js)。通用组件集中在 `src/ui/`。给已有浏览器记录补充字段时，在 [defaults.js](src/data/defaults.js) 中保留已有值并补充兼容性测试。

[legacy/](src/legacy/) 保留第 49 版的原有工作区、影像工具、历史表单及报告逻辑。部分页面仍调用这些模块。注册顺序由 [legacy/index.js](src/legacy/index.js) 维护，旧事件通过 [core/hooks.js](src/core/hooks.js) 调用当前的保存和渲染逻辑。样式按 [styles/index.css](src/styles/index.css) 的顺序加载，以保留原来的层叠关系。

## 构建和使用

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 生成网站版 `dist/`，包含两个 HTML 入口及独立的脚本、样式和图片。部署到子目录时保留整个目录结构。 |
| `npm run preview` | 预览最近一次网站构建。 |
| `npm run build:offline` | 生成 `offline/index.html` 和 `offline/try.html`。脚本、样式和插图已内嵌，可双击打开。两个文件放在同一目录，试用页就能跳到主站。 |

[docs/](docs/) 保留当前 GitHub Pages 的发布快照。普通构建、测试和 `npm run build:offline` 不覆盖快照。发布自有域名时执行 `npm run build:pages` 生成两份 HTML，以 `npm run build:pages -- --check` 核对后将 `docs/` 随源码提交至 main，保留 `.nojekyll`。只有 Pages 构建在指定 HTTPS 站点上启用公网授权。GPT 演示站独立发布，不随 main 更新。

[care-ask 函数](supabase/functions/care-ask/index.ts)与本机版共享摘要校验、提示词和模型请求代码。运行 `node scripts/bundle-care-gateway.mjs <临时目录下的文件路径>` 可以生成供 Supabase 编辑器部署的单文件。该函数使用平台提供的数据库连接，使用专属授权包校验调用，仅此函数关闭旧版 JWT 检查。公开项目标识和来源检查不能替代授权包。新建授权时按需初始化隔离的 `care_agent.sessions` 临时授权表，启用 RLS 并限制客户端角色访问。表中只有授权指纹、随机解密密钥、计数和有效期。到期后立即拒绝使用，下次签发时清理过期行。主动停用删除对应行。切勿为这个公开演示函数配置共用的模型密钥。

## 验证

首次运行浏览器测试时，若本机没有 Google Chrome 或 Playwright Chromium，可先执行 `npx playwright install chromium`。

- `npm run check` 依次执行静态检查、单元测试、两种构建和浏览器功能测试。测试覆盖四种身份、账号分配、任务认领与转交、随访改约与归档、跨日期时间轴、家属回复、手表核实、资料与报告切换、旧记录读写、量表图表、筛选、模拟同步和离线打开。
- `npm run test:visual` 重新构建后，在 1440px 和 390px 下对照 `docs/` 与新构建的文字、布局和截图。适用于要求界面保持一致的重构。截图不同时在 `test-results/` 中保留对照附件。
- 单独排查可运行 `npm run lint`、`npm test`，或在两种构建完成后运行 `npm run test:e2e`。

浏览器测试在本机子路径 `/doc-care-platform/` 下运行，使用隔离会话和模拟接口，不访问线上模拟库。请勿在前端代码、构建产物或测试中加入数据库管理密钥、真实账号或患者数据。

## Development

Use the [custom domain](https://momokoyjt.top/doc-care-platform/) or run `npm run agent:test` locally. Set each agent’s scopes and limits under **Assistants**. Save the changes for the next grant, then select **Configure API key** at the top of the page to issue it. Existing grants retain their original settings. Settings are per tab. Individual caps and the shared allowance both apply. Each manual test uses one call. Only use fictional records. Raw files are excluded from model requests.

Admins assign patients and monitor workload, handovers, overdue tasks and unanswered requests. Staff can delegate calls, review submissions, and hand over one or more tasks. The current owner remains responsible until the recipient accepts. Volunteers see assigned IDs and their own calls. Questions referred to staff are separate from internal notes. Families can request a callback or a new time, read replies, ask follow-up questions and view their care history.

Times use China Standard Time (UTC+8). Completion counts closures in the selected period against those closures plus currently due or undated work. Coverage counts distinct patients reached among eligible patients. Volunteer contacts count after approval. Use the built-in profiles for cross-site simulation. New accounts exist only in the current tab. Client-side role views are for demonstration only.

Run `npm ci` and `npm run dev` with Node.js 20.19+ (20.x) or 22.12+. The two entries are `index.html` and `try.html`. Edit modules in `src/`. Use `npm run check` to validate both builds and `npm run test:visual` to compare the UI with the current release. The web build goes to `dist/` and the self-contained pages to `offline/`. Neither command modifies the published files in `docs/`.
