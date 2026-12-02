# 商品详情 Agent 工具层升级设计

- 状态：已由用户确认进入实现
- 日期：2026-12-01
- 范围：共享商品详情项目、画布批量事务、Agent 领域工具、费用预估、写操作确认
- 本期不修改版本号、不打包、不推送、不增加云端同步

## 1. 目标

让同一个商品详情项目同时具备两个入口：

- 商品详情工作台：结构化 Brief、分镜、生成状态、长图与 ZIP 导出
- 无限画布：以商品详情分组和页面节点呈现，支持 AI 规划、批量生成和视觉编辑

两个入口共享同一份 ProductDetailProject。工作台负责确定性结果，画布负责探索和批量编排。

## 2. Agent 工具

新增以下工具：

- product_detail_list_projects
- product_detail_get_project
- product_detail_create_project
- product_detail_generate_from_images
- product_detail_update_brief
- product_detail_generate_storyboard
- product_detail_estimate_cost
- product_detail_apply_to_canvas
- product_detail_generation_status

所有写操作和产生模型费用的工具都必须经过统一确认策略。Agent 执行详情页生成时不得自动切换页面；画布和工作台必须原地完成各自操作。

## 3. 画布事务

CanvasAgentOp 增加：

- move_nodes
- group_nodes
- ungroup_nodes
- set_group_members

所有批次必须满足：

- 单批最多 200 个操作
- 单画布最多 80 个节点
- 新增节点 ID 不得重复
- 引用节点必须存在
- 分组至少包含两个非分组节点
- 不合法批次整批失败，不产生部分写入

## 4. 商品详情到画布映射

- 一个商品详情项目对应一个画布分组
- 每个 StoryboardPage 对应一个页面底图节点和一个文案节点
- 页面底图节点与文案节点统一进入商品详情分组
- 页面节点 metadata 保存 projectId、pageId、role、order、文案和生成参数
- ProductDetailProject 保存 canvasProjectId 和 canvasGroupId
- `product_detail_apply_to_canvas` 一次事务创建分组和页面节点。`product_detail_generate_from_images` 读取画布选中图片或工作台素材，按用户给定顺序生成一图一页的详情页分镜。

## 5. 安全与费用

- 手动确认模式覆盖画布写入、Brief 修改、分镜生成、图片/视频生成、素材写入
- 费用工具读取模型广场价格，返回预计费用；无法确定时明确标记 estimated=false
- Agent 不直接承诺已扣费或已预留积分

## 6. 验收

- 单元测试覆盖批次校验、移动、分组、解组和成员替换
- 商品详情工具覆盖项目读取、Brief 更新、费用估算和画布节点生成
- TypeScript、Web 测试、Desktop 检查全部通过

