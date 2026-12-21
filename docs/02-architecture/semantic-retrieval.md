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

## 8. 异步索引任务（P1.2.2）

语义索引构建改为持久化后台任务。HTTP API 只负责创建任务、查询进度、取消和重试，不再等待全量图片完成 Embedding。

### 任务状态

```text
queued → running → queued → running → completed
                    ↘ retrying → queued
                    ↘ failed
queued/running → cancelled
```

- `queued`：等待 Worker 领取。
- `running`：正在处理一个批次。
- `retrying`：当前批次失败，按指数退避等待重试。
- `completed`：全部图片完成并切换 Catalog 当前索引指针。
- `failed`：超过最大重试次数，可人工重新执行。
- `cancelled`：用户取消，当前批次边界停止。

### 持久化与断点续跑

SQLite Catalog 新增 `semantic_index_jobs`，记录任务、模型 Profile、目标 LanceDB 表、批次大小、总量、已处理量、offset checkpoint、重试次数、下次执行时间、取消标志和错误信息。

每个任务写入唯一 staging 表。每批处理成功后才更新 checkpoint。若进程在 LanceDB 写入成功、SQLite checkpoint 尚未提交时退出，重跑该批会先按图片 ID 删除 staging 中同批记录，再写入新向量，避免重复数据。进程重启时将遗留的 running 任务恢复为 queued，从最近一次已提交的 checkpoint 继续。

### Worker 与部署边界

当前 Worker 由 FastAPI lifespan 启动，采用单进程后台线程，每次处理一个批次，批次之间让出执行权。SQLite 持久化任务状态，LanceDB 保存向量。当前部署要求单个 FastAPI Worker 进程；不能直接横向启动多个 Uvicorn/Gunicorn Worker 或多副本共同消费本地 SQLite/LanceDB。

未来多实例生产部署应替换为具备原子 claim、租约、心跳和死信队列的共享任务系统（如 Redis Streams / RabbitMQ / Kafka + 独立 Worker），而不是依赖进程内锁。

### API

| Method | Endpoint | 用途 |
|---|---|---|
| POST | `/api/v1/datasets/{id}/semantic-index/rebuild` | 创建索引任务，返回 202 和 job_id |
| GET | `/api/v1/datasets/{id}/semantic-index/jobs` | 查询任务历史 |
| GET | `/api/v1/datasets/{id}/semantic-index/jobs/{job_id}` | 查询进度和错误 |
| POST | `/api/v1/datasets/{id}/semantic-index/jobs/{job_id}/cancel` | 请求取消 |
| POST | `/api/v1/datasets/{id}/semantic-index/jobs/{job_id}/retry` | 重新执行失败/取消任务 |

当前默认批次大小 16，可通过请求参数调整为 1–64。单批失败最多自动重试 5 次，采用 2 秒起步、最高 300 秒的指数退避。取消在批次边界生效；正在进行的模型 API 调用不会被强制中断。

### 一致性保护

- 创建任务时记录图片主表版本；处理过程中发现版本变化则停止任务，不发布不完整索引。
- 只有全量批次成功后才更新 `semantic_indexes` 当前表指针。
- 旧的已发布索引在新索引成功发布后才清理。
- 同一 Dataset 同时只允许一个 queued/running/retrying 任务。
- 任务重试沿用原 staging 表与 checkpoint；用户重新发起任务则创建新的 staging 表。

当前仍需后续补齐：任务心跳/租约、多进程协调、单图片永久失败隔离、指标告警和大规模压测。

## 10. 混合检索（P1.2.3）

### 目标

在现有图片语义检索上增加 LanceDB BM25 全文召回和 RRF 融合，提供统一的文本检索入口。传统颜色/空间特征检索保持独立，不参与本次 RRF。

### 逻辑链路

```text
用户文本 Query + Scene / Tags Filter
              |
         Search API
              |
      Query / Filter Planner
          /         \
         /           \
 Vector Recall     BM25 FTS Recall
 semantic table    image asset table
         \           /
          \         /
        Reciprocal Rank Fusion
                 |
       去重、排序、分页、解释
                 |
          TopK Search Results
```

- Vector Recall：复用当前 Dataset 的语义索引和 Embedding Provider。
- BM25 Recall：直接在图片主表的 `filename`、`scene`、`caption` 字段上建立 LanceDB FTS 索引。
- 中文分词：首版使用 2～3 字符 n-gram，避免依赖额外词典下载；英文、数字和文件名也可参与全文检索。
- Metadata Filter：Scene 与 Tags 在各召回通道内分别过滤，避免融合后过滤导致 TopK 不足。
- RRF：默认 `k=60`，各通道按排名贡献 `1/(k+rank)`；不直接比较 BM25 原始分与向量距离，避免不同分数空间混用。
- 候选集：每个通道默认召回 `max(limit*5, 50)`，最多 500 条，再融合、去重和分页。

### 全文索引 Catalog

SQLite 新增 `fts_indexes`，保存 Dataset、LanceDB Table、索引字段、记录数、构建时 Table Version、stale 状态和更新时间。

样本新增、修改、删除时，语义索引和全文索引同时标记 stale。只有索引覆盖当前 Dataset 版本时才允许 keyword/hybrid 查询，防止静默漏召回。

### API

| Method | Endpoint | 用途 |
|---|---|---|
| GET | `/api/v1/datasets/{id}/fts-index` | 查看全文索引状态 |
| POST | `/api/v1/datasets/{id}/fts-index/rebuild` | 构建/重建 filename、scene、caption FTS |
| POST | `/api/v1/datasets/{id}/search` | 支持 legacy / semantic / keyword / hybrid |

Search 请求仍使用 multipart/form-data：
- `mode=keyword`：仅 BM25 全文召回，不需要 Embedding Provider。
- `mode=hybrid`：文本向量召回 + BM25 全文召回 + RRF。
- `mode=semantic`：保留原语义检索。
- `mode=legacy`：保留传统特征检索和原有过滤行为。
- `scene`、`tags`：结构化过滤条件。

混合结果包含 `fusion_score`、`retrieval_sources`、`source_ranks`，可解释每张图片来自哪些召回通道及其通道内排名。RRF 分数是融合排序值，不是概率。

### 评测指标

新增离线评测函数，支持：
- Recall@K：相关样本召回覆盖率。
- MRR：首个相关结果的倒数排名。
- nDCG@K：支持分级相关性标注的排序质量。
- Macro Average 与 Query 级明细。

后续应维护人工标注的 Query / Relevant Asset 集合，分别对比 BM25、Vector、Hybrid 的指标，不能仅凭 UI 观感调参。

提供命令行评测脚本 `scripts/evaluate_retrieval.py`。准备 JSONL 标注文件，每行包含 query_id、query 和 relevance（资产 ID 到相关性等级的映射，或相关资产 ID 列表）：

```json
{"query_id":"q1","query":"夜间道路上的行人","relevance":{"<asset-id-1>":2,"<asset-id-2>":1}}
{"query_id":"q2","query":"红色挖掘机","relevance":["<asset-id-3>"]}
```

运行方式：

```bash
python scripts/evaluate_retrieval.py \
  --base-url http://127.0.0.1:8000 \
  --dataset-id <DATASET_ID> \
  --judgments ./retrieval-judgments.jsonl \
  --modes keyword,semantic,hybrid \
  --k 10 \
  --output ./retrieval-report.json
```

语义和混合模式要求 Embedding Provider 已配置且语义索引就绪；关键词和混合模式要求全文索引就绪。各模式使用同一份 Query / qrels，便于横向比较。


### 当前限制与下一步

- 当前 FTS 索引构建为同步操作，适合小规模数据集验证；大规模数据集需改为持久化异步索引任务。
- 首版仅支持文本 Query 的 keyword/hybrid，不支持图片 Query 与关键词混合。
- RRF 为固定参数基线，尚未实现可配置通道权重、Reranker 和查询意图路由。
- FTS 当前覆盖文件名、场景和描述，不包含独立 Tag 全文索引；Tags 作为精确过滤条件。
- 当前评测只提供指标计算函数，尚未提供完整标注工作台和在线评测任务。

## 12. Reranker 精排（P1.2.4）

### 目标与边界

Reranker 位于召回之后，对有限候选集做 Query-Document 联合相关性判断；它不替代向量召回、BM25 或 RRF，也不对整个 Dataset 做全量扫描。

Qwen3-VL-Reranker 采用 cross-encoder 思路，输入 Query 与 Document 的多模态内容，输出相关性分数。图片候选同时提供样本缩略图和文本元数据（文件名、场景、标签、Caption），文本 Query 或图片 Query 均可参与语义模式精排。该模型系列提供 2B / 8B 规格；首版默认配置 2B，具体部署规格应根据 GPU 显存、吞吐和延迟压测决定。官方模型介绍：[Qwen3-VL-Embedding / Reranker](https://qwen.ai/blog?id=qwen3-vl-embedding)。

### 检索链路

```text
Query
  |
  +--> Vector Recall --------+
  |                          |
  +--> BM25 Recall ----------+--> RRF Fusion (hybrid)
                             |
                       Top Candidates
                             |
                    Reranker Provider SPI
                             |
                   Qwen3-VL-Reranker
                             |
                   Rerank Score / Rank
                             |
                       Final TopK
```

- `semantic + rerank`：向量召回 → Reranker 精排。
- `keyword + rerank`：BM25 召回 → Reranker 精排。
- `hybrid + rerank`：向量 + BM25 → RRF → Reranker 精排。
- `legacy` 传统颜色/空间特征检索不接入 Reranker。
- 当前仅对候选集前 N 条执行精排，默认最多 50 条，可配置 1–100；超出精排上限的候选保留原召回顺序并排在精排候选之后。
- Reranker 分数是模型原始相关性分，不是概率，不与 BM25、向量距离或 RRF 分数直接比较。

### Provider SPI 与服务契约

后端新增 `RerankerProvider` SPI 和 `HttpJsonRerankerProvider`。模型推理部署与 FastAPI 检索服务解耦；HTTP Adapter 面向公司模型网关/推理服务定义统一 JSON 契约，不宣称直接兼容 DashScope 或 vLLM 的原生接口。网关负责将契约转换为 Qwen3-VL-Reranker 的实际推理输入。

请求示例：

```json
{
  "model": "Qwen/Qwen3-VL-Reranker-2B",
  "instruction": "Retrieve images relevant to the user's query.",
  "query": {"text": "夜间道路上的行人"},
  "documents": [
    {
      "text": "Filename: frame-001.jpg\\nScene: pedestrian\\nTags: person\\nCaption: 行人在夜间道路上行走",
      "image": "data:image/jpeg;base64,..."
    }
  ]
}
```

响应示例：

```json
{"scores": [0.8731]}
```

约束：
- `scores` 数量必须与 `documents` 一致，按输入顺序一一对应。
- 分数必须为有限数值；服务端负责校验、稳定排序和回填原始候选信息。
- 可选 Bearer Token 通过服务端环境变量配置，不下发浏览器。
- 图片采用数据集内存储的 480px JPEG 缩略图，控制请求体大小；原图不随候选批量发送。
- Query 图片经现有图片规范化流程转换为 JPEG Data URI。
- 单次请求最多发送配置上限条候选，避免无界请求体与推理耗时。

### API

| Method | Endpoint | 用途 |
|---|---|---|
| GET | `/api/v1/datasets/{id}/reranker` | 查看是否启用、模型和候选上限，不返回密钥 |
| POST | `/api/v1/datasets/{id}/search` | 增加 `rerank=true/false` 参数 |

精排结果新增：
- `rerank_score`：模型相关性分。
- `rerank_rank`：精排后的名次。
- `rerank_model`：实际模型标识。
- `rerank_applied`：该候选是否实际经过精排。

精排显式开启，默认关闭，避免未配置模型时影响既有检索时延和行为。用户显式请求但服务未配置时返回 503；推理调用失败返回 502，不静默伪造精排结果。

### 配置

`.env`：

```bash
RERANKER_ENABLED=false
RERANKER_PROVIDER=http_json
RERANKER_ENDPOINT=
RERANKER_API_KEY=
RERANKER_MODEL=Qwen/Qwen3-VL-Reranker-2B
RERANKER_TIMEOUT=60
RERANKER_MAX_CANDIDATES=50
RERANKER_INSTRUCTION=Retrieve images relevant to the user's query.
```

`RERANKER_ENDPOINT` 指向符合上述 JSON 契约的模型网关适配服务。若部署原生 Qwen3-VL-Reranker，需要由推理服务实现该适配契约；当前仓库不在 FastAPI 进程内加载 2B/8B 模型，也不安装 GPU / PyTorch 依赖。

### 评测

复用 `scripts/evaluate_retrieval.py` 的 Query / qrels 数据集，对比：
- Vector / BM25 / Hybrid；
- Vector + Reranker；
- BM25 + Reranker；
- Hybrid + Reranker。

关注 Recall@K、MRR、nDCG@K，同时记录 P50/P95 检索延迟、候选数量、Reranker 批量耗时和模型吞吐。只有质量提升足以覆盖精排时延和推理成本时，才建议默认启用。

### 当前限制

- 当前接入的是通用 HTTP JSON Gateway Contract，不是 Qwen 官方推理服务的原生协议适配。
- 首版图片候选以缩略图 + 元数据送入模型；视频、音频、文档页尚未接入。
- 当前为同步精排请求，没有异步任务、批量请求队列、缓存、并发限流和熔断。
- 失败显式返回错误；尚未提供可配置 fail-open 策略。
- 需要在真实模型服务上验证模型输入协议、图片大小限制、批处理吞吐和实际检索指标。

## 13. 当前边界与下一步

当前已实现的首个垂直切片：
- Provider SPI 与 DashScope REST 适配。
- 图片语义索引重建。
- 文本/图片跨模态语义召回。
- Scene / Tags 过滤。
- stale 检测和 UI 模式切换。

后续切片：
1. 向量索引创建策略、召回性能和规模测试。
2. BM25 / FTS + 向量召回 + RRF 混合排序。
3. Qwen3-VL-Reranker 精排与检索解释。
4. 视频帧、音频片段和文档图像接入。
5. 自建 GPU 推理 Provider、限流、缓存和模型健康检查。


生产化前必须补充：身份鉴权、API Key 管理、配额、并发写入策略、多实例共享任务队列与租约、指标/日志/追踪和压测。
