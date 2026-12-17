# 多模态检索引擎（Multimodal Retrieval Engine）

基于 **LanceDB SDK + FastAPI** 构建的企业级多模态检索服务。

> 当前仓库处于工程基础建设阶段。本项目的目标是逐步构建对标 LanceDB Enterprise 的企业级服务能力，并非声称当前版本已经具备完整的企业版能力。高可用、分布式协调、多租户隔离、备份恢复、可观测性和运维治理等能力，均需要后续逐步设计、实现和验证。

## 产品规划（草案）

[产品定义](docs/01-product/product-vision.md) · [业务场景与验收](docs/01-product/scenarios.md) · [特性全景](docs/01-product/feature-map.md) · [建议版本](docs/ROADMAP.md)

## 项目目标

- 提供多模态数据及其元数据的存储与检索能力。
- 通过稳定的 API 支持向量检索、元数据过滤和混合检索。
- Embedding 模型采用可插拔设计，文本、图像、音频、视频模型由外部 Provider 提供。
- 在服务层建设认证、租户边界、索引生命周期和运行管理能力。
- 通过存储适配层隔离 LanceDB SDK 的具体实现，降低底层技术变更对上层的影响。

## 总体架构（初始设计）

```text
业务客户端 / SDK
       |
       v
FastAPI 服务层（API、参数校验、认证入口）
       |
       +---- 数据资产 / Collection / 检索服务
       |                |
       |                +---- Embedding Provider 接口（规划中）
       |                +---- 检索查询规划器（规划中）
       |
       v
LanceDB 存储适配层
       |
       v
LanceDB 数据表与向量索引

对象存储（S3 / OBS / MinIO）保存大体积原始文件；
LanceDB 保存对象引用、元数据和向量字段。
```

## 快速开始

建议使用 Python 3.11 及以上版本。

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
uvicorn app.main:app --reload
```

- 健康检查： http://localhost:8000/api/v1/health
- API 文档： http://localhost:8000/docs

默认情况下，LanceDB 数据存储在 `./data/lancedb` 目录。

## 当前 API

- `GET /api/v1/health`：服务健康检查。
- `GET /api/v1/collections`：查询 Collection 列表。
- `POST /api/v1/collections/{name}`：创建 Collection，并指定向量维度。
- `POST /api/v1/collections/{name}/records`：写入数据记录。
- `POST /api/v1/search`：针对指定 Collection 执行向量检索。

当前版本接收预先计算好的向量。模型推理和不同模态的数据预处理与检索引擎解耦，后续通过 Provider 接口扩展。

## Web 管理控制台（预览版）

React + TypeScript 前端工程位于 `web/` 目录，当前提供可导航的管理界面原型，包含：

- 平台总览
- 数据集管理与索引管理
- 多模态检索实验室
- 数据接入
- 服务与 API 管理、租户与权限管理、运维监控

目前大部分页面使用明确标识的演示数据，**尚未与后端 API 完成真实对接**。仪表盘指标和检索结果不代表引擎的实时运行数据。

在另一个终端启动前端：

```bash
cd web
npm install
npm run dev
```

浏览器访问 http://localhost:5173。Vite 开发服务器会将 `/api` 请求代理到 http://localhost:8000 的 FastAPI 服务。

控制台功能范围和后续对接计划见 [docs/UI_CONSOLE.md](docs/UI_CONSOLE.md)。

## 开发与测试

```bash
pytest
ruff check .
ruff format --check .
```

## 建设路线

1. **工程基础**：API 契约、LanceDB 适配层、Collection 与数据记录生命周期。
2. **检索核心**：向量检索、元数据过滤、全文检索与混合排序。
3. **多模态能力**：可插拔 Embedding Provider、图文跨模态检索、音视频片段索引。
4. **企业级管理**：租户与项目隔离、RBAC 权限集成、审计、配额、限流和 API Key。
5. **生产级能力**：对象存储集成、备份恢复、高可用设计、指标追踪、压力与故障恢复测试。

详细内容见 [docs/ROADMAP.md](docs/ROADMAP.md) 和 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
