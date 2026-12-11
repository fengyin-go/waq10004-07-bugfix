# 生态监测台

生态监测站记录野外样方数据，沿样线核对比对植被覆盖与物种分布。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 监测样地 | `plot` | 监测样地 | 样地编号、样地类型、所在区域 |
| 植被样方 | `quadrat` | 植被样方 | 样方编号、植被类型、盖度 |
| 土壤剖面 | `soil` | 土壤剖面 | 剖面编号、土层深度、土壤类型 |
| 水样记录 | `watersample` | 水样记录 | 采样点编号、pH值、溶解氧 |
| 空气质量 | `airquality` | 空气质量 | 监测站点、污染物、浓度值 |
| 动物观测 | `wildlife` | 动物观测 | 物种名称、个体数量、活动类型 |
| 物候记录 | `phenology` | 物候记录 | 物种名称、物候阶段、记录日期 |
| 冠层覆盖 | `canopy` | 冠层覆盖 | 观测点编号、覆盖类型、郁闭度 |
| 凋落物 | `litter` | 凋落物 | 收集器编号、干重、收集日期 |
| 根系采样 | `root` | 根系采样 | 采样深度、根生物量、采样日期 |
| 昆虫诱捕 | `insect` | 昆虫诱捕 | 诱捕器编号、诱捕方式、捕获数量 |
| 鸟类调查 | `bird` | 鸟类调查 | 调查样线、鸟种名称、遇见数量 |
| 两栖调查 | `amphibian` | 两栖调查 | 调查水体、物种名称、数量统计 |
| 栖息地评估 | `habitat` | 栖息地评估 | 评估区域、栖息地类型、质量等级 |
| 干扰记录 | `disturbance` | 干扰记录 | 干扰类型、影响面积、发生日期 |
| 恢复样地 | `restoration` | 恢复样地 | 恢复措施、实施年份、覆盖面积 |
| 碳储量 | `carbon` | 碳储量 | 碳库类型、碳密度、估算方法 |
| 年度汇总 | `summary` | 年度汇总 | 汇总年份、监测指标、汇总人员 |

## ECO-P-17 资格错位修复与样方发放复查交付

- **资格规则**：植被样方「确认记录」落盘前，由 `frontend/src/eco/qualification.ts` 按
  「显式关联编号 → 登记编号 → 样方编号前缀（`ECO-P-17-Q1` → `ECO-P-17`）」精确解析登记号
  对应的真实监测样地。真实样地为「已撤回 / 未确认」时拒绝确认，工作台行状态保持不变，
  导出的 `quadrat.csv` 也不会写成「已确认」。两块同名样地（`ECO-P-17` 北坡已撤回、
  `ECO-P-18` 南坡有效）编号独立，同名旁地永远不能替代。Vue 工作台的规则入口在
  `src/domain/quadrat.ts` 的 `guardAction`，由 `local-service.runAction` 统一执行。
- **轻量多页入口**（无 Vue 运行时，生产构建下 `/quadrat` 确认入口可用前脚本传输约 11–22 KB，
  低于 40000 字节上限；`vite.config.ts` 把干净路径 `/quadrat`、`/review`、`/outteam`
  映射到对应 HTML，`vite dev` 与 `vite preview` 均生效）：
  - `quadrat.html`（`src/light/quadrat.ts`）：植被样方列表、资格徽标、确认守卫、CSV 导出、登记；
  - `review.html`（`src/light/review.ts`）：样方发放单复查交付入口——签收与回执找回、
    按原申请编号 `ECO-APPLY-20261211-01` 实领北坡补验任务（具名核验人沈砚）、
    回交证明（载明原样方号 `ECO-P-17-Q1` 与实际核验人）、南坡独立出队对账、
    北坡只续办 / 原整单一次整体派工 / 原批准人补证任务三条办结路径、回执与原样地版本核对；
  - `outteam.html`（`src/light/outteam.ts`）：南坡领队陆南的独立出队登记。
- **台账键**：通用模块仍在 `eco-monitor:entries`（`local-store.ts` 已改为跨标签读最新对象再按模块合并写，
  避免两个标签并发时互相覆盖）；发放单工作流在 `eco-monitor:dispatch:v1`，
  独立出队登记在 `eco-monitor:outteams:v1`。工作流引擎为框架无关的 `src/eco/engine.ts`，
  单测见 `frontend/tests/eco-dispatch.test.ts`。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `eco-monitor:entries` 这一项，或调用 `resetModule(模块)`。
