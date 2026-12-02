# 商品详情 Agent 工具层实施计划

1. 扩展 CanvasAgentOp 和批次校验，补移动、分组、解组、成员替换。
2. 新增 ProductDetailProject 画布映射字段。
3. 新增 Agent 商品详情工具模块：项目读取、Brief 更新、按选中图片顺序生成、分镜生成、费用估算、应用到画布、生成状态。
4. 将站点工具上下文接入 applyOps，统一写操作确认，并移除 Agent 自动跨页面跳转。
5. 增加 Agent 工具和画布操作单元测试。
6. 运行 typecheck、Web 测试和 Desktop 检查。

