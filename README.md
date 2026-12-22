# 多模态检索引擎（Multimodal Retrieval Engine）

基于 **LanceDB SDK + FastAPI** 构建的企业级多模态数据管理与检索服务。

> 本项目目标是逐步建设对标 LanceDB Enterprise 的企业级服务能力。当前已具备图片工作台、基础检索 API，以及接入真实 Catalog 的平台总览和数据集管理；逻辑数据表与 Schema 版本目录 API 已进入开发。多表 Schema 约束、模板导入、RBAC、质量治理等仍处于后续建设阶段，控制台中未接入真实 API 的页面仅用于产品交互验证。

## 产品文档

- [产品定位与边界](docs/01-product/product-vision.md)
- [业务场景与验收](docs/01-product/scenarios.md)
- [产品特性全景](docs/01-product/feature-map.md)
- [数据资产与导入模板设计](docs/01-product/data-assets-and-ingestion.md)
- [技术架构设计](docs/ARCHITECTURE.md)
- [多模态语义检索设计](docs/02-architecture/semantic-retrieval.md)
- [Web 控制台说明](docs/UI_CONSOLE.md)
- [建设路线图](docs/ROADMAP.md)
- [架构图（HTML）](docs/architecture.html)

## 核心产品模型

```text
Tenant
  └── Workspace
       └── Project
            └── Dataset（逻辑数据资产）
                 ├── DatasetVersion
                 ├── SchemaDefinition
                 ├── DatasetTable
                 │    └── LanceDB Table / Collection
                 ├── PartitionDefinition（业务逻辑分区）
                 ├── ImportJob ← ImportTemplate
                 ├── QualityReport
                 └── DatasetMember / PermissionPolicy

对象存储：原始图片、音频、视频、文档
LanceDB：结构化记录、元数据、Embedding、索引
平台元数据库：数据集管理元数据、权限、任务、审计、版本关系
```

Dataset 是平台管理的逻辑资产，不等同于单个 LanceDB Table。一个 Dataset 可以关联多张数据表，并通过 Schema、版本、分区、权限和质量报告进行统一管理。

## 当前统一控制台原型

唯一高保真产品原型位于 `web/`，采用 React + TypeScript + Vite + Ant Design + ECharts。旧版独立 Prism HTML 原型已合并并移除，避免双版本维护。

- 平台总览：资产与服务概况。
- 项目管理：项目、数据集归属和成员概况。
- 数据集管理：列表字段、数据集详情及概览、数据表、逻辑分区、Schema、样本、质量、版本、权限、操作记录等 Tab。
- 导入模板：系统通用模板、行业模板和业务模板入口。
- 导入任务与任务中心：统一查看导入、数据处理、索引构建任务。
- 检索实验室、检索历史、索引管理、模型目录、服务与 API、租户权限、运维监控入口。

## 图片工作台（本地开发版）

启动后默认打开图片工作台。图片工作台、数据集列表/详情和平台总览共用真实 Catalog API；项目、导入模板、导入任务、任务中心等其余页面仍使用演示数据。

1. 新建数据集，输入项目名和数据集名。项目名用于分组，同项目内数据集名唯一。
2. 导入 JPEG、PNG 或 WebP 图片，填写场景和可选描述。每张最多 10 MB、2400 万像素。按文件内容在数据集内去重。浏览器逐张提交，完成后显示导入结果。
3. 按场景筛选，用文件名、描述或场景关键词查询，点击缩略图预览原图。默认传统检索使用 16-bin RGB 颜色直方图与 4×4 空间特征组成的 192 维描述子；切换到语义检索后，可通过配置的多模态 Embedding Provider 构建语义索引，支持文本搜图和图片语义搜图。关键词与混合检索还需先构建全文索引。语义索引需要在后端配置 API Key 并执行索引构建，未配置时传统检索仍可用。具体配置、模型区域限制和 API 说明见 [多模态语义检索设计](docs/02-architecture/semantic-retrieval.md)。

仅限可信本地环境，使用单进程 FastAPI。默认在 `./data/assets`（环境变量 `ASSET_ROOT`）保存 SQLite 目录和 LanceDB 图片表，包括原图及缩略图。每个图片 Dataset 当前使用一张固定结构的图片表。新版特征表使用 `images_v3_<dataset_id>`；首次访问旧版表时会按原始图片重建特征并迁移到新版表。尚无身份认证、项目授权和快照恢复，勿直接对外开放或导入敏感数据。

## 本地启动

后端（Python 3.11+）：

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
uvicorn app.main:app --reload
```

前端（另开终端）：

```bash
cd web
npm install
npm run dev -- --host 127.0.0.1
```

访问 http://127.0.0.1:5173；后端 API 文档为 http://localhost:8000/docs。

## 当前后端 API 基础

- `GET /api/v1/health`
- `GET /api/v1/datasets`、`POST /api/v1/datasets`、`GET /api/v1/datasets/overview`、`GET /api/v1/datasets/{id}`
- `POST /api/v1/datasets/{id}/images`、`GET /api/v1/datasets/{id}/images/{key}`
- `POST /api/v1/datasets/{id}/search`
- `GET /api/v1/datasets/{id}/tables`、`POST /api/v1/datasets/{id}/tables`
- `GET /api/v1/datasets/tables/{table_id}`、`PATCH /api/v1/datasets/tables/{table_id}`
- `GET /api/v1/datasets/tables/{table_id}/schemas`、`POST /api/v1/datasets/tables/{table_id}/schemas`
- `GET /api/v1/datasets/tables/{table_id}/schemas/{version}`
- `GET /api/v1/datasets/tables/{table_id}/schemas/compatibility?from_version=1&to_version=2`
- `GET /api/v1/collections`
- `POST /api/v1/collections/{name}`
- `POST /api/v1/collections/{name}/records`
- `POST /api/v1/search`

DatasetTable / Schema API 当前管理逻辑元数据，不创建或变更物理 LanceDB Table，也尚未将 Schema 约束接入图片写入链路。模板、权限、质量、版本快照等业务对象仍需后续建设。

## 开发与测试

```bash
pytest
ruff check .
ruff format --check .
cd web && npm run build
```

## 建设原则

1. 业务 Dataset 与物理 LanceDB Table 解耦。
2. Import Template 描述外部数据到目标 Schema 的映射，不替代 Schema。
3. 业务元数据、系统字段、技术字段分层管理。
4. 检索权限与原始对象下载权限分开控制。
5. 逻辑分区、Lance Fragment 和 IVF 索引分区分别建模。
6. 高可用、备份恢复、并发写入和多实例部署必须通过架构验证与测试，不因增加 FastAPI 实例而默认成立。
