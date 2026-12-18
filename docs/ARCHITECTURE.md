# 技术架构设计

[架构图（HTML）](architecture.html) · [数据资产与导入模板设计](01-product/data-assets-and-ingestion.md)

## 一、架构边界

本项目不是简单地将 LanceDB SDK 包装成 HTTP 接口。LanceDB 负责底层数据组织、向量检索和索引能力；FastAPI 平台层负责业务资产、访问控制、数据接入、任务、审计和运维 API。

```text
业务应用 / Python SDK / Web 控制台
                 |
                 v
        FastAPI API Gateway
                 |
       +---------+----------+
       |                    |
       v                    v
  业务服务层             检索服务层
  Dataset / Schema       Query Planner
  Template / Import      Vector / FTS
  Version / Quality      Filter / Fusion
  Permission / Audit     Rerank
       |                    |
       +---------+----------+
                 |
          存储适配层 SPI
          /            \
         v              v
     LanceDB         平台元数据库
  Table / Vector     Dataset / RBAC
  Fragment / Index   Job / Schema / Audit
         |
         v
  对象存储 S3 / OBS / MinIO
  原始图片、音频、视频、文档
```

以上是目标逻辑架构，不代表所有组件已在当前代码中实现。

## 二、核心设计原则

1. **Dataset 不等同于 Table。** Dataset 是租户/项目下的逻辑数据资产，可以关联多张 DatasetTable；每张表再映射到底层 LanceDB Table 或 Collection。
2. **Schema 与 Import Template 分离。** Schema 定义目标数据结构；模板定义来源解析、字段映射、转换和处理策略；ImportJob 固化一次执行时使用的模板版本及参数。
3. **业务元数据与物理布局分离。** 地区、季节、天气等字段首先作为可过滤的业务元数据，不自动转成物理分区。
4. **权限校验前置。** 每次数据集列表、样本读取、写入、检索、原始对象下载均应进行资源级鉴权。检索权限与下载原始文件权限分离。
5. **模型推理解耦。** OCR、VLM、ASR、Embedding 通过 Provider 接口接入；模型版本和向量空间信息需要随数据与索引记录。
6. **底层 SDK 通过适配层封装。** LanceDB SDK 调用集中在存储适配层，避免业务服务直接依赖底层 SDK 对象。

## 三、核心领域对象

| 对象 | 职责 | 主要关联 |
|---|---|---|
| Tenant | 租户边界 | Workspace |
| Workspace | 工作空间 | Project |
| Project | 项目和资源归属 | Dataset |
| Dataset | 逻辑数据资产 | Version、Table、Schema、Permission |
| DatasetVersion | 可复现的数据快照/版本 | Dataset、Table Snapshot |
| DatasetTable | Dataset 下的逻辑数据表 | Schema、LanceDB Table |
| SchemaDefinition | 字段、类型、约束及版本 | DatasetTable |
| PartitionDefinition | 业务逻辑分区规则 | DatasetTable |
| ImportTemplate | 可复用的导入映射配置 | Schema、ImportJob |
| ImportJob | 一次导入执行实例 | Template Version、Dataset |
| IndexDefinition | 索引配置和状态 | DatasetTable、Embedding Space |
| QualityReport | 数据质量评估结果 | DatasetVersion |
| DatasetMember | 数据集成员关系 | Dataset、Principal、Role |
| PermissionPolicy | 资源操作授权策略 | Principal、Resource |
| AuditLog | 关键操作留痕 | Actor、Resource、Action |

平台元数据库建议使用关系型数据库承载上述管理实体。不要把权限、模板、任务状态和数据集负责人等管理属性塞入 LanceDB 的业务数据行。

## 四、数据模型与分区语义

### 4.1 记录字段分类

- **系统字段**：asset_id、modality、created_at、source_uri、dataset_version。
- **业务字段**：region、season、weather、scene_type、event_type。
- **技术字段**：embedding、embedding_model、model_version、frame_timestamp、transcript。

业务字段由 Schema 定义并可扩展，不在 Pydantic 模型中为每个行业场景写死字段。

### 4.2 三类分区必须区分

| 概念 | 含义 | 管理位置 |
|---|---|---|
| 业务逻辑分区 | 按地区、日期、场景等组织业务数据 | Dataset 分区管理 |
| Lance Fragment | Lance 数据文件的物理组织单元 | 存储详情 / 运维 |
| IVF 分区 | 向量索引内部聚类结构 | 索引详情 |

不能把三种数量合并成一个“分区数”。

### 4.3 多模态资产建模

图片、音频、视频和文档应保留原始对象 URI、内容摘要、媒体属性和处理状态。长视频和长音频建议采用“父资产 + 时间片段”建模，片段记录包含起止时间、文本描述、Embedding 和父资产 ID。

## 五、导入模板与导入任务

导入流程建议为：

```text
选择 Dataset
  → 选择 Import Template 及版本
  → 选择文件 / OBS / S3 / API 数据源
  → 解析样本与字段映射
  → Schema 校验 / 去重 / 质量检查
  → 选择 OCR / VLM / ASR / Embedding 策略
  → 预览确认
  → 创建 ImportJob
  → 异步处理、重试、错误明细
  → 写入 DatasetTable / LanceDB
  → 更新 Dataset 统计与版本
```

模板与 Schema 不是同一个对象。模板可以被多个 Dataset 复用，但导入时必须映射到目标 DatasetTable 的 Schema。一次导入任务需固化模板版本、Schema 版本、模型配置版本和用户填写的参数，保证可追溯。

## 六、权限模型

资源层级为 Tenant → Workspace → Project → Dataset → DatasetTable / Index。采用 RBAC 与资源级授权结合：

- Owner：数据集所有者，可管理成员、Schema、数据及生命周期。
- Admin：管理数据集配置与运行操作，授权范围由策略限定。
- Editor：写入、更新数据，管理 Schema 和索引。
- Viewer：查看元数据与样本（下载另行授权）。
- Searcher：通过 API 执行检索，不具备数据修改权限。

授权支持项目继承和数据集直接授权。拒绝优先级、撤权生效时间、服务账号身份和审计事件必须在共享部署前落实。

## 七、部署形态与可靠性

- **本地开发**：单个 FastAPI 进程连接本地 LanceDB，适合开发和功能验证。
- **共享服务**：横向扩展前验证共享存储拓扑、并发写入、锁与索引维护语义；需要写入协调或单写者策略时应明确实现。
- **生产候选**：明确备份恢复、Compaction、索引重建、故障恢复、数据一致性、容量和 SLO，并通过压力与故障注入验证。

不能仅通过增加 FastAPI 实例推导出 LanceDB 高可用或分布式写入能力。
