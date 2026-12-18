# 多模态检索引擎（Multimodal Retrieval Engine）

基于 **LanceDB SDK + FastAPI** 构建的企业级多模态数据管理与检索服务。

> 本项目目标是逐步建设对标 LanceDB Enterprise 的企业级服务能力。当前仓库包含 FastAPI 基础检索 API 和 React 管理控制台原型；数据集业务管理、导入模板、RBAC、质量治理等页面目前主要用于产品交互验证，不能视为已完成的后端能力。

## 产品文档

- [产品定位与边界](docs/01-product/product-vision.md)
- [业务场景与验收](docs/01-product/scenarios.md)
- [产品特性全景](docs/01-product/feature-map.md)
- [数据资产与导入模板设计](docs/01-product/data-assets-and-ingestion.md)
- [技术架构设计](docs/ARCHITECTURE.md)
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

- 平台总览：资产与服务概况。\n- 项目管理：项目、数据集归属和成员概况。
- 数据集管理：列表字段、数据集详情及概览、数据表、逻辑分区、Schema、样本、质量、版本、权限、操作记录等 Tab。
- 导入模板：系统通用模板、行业模板和业务模板入口。
- 导入任务与任务中心：统一查看导入、数据处理、索引构建任务。
- 检索实验室、检索历史、索引管理、模型目录、服务与 API、租户权限、运维监控入口。

**当前页面使用演示数据，按钮与表单为交互原型，不代表真实后端操作已实现。** 当前 FastAPI 后端仍以基础 Collection 与向量写入/检索 API 为主。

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
npm run dev
```

访问 http://localhost:5173；后端 API 文档为 http://localhost:8000/docs。

## 当前后端 API 基础

- `GET /api/v1/health`
- `GET /api/v1/collections`
- `POST /api/v1/collections/{name}`
- `POST /api/v1/collections/{name}/records`
- `POST /api/v1/search`

当前检索 API 以调用方预先计算的向量为主。Dataset、模板、权限、质量、版本等业务对象尚需在平台元数据库和服务层实现。

## 开发与测试

```bash
pytest
ruff check .
ruff format --check .
```

## 建设原则

1. 业务 Dataset 与物理 LanceDB Table 解耦。
2. Import Template 描述外部数据到目标 Schema 的映射，不替代 Schema。
3. 业务元数据、系统字段、技术字段分层管理。
4. 检索权限与原始对象下载权限分开控制。
5. 逻辑分区、Lance Fragment 和 IVF 索引分区分别建模。
6. 高可用、备份恢复、并发写入和多实例部署必须通过架构验证与测试，不因增加 FastAPI 实例而默认成立。
