# 图片工作台与数据集生命周期设计

## 1. 产品职责

- 数据集管理：管理 Dataset 的名称、描述、负责人、归档和删除。
- 图片工作台：浏览和操作 Dataset 中的图片样本。
- Dataset 是逻辑资产；LanceDB Table 是当前图片样本的物理承载，不在前端暴露为资产本身。

## 2. 图片元数据语义

| 字段 | 语义 | 当前实现 |
|---|---|---|
| scene | 单值业务场景分类 | 字符串 |
| tags | 可多选的图片属性标签 | Arrow List<String> |
| caption | 图片自然语言描述 | 字符串 |
| filename / width / height | 文件与媒体基础属性 | 系统字段 |
| vector | 当前颜色直方图与空间分布特征 | 192 维向量 |

Scene、Tags、Caption 不互相替代。业务字段（如 region、season、weather）未来应进入 Schema；标签用于轻量、多值、可筛选属性。

## 3. 标签范围

当前 Tags 是 Dataset 范围内的扁平标签：
- 用户导入或编辑图片时可以输入新标签。
- 标签写入图片记录，并登记在 dataset_tags 目录。
- 检索可按一个或多个标签执行 AND 过滤。
- 当前不包含平台级标签本体、层级标签、标签权限和 AI 自动打标。

## 4. 工作台交互

三栏布局：
1. 左栏：项目/数据集导航、Scene 筛选、Tags 筛选。
2. 中栏：样本网格、关键词搜索、以图搜图、批量选择和批量编辑。
3. 右栏：当前样本预览、Scene / Tags / Caption 编辑、单样本删除。

批量导入支持统一设置默认 Scene、Tags、Caption；导入后可以逐张修订。

## 5. 数据集生命周期

- active：正常读写。
- archived：只读，可浏览与检索；可恢复。
- deleting：删除过程中的保护状态。
- deleted：删除后不再出现在列表中。

删除 Dataset 时同步清理当前 v3 LanceDB Table、兼容的 v2 / legacy Table，以及 SQLite 标签和统计元数据。生产部署前必须配置备份与恢复策略。

## 6. 存储兼容

图片表版本升级为 images_v3。首次访问旧 images_v2 表时迁移数据并新增空 Tags；更早的 legacy images_ 表仍通过原有迁移逻辑转换。迁移保留原图、缩略图、原有字段和已有向量。

## 7. API

- PATCH /api/v1/datasets/{dataset_id}
- DELETE /api/v1/datasets/{dataset_id}
- POST /api/v1/datasets/{dataset_id}/archive
- POST /api/v1/datasets/{dataset_id}/restore
- GET /api/v1/datasets/{dataset_id}/tags
- POST /api/v1/datasets/{dataset_id}/tags
- PATCH /api/v1/datasets/{dataset_id}/images/{image_id}
- POST /api/v1/datasets/{dataset_id}/images/batch-update
- POST /api/v1/datasets/{dataset_id}/images/batch-delete
- DELETE /api/v1/datasets/{dataset_id}/images/{image_id}

## 8. 当前边界与后续演进

本轮仅覆盖图片模态和 Dataset 级标签。后续应建设通用 DatasetTable / Schema、结构化业务字段、标签本体、权限、导入模板、异步 ImportJob、多模态媒体详情与 Embedding Provider。
