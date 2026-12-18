# 数据资产与模板化接入设计

## 1. 设计目标

将多模态数据从“一个向量集合”提升为可治理、可复用、可追溯的业务数据资产。平台以 Dataset 作为逻辑资产管理单元，以 DatasetTable 组织数据结构，以 LanceDB Table / Collection 承载底层数据与向量检索。

## 2. 核心对象关系

```text
Tenant
  └── Workspace
       └── Project
            └── Dataset
                 ├── DatasetVersion
                 ├── DatasetTable
                 │    ├── SchemaDefinition
                 │    └── LanceDB Table / Collection
                 ├── PartitionDefinition
                 ├── ImportJob ← ImportTemplate
                 ├── QualityReport
                 └── DatasetMember / PermissionPolicy
```

Dataset 是逻辑数据资产，不等同于单个 LanceDB Table。一个 Dataset 可包含多张逻辑表，例如媒体资产表、视频片段表、实体表、标注表和关系表。每张逻辑表关联自己的 Schema 版本和底层存储映射。

## 3. 数据集信息模型

### 3.1 基本元数据

- dataset_id：稳定唯一标识。
- name、display_name、description：技术名称、展示名称和说明。
- business_domain、business_scene：业务域和业务场景。
- tenant_id、workspace_id、project_id：资源归属。
- creator_id、owner_id：创建人和业务负责人。
- visibility、status、tags：可见范围、生命周期状态和标签。
- created_at、updated_at：创建与更新时间。

记录数、容量、表数量、逻辑分区数等属于统计指标，应由任务或后台统计刷新，不应由用户随意编辑。

### 3.2 数据表与 Schema

DatasetTable 描述 Dataset 下的一张逻辑表，包含表名、说明、模态、Schema 版本、底层存储映射和统计信息。

字段分为三类：

| 字段类别 | 示例 | 管理原则 |
|---|---|---|
| 系统字段 | asset_id、modality、created_at、source_uri | 平台统一定义 |
| 业务字段 | region、season、weather、scene_type | 按业务 Schema 扩展 |
| 技术字段 | embedding、embedding_model、frame_timestamp | 由处理和检索能力维护 |

Schema 应支持类型、必填、默认值、枚举、约束、描述和版本变更。模板字段需要映射到目标 Schema，不能绕过 Schema 校验直接写入。

### 3.3 分区概念

必须区分：

1. 业务逻辑分区：按地区、日期、业务场景等组织和筛选数据。
2. Lance Fragment：Lance 底层数据文件组织单元。
3. IVF 索引分区：向量索引内部聚类结构。

业务字段不自动等同于物理分区。只有在数据规模和查询模式验证后，才配置物理布局策略。

## 4. Import Template 与 Schema 的边界

- Schema 定义目标数据最终应符合的结构和约束。
- Import Template 定义外部数据如何解析、转换并映射到目标 Schema。
- ImportJob 记录一次真实导入执行，包括模板版本、Schema 版本、模型配置版本、输入来源、参数、进度和错误明细。

模板可被多个 Dataset 复用，但每次导入必须指定目标 Dataset / DatasetTable，并完成字段映射与 Schema 校验。

## 5. 模板结构

| 配置部分 | 内容 |
|---|---|
| 模板基础信息 | 名称、适用业务场景、支持模态、作用范围、版本 |
| 字段定义 | 字段名、类型、必填、默认值、枚举、校验规则 |
| 数据源解析 | 文件格式、目录规则、CSV / JSONL 列映射、对象存储路径 |
| 字段映射 | 来源字段 → 目标 Schema 字段、类型转换、默认值 |
| 处理策略 | OCR、VLM、视频抽帧、ASR、Embedding 等可选处理 |
| 写入配置 | 目标表、主键规则、去重策略、批量参数 |
| 发布治理 | 草稿、发布、停用、复制、版本和适用范围 |

模板范围建议支持平台级系统模板、租户级行业模板、项目级自定义模板。模板新版本不覆盖历史任务引用的旧版本。

## 6. 行业模板示例

| 模板 | 业务字段示例 | 支持模态 |
|---|---|---|
| 户外旅行 | 地区、季节、天气、景点类型、活动类型、拍摄时间 | 图片、视频、文本 |
| 交通视频 | 道路区域、车辆类型、事件类型、采集时间 | 视频、图片 |
| 工业音频 | 设备类型、生产线、声音类型、采样率 | 音频、文本 |
| 通用多模态 | 平台公共字段、自定义标签 | 图片、视频、音频、文本 |

以上业务字段是模板示例，不应写死为平台公共字段。用户可以从行业模板复制后扩展字段。

## 7. 导入交互流程

```text
选择目标 Dataset
  → 选择 Import Template 及版本
  → 选择文件上传 / OBS / S3 / API
  → 解析样本
  → 配置来源字段与目标 Schema 映射
  → 校验必填、类型、枚举、重复和文件可读性
  → 选择可选的 OCR / VLM / ASR / Embedding 处理
  → 预览确认
  → 创建 ImportJob
  → 异步处理、重试、错误明细
  → 写入 DatasetTable / LanceDB
  → 更新统计、质量报告和数据版本
```

导入任务需要支持任务状态、进度、分阶段日志、错误行定位、失败重试、幂等处理和可恢复执行。不能仅以一个“上传成功”作为数据导入完成。

## 8. 权限模型

资源层级建议为 Tenant → Workspace → Project → Dataset → DatasetTable / Index。角色建议包括 Owner、Admin、Editor、Viewer、Searcher。检索权限和原始对象下载权限分开配置；对列表、读取、写入、检索、导出、下载、授权和删除操作均执行资源级鉴权并记录审计。

## 9. 建设顺序

1. 先实现 Dataset / DatasetTable / Schema / Version 元数据模型。
2. 再实现 ImportTemplate / ImportJob 和字段映射校验。
3. 随后接入文件与对象存储数据源。
4. 最后逐步接入 OCR、VLM、ASR、Embedding 和质量评估任务。
