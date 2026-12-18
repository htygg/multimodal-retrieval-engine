# P1.2 多模态语义检索设计

## 1. 目标与范围

将当前图片工作台从传统视觉特征检索升级为视觉语义检索，第一切片只落地图片模态：
- 图片向量化入库与索引重建。
- 自然语言文本搜图。
- 图片语义以图搜图。
- Scene / Tags 元数据过滤。
- 语义索引状态、模型版本和维度管理。
- 保留原有 192 维颜色直方图 + 空间特征检索，作为传统特征模式。

本切片不宣称已实现视频、音频、文档检索，也不包含生产级异步任务、模型服务集群管理、Reranker 和多路 RRF 融合。

## 2. 模型选型

### 云端验证路径

默认适配 DashScope / QwenCloud 多模态 Embedding REST API：
- 新加坡区域可选 `tongyi-embedding-vision-plus`，默认 1152 维。
- `tongyi-embedding-vision-flash` 可作为低成本选项，默认 768 维。
- API Key、Endpoint、模型和维度均由环境变量配置。
- 该服务支持独立文本与图片向量，二者处于可跨模态比较的语义空间。
- 图片通过 Base64 Data URI 传输；当前适配器统一压缩为 JPEG，单张控制在 2.9 MB 以下。

参考：
- [QwenCloud 多模态 Embedding API](https://docs.qwencloud.com/api-reference/multimodal-embedding/dashscope-multimodal-embedding)
- [QwenCloud Embedding 模型选择](https://docs.qwencloud.com/developer-guides/embeddings/embedding)

### 自建推理路径

后续通过相同 Provider SPI 接入自建 Qwen3-VL-Embedding-2B / 8B。开源模型支持文本、图片、视频统一向量空间；本地推理服务的协议适配单独实现，不假设其接口与 DashScope REST 完全相同。

参考：[Qwen3-VL-Embedding 官方仓库](https://github.com/QwenLM/Qwen3-VL-Embedding)

## 3. 逻辑架构

```mermaid
flowchart TB
  UI[检索工作台] --> API[FastAPI Search API]
  API --> Planner[Query Planner]
  Planner --> EP[Embedding Provider SPI]
  EP --> Cloud[DashScope / QwenCloud]
  EP -. future .-> Local[Self-hosted Qwen3-VL]
  Planner --> LS[LanceDB semantic table]
  LS --> Result[Semantic candidates]
  Result --> Filter[Scene / Tags filters]
  Filter --> UI
  Ingest[Existing image assets] --> Rebuild[Semantic index rebuild]
  Rebuild --> EP
  EP --> Rebuild
  Rebuild --> LS
```

## 4. 存储设计

不修改现有图片主表，不覆盖旧的 192 维 `vector` 字段。

每个 Dataset + Embedding Profile 对应独立的语义向量表：
- 表名由 Dataset ID、模型名和维度生成稳定 profile key。
- `id`：原图片内容 ID，与主表一一对应。
- `vector`：指定维度的归一化语义向量。
- `filename / scene / tags / caption / width / height`：检索展示和元数据过滤的轻量副本。

SQLite Catalog 增加 `semantic_indexes`，记录 Dataset 当前使用的模型、维度、物理表名、已索引数量、更新时间和 stale 状态。

每次重建生成唯一的不可变语义表名。先完整写入新表，再通过 SQLite Catalog 原子更新当前表指针，最后清理旧表；模型 API 或写入失败时保留旧表和旧指针。该方式适配 LanceDB Embedded 不支持 rename_table 的限制。

样本新增、修改和删除都会将语义索引标记为 stale。索引未覆盖全部样本或 stale 时拒绝语义检索，避免静默漏召回；需要重新构建索引。

## 5. 检索流程

### 文本搜图

```text
自然语言 Query
  → Embedding Provider.embed_text
  → 归一化向量
  → LanceDB vector search
  → Scene / Tags 过滤
  → 返回 TopK 图片与语义距离/排序分
```

### 以图搜图

```text
上传参考图片
  → 解码与安全校验
  → JPEG 规范化
  → Embedding Provider.embed_image
  → LanceDB vector search
  → Scene / Tags 过滤
  → 返回 TopK 图片
```

当前语义排序分为便于 UI 展示的距离变换值 `1 / (1 + distance)`，不是模型校准后的概率或百分比。跨模型的分数不可直接比较。

### 传统检索

保持原有颜色 + 空间特征逻辑，默认模式不变。用户显式切换到语义模式后才调用 Embedding Provider。

## 6. API

| Method | Endpoint | 用途 |
|---|---|---|
| GET | `/api/v1/datasets/{id}/semantic-index` | 查看模型配置、索引数量、是否过期 |
| POST | `/api/v1/datasets/{id}/semantic-index/rebuild` | 重建当前 Dataset 语义向量表 |
| POST | `/api/v1/datasets/{id}/search` | `mode=legacy` 或 `mode=semantic` |

Search 使用 multipart/form-data：
- `mode=semantic`
- `q=夜间道路上的挖掘机`，或上传 `file`
- 可选 `scene`、`tags`
- 可选 query string `limit`、`offset`

## 7. 配置

在后端 `.env` 中设置：
- `SEMANTIC_EMBEDDING_ENABLED=true`
- `SEMANTIC_EMBEDDING_PROVIDER=dashscope`
- `SEMANTIC_EMBEDDING_API_KEY=<your-key>`
- `SEMANTIC_EMBEDDING_ENDPOINT=<regional-endpoint>`
- `SEMANTIC_EMBEDDING_MODEL=tongyi-embedding-vision-plus`
- `SEMANTIC_EMBEDDING_DIMENSION=1152`

API Key 只保存在服务端环境变量，不下发到浏览器，也不能提交到 Git。

## 8. 当前边界与下一步

当前已实现的首个垂直切片：
- Provider SPI 与 DashScope REST 适配。
- 图片语义索引重建。
- 文本/图片跨模态语义召回。
- Scene / Tags 过滤。
- stale 检测和 UI 模式切换。

后续切片：
1. 异步 IndexJob、批次进度、失败重试和断点续跑。
2. 向量索引创建策略、召回性能和规模测试。
3. BM25 / FTS + 向量召回 + RRF 混合排序。
4. Qwen3-VL-Reranker 精排与检索解释。
5. 视频帧、音频片段和文档图像接入。
6. 自建 GPU 推理 Provider、限流、缓存和模型健康检查。

生产化前必须补充：身份鉴权、API Key 管理、配额、并发写入策略、持久化任务队列、指标/日志/追踪和压测。
