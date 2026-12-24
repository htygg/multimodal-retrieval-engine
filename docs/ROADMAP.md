# 产品与技术建设路线图

[产品定义](01-product/product-vision.md) · [特性矩阵](01-product/feature-map.md) · [数据资产与导入设计](01-product/data-assets-and-ingestion.md) · [图片工作台设计](01-product/image-workbench.md)

## 一、建设策略

先建立平台级数据资产模型，再建设导入和检索闭环。避免先把所有能力做成 UI，再发现底层没有 Dataset、Schema、Template 和 Permission 等领域对象。

| 阶段 | 目标 | 核心交付 |
|---|---|---|
| P0 工程基础 | 可运行的 API 与检索最小闭环 | FastAPI、LanceDB Adapter、Collection、向量写入与检索 |
| P1 数据资产产品化 | 建立 Dataset 逻辑资产模型 | Dataset / Table / Schema / Version / 逻辑分区 / 成员权限 |
| P2 模板化数据接入 | 多场景可复用导入 | ImportTemplate、ImportJob、字段映射、预览校验、任务状态 |
| P3 多模态检索与治理 | 真实多模态内容检索 | Embedding Provider、全文/向量混合检索、样本浏览、质量报告、血缘 |
| P4 企业级运行 | 多团队共享与生产保障 | RBAC、审计、配额、对象存储治理、备份恢复、可观测与高可用验证 |

## 二、阶段 P0：已具备的工程基础

- [x] FastAPI 应用工程骨架
- [x] LanceDB 存储适配层
- [x] Collection 创建、数据写入和基础向量检索 API
- [ ] 幂等写入、更新删除、批次校验及过滤 DSL

## 当前已落地切片（P1.1：图片 Catalog 真实数据闭环）

- [x] 图片 Dataset 基础登记与同项目重名冲突校验
- [x] 图片导入、内容哈希去重、场景统计
- [x] 数据集列表与详情读取真实 LanceDB 数据
- [x] 平台总览读取真实 Dataset / 样本 / 表 / 容量统计
- [x] 旧版 SQLite 统计表向新统计字段的增量迁移
- [x] CI 全量运行：pytest、ruff check、TypeScript 检查与 Vite build 均通过
- [ ] 实际运行环境端到端验收（需使用目标环境导入真实数据验证）

**边界**：当前每个 Dataset 仍对应一张固定结构的图片表；不代表多模态 DatasetTable、动态 Schema、版本快照、权限、质量评测和导入任务已经实现。容量为原始图片字节数；业务场景分布不等于 Lance Fragment 或 IVF 分区。

## 当前开发切片（P1.1.1：数据集生命周期与图片工作台）

- [x] Dataset 名称、描述、负责人编辑 API 与 UI
- [x] Dataset 删除、归档和恢复 API 与 UI
- [x] 图片 Tags 列表字段与旧 Lance 表迁移（v2 → v3，历史图片默认空标签）
- [x] 图片单条元数据编辑、批量更新和删除 API
- [x] 图片导入时批量设置标签，标签目录自动登记
- [x] 图片检索支持场景、关键词和标签过滤
- [x] 图片工作台三栏布局：数据集导航、样本网格、样本详情
- [ ] CI 自动化验证与实际数据端到端验收

**边界**：标签当前为数据集范围内的扁平多值标签；尚未建设平台级标签本体、层级标签、标签权限和 AI 自动打标。数据集删除会清理当前及兼容版本的 LanceDB 图片表；请在生产环境使用前做好数据备份。当前图片工作台仍以图片为主，不代表视频、音频和文档样本管理已完成。

## 当前开发切片（P1.1.2：逻辑数据表与 Schema 版本目录）

- [x] DatasetTable 元数据模型：名称、展示名、描述、模态、底层存储映射和状态
- [x] Dataset 下逻辑数据表列表、创建、详情和元数据修改 API
- [x] SchemaDefinition 字段模型：类型、必填、默认值、约束和描述
- [x] Schema 版本递增、历史版本读取和变更说明
- [x] 基于 expected_version 的乐观并发控制，避免旧版本覆盖新版本
- [x] 字段命名、字段类型和重复字段校验
- [x] Schema 版本兼容性分析：字段新增、删除、类型变化和必填约束
- [x] API 自动化测试覆盖表生命周期、Schema 版本和冲突场景
- [ ] CI 全量验证与真实 Catalog 数据迁移验收
- [x] 数据集详情页新增逻辑表与 Schema 管理页签，接入真实 API（JSON Schema 编辑）
- [x] Dataset 删除时级联清理逻辑表和 Schema 元数据

**边界**：本切片仅建立平台元数据目录，不创建或变更物理 LanceDB Table，不代表动态 Schema 已约束现有图片写入。Schema 版本当前为追加式定义，尚未提供字段兼容性分析、迁移执行和数据快照。

## 当前开发切片（P1.2.1：图片语义检索首个垂直闭环）

- [x] Embedding Provider SPI 与 DashScope / QwenCloud REST 适配
- [x] 模型、维度、Endpoint、API Key 通过服务端环境变量配置
- [x] 独立语义向量表，不覆盖既有 192 维传统特征
- [x] Dataset 语义索引状态、模型 Profile 与 stale 检测
- [x] 图片语义索引重建 API
- [x] 文本搜图、图片语义搜图及 Scene / Tags 元数据过滤
- [x] 图片工作台提供传统特征 / 语义检索模式切换
- [ ] CI 与真实模型 API 端到端验证
- [ ] 真实图片集检索效果评估与 Recall@K / nDCG@K 基线

**边界**：P1.2.1 提供语义检索能力，P1.2.2 将索引构建改为单进程持久化异步任务；尚未实现多实例任务协调、Reranker、FTS + 向量 RRF、视频/音频检索和生产级模型服务运维。语义排序分是距离变换值，不是概率。

## 当前开发切片（P1.2.2：语义索引异步任务）

- [x] SQLite 持久化 IndexJob 与任务状态机
- [x] 后台 Worker 分批调用 Embedding Provider
- [x] 批次 checkpoint 与进程重启恢复
- [x] 批次失败指数退避、自动重试和人工重试
- [x] 任务进度、错误信息和历史查询 API
- [x] 批次边界取消与同 Dataset 重复任务保护
- [x] 新索引完整构建后切换 Catalog 指针，失败不影响旧索引
- [x] 图片工作台显示索引进度并支持取消
- [ ] CI 与真实模型 API 端到端验收
- [ ] 多进程/多副本任务协调（后续切换共享队列）

**边界**：当前 Worker 随 FastAPI lifespan 在单进程后台线程运行，面向本地单实例部署。不可直接横向启动多个 API Worker 或服务副本共享本地 SQLite/LanceDB。重试以批次为单位，单张图片永久失败隔离和死信队列仍需后续建设。

## 当前开发切片（P1.2.3：图片混合检索）

- [x] LanceDB FTS 索引 Catalog 与 stale 状态管理
- [x] filename / scene / caption 多字段 BM25 全文索引
- [x] 中文 2～3 字符 n-gram tokenizer
- [x] Keyword-only 检索 API
- [x] Vector + BM25 双通道召回
- [x] RRF 融合、去重和来源排名解释
- [x] Scene / Tags 过滤在各召回通道内执行
- [x] 图片工作台增加全文检索和混合检索模式
- [x] Recall@K、MRR、nDCG@K 离线指标函数
- [ ] CI 自动化与真实数据检索质量验收
- [ ] 大规模 FTS 异步构建、增量维护和性能压测
- [ ] Query 标注集及 Vector / BM25 / Hybrid 基线对比

## 当前开发切片（P1.2.4：Reranker 精排）

- [x] Reranker Provider SPI 与 HTTP JSON Gateway Adapter
- [x] Qwen3-VL-Reranker 2B 默认模型标识与推理服务配置
- [x] 文本 Query + 图片候选（缩略图、文件名、场景、标签、Caption）
- [x] 图片 Query + 图片候选的语义模式精排
- [x] Keyword / Semantic / Hybrid 三种召回模式支持显式精排
- [x] 候选精排上限、分数校验、排名解释
- [x] 精排开关与 UI 分数展示
- [x] Gateway Bearer Token 配置
- [ ] 真实 Qwen3-VL-Reranker 推理服务联调
- [ ] Vector / BM25 / Hybrid + Reranker 质量与时延对比
- [ ] 异步批处理、缓存、限流、熔断和降级策略

**边界**：当前是通用 HTTP JSON Gateway Contract，需模型网关实现协议适配；FastAPI 不直接加载 GPU 模型。精排同步执行，默认关闭，候选上限默认 50。视频、音频、文档重排尚未覆盖。

## 三、阶段 P1：数据资产产品化

- [ ] Tenant / Workspace / Project 资源模型
- [ ] Dataset 逻辑资产模型，不与单个 LanceDB Table 混同
- [x] DatasetTable 基础元数据目录与 CRUD API
- [x] SchemaDefinition 追加式版本管理 API
- [ ] Dataset 多表与底层物理表映射治理
- [x] Schema 字段兼容性分析 API
- [ ] Schema 迁移计划和实际数据校验
- [ ] ER 关系定义和可视化
- [ ] 业务逻辑分区定义及统计
- [ ] DatasetVersion 与底层数据快照关联
- [ ] DatasetMember、角色与资源级授权
- [ ] 样本浏览和多模态详情页
- [ ] 创建人、负责人、来源、标签、统计等资产元数据

## 四、阶段 P2：模板化数据接入

- [ ] 系统通用模板、行业模板、项目自定义模板
- [ ] 模板版本管理、复制、发布和复用
- [ ] 模板字段定义与目标 Schema 映射
- [ ] 文件、CSV / JSONL、OBS / S3、API 等接入方式
- [ ] 字段解析、类型转换、默认值和校验规则
- [ ] 导入前样本预览、重复检测和校验报告
- [ ] ImportJob 异步执行、进度、失败明细、重试和断点续传
- [ ] 可选 OCR、VLM、ASR、Embedding 处理策略
- [ ] 导入结果写入 DatasetTable，并更新统计与版本

## 五、阶段 P3：多模态检索与数据治理

- [ ] 文本、图片、音频、视频 Embedding Provider SPI
- [ ] 图文跨模态检索
- [x] 图片模态全文索引、向量检索和 RRF 混合排序（首个切片）
- [ ] Metadata Filter DSL 与检索结果解释
- [ ] 视频帧、音视频片段和时间范围检索
- [ ] 多模态资产浏览器
- [ ] 数据质量规则、评估任务和质量报告
- [ ] 数据血缘及处理模型版本追踪
- [ ] 多 Embedding 字段与索引配置管理

## 六、阶段 P4：企业级运行与治理

- [ ] Tenant / Workspace / Project / Dataset 权限继承
- [ ] Owner / Admin / Editor / Viewer / Searcher 角色模型
- [ ] 检索权限与原始对象下载权限分离
- [ ] API Key、服务账号和身份集成
- [ ] 审计、限流、配额和工作负载隔离
- [ ] 对象存储生命周期、归档、删除保护
- [ ] 备份恢复、Compaction、索引重建和故障恢复
- [ ] 指标、日志、链路追踪和告警
- [ ] 压力、长稳、并发和故障注入测试

## 七、阶段验收原则

每个阶段必须同时验收产品行为、API 契约、数据模型和权限边界。页面原型完成不代表后端能力完成；后端接口可调用也不代表具备生产级可靠性。所有性能、容量、可用性和恢复目标均需基于真实数据规模与压测结果确定。
