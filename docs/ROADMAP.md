# 产品与技术建设路线图

[产品定义](01-product/product-vision.md) · [特性矩阵](01-product/feature-map.md) · [数据资产与导入设计](01-product/data-assets-and-ingestion.md)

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
- [x] Docker 与 pytest 基础配置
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

## 三、阶段 P1：数据资产产品化

- [ ] Tenant / Workspace / Project 资源模型
- [ ] Dataset 逻辑资产模型，不与单个 LanceDB Table 混同
- [ ] Dataset 多表关联及数据表管理
- [ ] SchemaDefinition、字段类型、约束与版本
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
- [ ] 全文索引、向量检索和混合排序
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
