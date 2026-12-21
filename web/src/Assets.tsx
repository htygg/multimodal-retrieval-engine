import { useEffect, useMemo, useState } from "react";
import {
  Alert, Button, Card, Checkbox, Empty, Form, Image, Input, Modal, Popconfirm, Popover,
  Progress, Select, Space, Spin, Tag, Typography, Upload, message,
} from "antd";
import {
  DeleteOutlined, EditOutlined, FilterOutlined,
  PlusOutlined, SearchOutlined, TagsOutlined, UploadOutlined,
} from "@ant-design/icons";
import type { UploadFile, UploadProps } from "antd";
import DatasetDetailDrawer from "./DatasetDetailDrawer";

type Dataset = { id: string; project: string; name: string; description: string; owner?: string; count?: number; status?: string };
type Info = { scenes: Record<string, number>; count: number; partition_count: number; version: number; table: string; feature_version: string; fields: Record<string, string> };
type TagDef = { name: string; category: string; color: string; source: string };
type SemanticJob = { id: string; status: string; total_count: number; processed_count: number; failed_count: number; retry_count: number; last_error?: string };
type SemanticStatus = { enabled: boolean; configured: boolean; model?: string; dimension?: number; indexed_count: number; total_count: number; updated_at?: string; ready: boolean; needs_rebuild: boolean };
type FtsStatus = { ready: boolean; configured: boolean; fields: string[]; indexed_count: number; total_count: number; needs_rebuild: boolean; updated_at?: string };
type RerankerStatus = { enabled: boolean; configured: boolean; model?: string; max_candidates: number; error?: string };
type Hit = {
  id: string; filename: string; scene: string; tags: string[]; caption: string;
  width: number; height: number; similarity?: number; color_similarity?: number; spatial_similarity?: number;
  semantic_score?: number; semantic_distance?: number; retrieval_mode?: string;
  fusion_score?: number; full_text_score?: number; retrieval_sources?: string[]; source_ranks?: Record<string, number>;
  rerank_score?: number; rerank_rank?: number; rerank_model?: string; rerank_applied?: boolean;
};
const root = "/api/v1/datasets";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : "请求失败（" + response.status + "）");
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

export default function Assets() {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetId, setDatasetId] = useState("");
  const [info, setInfo] = useState<Info>();
  const [images, setImages] = useState<Hit[]>([]);
  const [tagDefs, setTagDefs] = useState<TagDef[]>([]);
  const [scene, setScene] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [keyword, setKeyword] = useState("");
  const [searchMode, setSearchMode] = useState<"legacy" | "semantic" | "keyword" | "hybrid">("legacy");
  const [semanticStatus, setSemanticStatus] = useState<SemanticStatus>();
  const [ftsStatus, setFtsStatus] = useState<FtsStatus>();
  const [rerankerStatus, setRerankerStatus] = useState<RerankerStatus>();
  const [rerankEnabled, setRerankEnabled] = useState(false);
  const [semanticJob, setSemanticJob] = useState<SemanticJob>();
  const [reference, setReference] = useState<File>();
  const [referenceUrl, setReferenceUrl] = useState("");
  const [selected, setSelected] = useState<Hit>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [datasetDetailOpen, setDatasetDetailOpen] = useState(false);
  const [datasetKeyword, setDatasetKeyword] = useState("");
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [uploadScene, setUploadScene] = useState("");
  const [uploadTags, setUploadTags] = useState<string[]>([]);
  const [uploadCaption, setUploadCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [editScene, setEditScene] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editCaption, setEditCaption] = useState("");
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchScene, setBatchScene] = useState("");
  const [batchTags, setBatchTags] = useState<string[]>([]);
  const current = datasets.find((item) => item.id === datasetId);
  const visibleDatasets = datasets.filter((item) => [item.name, item.project].some((value) => value.toLowerCase().includes(datasetKeyword.toLowerCase())));

  async function loadDatasets() {
    const rows = await request<Dataset[]>(root);
    setDatasets(rows);
    if (!datasetId && rows.length) setDatasetId(rows[0].id);
    else if (datasetId && !rows.some((row) => row.id === datasetId)) setDatasetId(rows[0]?.id || "");
  }

  async function loadWorkspace() {
    if (!datasetId) { setImages([]); setInfo(undefined); return; }
    setLoading(true); setError("");
    const body = new FormData();
    body.set("scene", scene);
    body.set("q", keyword);
    body.set("tags", tags.join(","));
    body.set("mode", searchMode);
    body.set("rerank", String(rerankEnabled));
    if (reference) body.set("file", reference);
    request<FtsStatus>(root + "/" + datasetId + "/fts-index")
      .then(setFtsStatus)
      .catch(() => setFtsStatus(undefined));
    request<RerankerStatus>(root + "/" + datasetId + "/reranker")
      .then(setRerankerStatus)
      .catch(() => setRerankerStatus(undefined));
    try {
      const [meta, rows, definitions] = await Promise.all([
        request<Info>(root + "/" + datasetId),
        request<Hit[]>(root + "/" + datasetId + "/search?limit=100", { method: "POST", body }),
        request<TagDef[]>(root + "/" + datasetId + "/tags"),
      ]);
      setInfo(meta); setImages(rows); setTagDefs(definitions);
      request<SemanticStatus>(root + "/" + datasetId + "/semantic-index")
        .then(setSemanticStatus)
        .catch(() => setSemanticStatus(undefined));
      if (selected && !rows.some((row) => row.id === selected.id)) setSelected(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }

  useEffect(() => { void loadDatasets().catch((e) => setError(String(e))); }, []);
  useEffect(() => {
    if (!datasetId) return;
    void loadWorkspace();
  }, [datasetId, scene, tags.join("|"), keyword, reference, searchMode, rerankEnabled]);

  useEffect(() => {
    if (!datasetId) { setSemanticStatus(undefined); return; }
    request<SemanticStatus>(root + "/" + datasetId + "/semantic-index")
      .then(setSemanticStatus)
      .catch(() => setSemanticStatus(undefined));
  }, [datasetId, info?.count]);

  useEffect(() => {
    if (!datasetId) { setFtsStatus(undefined); return; }
    request<FtsStatus>(root + "/" + datasetId + "/fts-index")
      .then(setFtsStatus)
      .catch(() => setFtsStatus(undefined));
  }, [datasetId, info?.count]);

  useEffect(() => {
    if (!datasetId) { setSemanticJob(undefined); return; }
    let active = true;
    let timer: number | undefined;
    const refreshJob = async () => {
      try {
        const jobs = await request<SemanticJob[]>(
          root + "/" + datasetId + "/semantic-index/jobs?limit=1",
        );
        const latest = jobs[0];
        if (active && latest) setSemanticJob(latest);
        if (active && latest && ["queued", "running", "retrying"].includes(latest.status)) {
          timer = window.setTimeout(() => void refreshJob(), 1000);
        }
      } catch {
        if (active) setSemanticJob(undefined);
      }
    };
    void refreshJob();
    return () => { active = false; if (timer !== undefined) window.clearTimeout(timer); };
  }, [datasetId]);

  useEffect(() => {
    if (!reference) { setReferenceUrl(""); return; }
    const url = URL.createObjectURL(reference);
    setReferenceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [reference]);

  useEffect(() => {
    if (!selected) return;
    setEditScene(selected.scene);
    setEditTags(selected.tags || []);
    setEditCaption(selected.caption || "");
  }, [selected]);

  const sceneOptions = useMemo(() => Object.keys(info?.scenes || {}).map((value) => ({ value, label: value + " (" + info!.scenes[value] + ")" })), [info]);
  const tagOptions = tagDefs.map((item) => ({ value: item.name, label: item.name }));

  async function buildFtsIndex() {
    if (!datasetId) return;
    setBusy(true);
    try {
      const result = await request<{ indexed_count: number; fields: string[] }>(
        root + "/" + datasetId + "/fts-index/rebuild", { method: "POST" },
      );
      setFtsStatus(await request<FtsStatus>(root + "/" + datasetId + "/fts-index"));
      message.success("全文索引构建完成：" + result.indexed_count + " 条记录");
      await loadWorkspace();
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  async function buildSemanticIndex() {
    if (!datasetId) return;
    setBusy(true);
    try {
      const submitted = await request<{ job_id: string; status: string; total_count: number }>(
        root + "/" + datasetId + "/semantic-index/rebuild", { method: "POST" },
      );
      let current: SemanticJob = {
        id: submitted.job_id, status: submitted.status, total_count: submitted.total_count,
        processed_count: 0, failed_count: 0, retry_count: 0,
      };
      setSemanticJob(current);
      while (["queued", "running", "retrying"].includes(current.status)) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        current = await request<SemanticJob>(
          root + "/" + datasetId + "/semantic-index/jobs/" + submitted.job_id,
        );
        setSemanticJob(current);
      }
      if (current.status === "completed") message.success("语义索引构建完成：" + current.processed_count + " 张图片");
      else if (current.status === "cancelled") message.info("语义索引任务已取消");
      else message.error("语义索引构建失败：" + (current.last_error || "未知错误"));
      const status = await request<SemanticStatus>(root + "/" + datasetId + "/semantic-index");
      setSemanticStatus(status);
      await loadWorkspace();
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  async function cancelSemanticIndex() {
    if (!datasetId || !semanticJob) return;
    try {
      await request(root + "/" + datasetId + "/semantic-index/jobs/" + semanticJob.id + "/cancel", { method: "POST" });
      message.info("已提交取消请求");
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
  }

  async function retrySemanticIndex() {
    if (!datasetId || !semanticJob) return;
    setBusy(true);
    try {
      await request(root + "/" + datasetId + "/semantic-index/jobs/" + semanticJob.id + "/retry", { method: "POST" });
      let current = { ...semanticJob, status: "queued" };
      setSemanticJob(current);
      while (["queued", "running", "retrying"].includes(current.status)) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        current = await request<SemanticJob>(
          root + "/" + datasetId + "/semantic-index/jobs/" + semanticJob.id,
        );
        setSemanticJob(current);
      }
      if (current.status === "completed") message.success("语义索引重试完成");
      else message.error("语义索引重试失败：" + (current.last_error || "未知错误"));
      setSemanticStatus(await request<SemanticStatus>(root + "/" + datasetId + "/semantic-index"));
      await loadWorkspace();
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  async function createDataset(values: { project: string; name: string; description?: string }) {
    setBusy(true);
    try {
      const created = await request<Dataset>(root, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
      });
      message.success("数据集创建成功");
      setCreateOpen(false);
      await loadDatasets();
      setDatasetId(created.id);
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  async function uploadImages() {
    if (!datasetId || !files.length || !uploadScene.trim()) return;
    setBusy(true);
    let added = 0, duplicates = 0;
    const errors: string[] = [];
    for (const item of files) {
      if (!item.originFileObj) continue;
      const body = new FormData();
      body.set("file", item.originFileObj);
      body.set("scene", uploadScene.trim());
      body.set("tags", JSON.stringify(uploadTags));
      body.set("caption", uploadCaption);
      try {
        const result = await request<{ duplicate: boolean }>(root + "/" + datasetId + "/images", { method: "POST", body });
        if (result.duplicate) duplicates++; else added++;
      } catch (e) { errors.push(item.name + ": " + (e instanceof Error ? e.message : String(e))); }
    }
    setBusy(false); setUploadOpen(false); setFiles([]);
    setUploadScene(""); setUploadTags([]); setUploadCaption("");
    message.info("新增 " + added + " 张，重复 " + duplicates + " 张，失败 " + errors.length + " 张");
    if (errors.length) message.error(errors.slice(0, 3).join("；"));
    await loadWorkspace();
    await loadDatasets();
  }

  async function saveImage() {
    if (!selected || !datasetId) return;
    setBusy(true);
    try {
      await request(root + "/" + datasetId + "/images/" + selected.id, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scene: editScene, tags: editTags, caption: editCaption }),
      });
      message.success("图片信息已更新");
      await loadWorkspace();
      setSelected((old) => old ? { ...old, scene: editScene, tags: editTags, caption: editCaption } : old);
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  async function deleteImage(item: Hit) {
    try {
      await request(root + "/" + datasetId + "/images/" + item.id, { method: "DELETE" });
      message.success("图片已删除");
      setSelected(undefined);
      setSelectedIds((old) => old.filter((id) => id !== item.id));
      await loadWorkspace(); await loadDatasets();
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
  }

  async function batchUpdate() {
    if (!selectedIds.length) return;
    const payload: Record<string, unknown> = { image_ids: selectedIds };
    if (batchScene.trim()) payload.scene = batchScene.trim();
    if (batchTags.length) payload.tags = batchTags;
    if (Object.keys(payload).length === 1) { message.warning("请至少设置场景或标签"); return; }
    setBusy(true);
    try {
      const result = await request<{ updated: number }>(root + "/" + datasetId + "/images/batch-update", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      message.success("已更新 " + result.updated + " 张图片");
      setBatchOpen(false); setSelectedIds([]); setBatchScene(""); setBatchTags([]);
      await loadWorkspace();
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  async function batchDelete() {
    if (!selectedIds.length) return;
    setBusy(true);
    try {
      const result = await request<{ deleted: number }>(root + "/" + datasetId + "/images/batch-delete", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_ids: selectedIds }),
      });
      message.success("已删除 " + result.deleted + " 张图片");
      setSelectedIds([]);
      setSelected(undefined);
      await loadWorkspace();
      await loadDatasets();
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const uploadProps: UploadProps = {
    multiple: true, accept: "image/jpeg,image/png,image/webp", fileList: files,
    beforeUpload: (file) => { setFiles((old) => [...old, { uid: file.uid, name: file.name, status: "done", originFileObj: file }]); return false; },
    onRemove: (file) => { setFiles((old) => old.filter((item) => item.uid !== file.uid)); return true; },
  };

  return (
    <div className={`image-workbench-grid ${selected ? "has-selection" : ""}`}>
      <Card size="small" className="workbench-panel dataset-nav-panel" styles={{ body: { padding: 14 } }}>
        <Space direction="vertical" style={{ width: "100%" }} size="middle">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <Typography.Text strong>数据资产</Typography.Text>
            <Button size="small" type="text" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)} />
          </div>
          <Input placeholder="搜索数据集" prefix={<SearchOutlined />} value={datasetKeyword} onChange={(event) => setDatasetKeyword(event.target.value)} />
          <div style={{ color: "#8c8c8c", fontSize: 12 }}>项目</div>
          {[...new Set(visibleDatasets.map((item) => item.project))].map((project) => (
            <div key={project}>
              <Typography.Text strong style={{ fontSize: 13 }}>{project}</Typography.Text>
              <div style={{ marginTop: 6, display: "grid", gap: 5 }}>
                {visibleDatasets.filter((item) => item.project === project).map((item) => (
                  <button key={item.id} onClick={() => { setDatasetId(item.id); setSelected(undefined); setSelectedIds([]); }}
                    style={{ border: datasetId === item.id ? "1px solid #91caff" : "1px solid transparent", background: datasetId === item.id ? "#e6f4ff" : "transparent", borderRadius: 7, padding: "9px 10px", textAlign: "left", cursor: "pointer" }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "#262626" }}>{item.name}</div>
                    <div style={{ fontSize: 11, color: "#8c8c8c", marginTop: 3 }}>{item.count ?? 0} 个样本 · {item.status || "可用"}</div>
                  </button>
                ))}
              </div>
            </div>
          ))}
          <Button block icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>新建数据集</Button>

        </Space>
      </Card>

      <Card size="small" className="workbench-panel image-results-panel" styles={{ body: { padding: 18 } }}>
        <Space direction="vertical" style={{ width: "100%" }} size="middle">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div>
              <Typography.Title level={4} style={{ margin: 0 }}>{current?.name || "图片工作台"}</Typography.Title>
              <Typography.Text type="secondary">{current?.description || "浏览、筛选、管理多模态图片样本"}</Typography.Text>
            </div>
            <Space wrap>
              <Button onClick={() => setDatasetDetailOpen(true)} disabled={!current}>数据集详情 / 表结构</Button>
              <Button icon={<UploadOutlined />} type="primary" onClick={() => setUploadOpen(true)} disabled={!current || current.status === "已归档"}>导入图片</Button>
              <Button icon={<TagsOutlined />} disabled={!selectedIds.length} onClick={() => setBatchOpen(true)}>批量编辑 ({selectedIds.length})</Button>
              <Popconfirm title="批量删除选中图片？" description={"将删除 " + selectedIds.length + " 张图片，且无法撤销。"} okText="确认删除" okButtonProps={{ danger: true }} onConfirm={() => void batchDelete()}>
                <Button danger icon={<DeleteOutlined />} disabled={!selectedIds.length}>批量删除</Button>
              </Popconfirm>
            </Space>
          </div>
          {info && (
            <div style={{ display: "flex", gap: 22, flexWrap: "wrap", background: "#fafafa", borderRadius: 8, padding: 12 }}>
              <span><Typography.Text type="secondary">样本 </Typography.Text><Typography.Text strong>{info.count}</Typography.Text></span>
              <span><Typography.Text type="secondary">场景 </Typography.Text><Typography.Text strong>{info.partition_count}</Typography.Text></span>
              <span><Typography.Text type="secondary">Lance 版本 </Typography.Text><Typography.Text strong>{info.version}</Typography.Text></span>
              <span><Typography.Text type="secondary">数据表 </Typography.Text><Typography.Text code>{info.table}</Typography.Text></span>
            </div>
          )}
          <div className="image-query-toolbar">
            <Select
              value={searchMode}
              onChange={(value: "legacy" | "semantic" | "keyword" | "hybrid") => { setSearchMode(value); if (value === "keyword" || value === "hybrid") setReference(undefined); if (value === "legacy") setRerankEnabled(false); }}
              style={{ width: 142 }}
              options={[
                { value: "legacy", label: "传统特征检索" },
                { value: "semantic", label: "语义检索" },
                { value: "keyword", label: "全文关键词" },
                { value: "hybrid", label: "混合检索" },
              ]}
            />
            <Input.Search allowClear placeholder={searchMode === "semantic" ? "描述你要查找的图片，例如：夜间道路上的挖掘机" : searchMode === "hybrid" ? "混合检索：同时匹配语义与关键词" : "搜索文件名、场景或描述"} value={keyword} onChange={(event) => setKeyword(event.target.value)} />
            {(searchMode === "semantic" || searchMode === "keyword" || searchMode === "hybrid") && (
              <Checkbox
                checked={rerankEnabled}
                disabled={!rerankerStatus?.configured}
                onChange={(event) => setRerankEnabled(event.target.checked)}
              >
                Reranker 精排
              </Checkbox>
            )}
            <Button icon={<SearchOutlined />} disabled={searchMode === "keyword" || searchMode === "hybrid"} onClick={() => document.getElementById("image-reference")?.click()}>以图搜图</Button>
            {searchMode === "semantic" && semanticStatus?.configured && (
              <Button loading={busy} onClick={() => void buildSemanticIndex()} disabled={!info?.count}>
                {semanticStatus.indexed_count > 0 ? "重建语义索引" : "构建语义索引"}
              </Button>
            )}
            {(searchMode === "keyword" || searchMode === "hybrid") && (
              <Button loading={busy} onClick={() => void buildFtsIndex()} disabled={!info?.count}>
                {ftsStatus?.configured ? "重建全文索引" : "构建全文索引"}
              </Button>
            )}
            <input id="image-reference" type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => setReference(event.target.files?.[0])} />
            <Popover
              trigger="click"
              placement="bottomRight"
              overlayStyle={{ width: 340, maxWidth: "calc(100vw - 32px)" }}
              content={<div style={{ width: "100%" }}>
                <Typography.Text strong>筛选图片</Typography.Text>
                <Form layout="vertical" size="small" style={{ marginTop: 12 }}>
                  <Form.Item label="业务场景">
                    <Select allowClear showSearch optionFilterProp="label" value={scene || undefined} onChange={(value) => setScene(value || "")} placeholder="全部场景" options={sceneOptions} />
                  </Form.Item>
                  <Form.Item label="标签">
                    <Select mode="multiple" allowClear showSearch optionFilterProp="label" value={tags} onChange={setTags} placeholder="全部标签" options={tagOptions} />
                  </Form.Item>
                  <Button block onClick={() => { setScene(""); setTags([]); }}>清除筛选条件</Button>
                </Form>
              </div>}
            >
              <Button type={scene || tags.length ? "primary" : "default"} icon={<FilterOutlined />}>
                筛选{scene || tags.length ? `（${(scene ? 1 : 0) + tags.length}）` : ""}
              </Button>
            </Popover>
            <Button onClick={() => setSelectedIds(selectedIds.length === images.length ? [] : images.map((item) => item.id))}>
              {selectedIds.length === images.length && images.length ? "取消全选" : "全选当前结果"}
            </Button>
            {reference && <Button onClick={() => setReference(undefined)}>退出以图搜图</Button>}
          </div>
          {(scene || tags.length > 0) && <div className="active-filter-chips">
            <Typography.Text type="secondary">已筛选：</Typography.Text>
            {scene && <Tag closable onClose={() => setScene("")}>场景：{scene}</Tag>}
            {tags.map((tag) => <Tag key={tag} closable onClose={() => setTags((old) => old.filter((item) => item !== tag))}>标签：{tag}</Tag>)}
            <Button type="link" size="small" onClick={() => { setScene(""); setTags([]); }}>清空</Button>
          </div>}
          {searchMode === "semantic" && !semanticStatus?.configured && (
            <Alert type="warning" showIcon message="语义模型尚未配置" description="请在后端 .env 配置 Embedding Provider。传统特征检索仍可正常使用。" />
          )}
          {(searchMode === "semantic" || searchMode === "keyword" || searchMode === "hybrid")
            && !rerankerStatus?.configured && (
              <Alert
                type="info"
                showIcon
                message="Reranker 未配置"
                description={rerankerStatus?.error || "配置服务端 RERANKER_ENABLED、RERANKER_ENDPOINT 后，可启用候选结果精排。"}
              />
          )}
          {(searchMode === "keyword" || searchMode === "hybrid") && (
            <Alert
              type={ftsStatus?.ready ? "success" : "warning"}
              showIcon
              message={ftsStatus?.ready ? "全文索引已就绪" : "全文索引尚未构建或已过期"}
              description={ftsStatus?.ready
                ? "已索引 " + ftsStatus.indexed_count + "/" + ftsStatus.total_count + " 条 · 字段：" + ftsStatus.fields.join("、")
                : "请先构建全文索引；数据新增、修改或删除后需要重建。"}
            />
          )}
          {searchMode === "hybrid" && (!semanticStatus?.ready || semanticStatus.needs_rebuild) && (
            <Alert type="warning" showIcon message="语义索引未就绪" description="混合检索需要同时具备有效的全文索引和语义索引。" />
          )}
          {searchMode === "semantic" && semanticStatus?.configured && (
            <Alert type={semanticStatus.ready && !semanticStatus.needs_rebuild ? "success" : "info"} showIcon
              message={semanticStatus.ready && !semanticStatus.needs_rebuild ? "语义索引已就绪" : "需要构建语义索引"}
              description={semanticStatus.model + " · " + semanticStatus.dimension + " 维 · 已索引 " + semanticStatus.indexed_count + "/" + semanticStatus.total_count + " 张图片"} />
          )}
          {searchMode === "semantic" && semanticJob && ["queued", "running", "retrying"].includes(semanticJob.status) && (
            <Alert type="info" showIcon message={"语义索引任务：" + semanticJob.status}
              description={<div>
                <Progress percent={semanticJob.total_count ? Math.round(semanticJob.processed_count / semanticJob.total_count * 100) : 100}
                  status={semanticJob.status === "retrying" ? "exception" : "active"} />
                <Typography.Text type="secondary">
                  已处理 {semanticJob.processed_count}/{semanticJob.total_count} 张 · 重试 {semanticJob.retry_count} 次
                  {semanticJob.last_error ? " · " + semanticJob.last_error : ""}
                </Typography.Text>
                <div style={{ marginTop: 8 }}><Button size="small" danger onClick={() => void cancelSemanticIndex()}>取消任务</Button></div>
              </div>} />
          )}
          {searchMode === "semantic" && semanticJob && ["failed", "cancelled"].includes(semanticJob.status) && (
            <Alert type="error" showIcon message={"语义索引任务" + semanticJob.status}
              description={<div>
                <Typography.Text>{semanticJob.last_error || "任务已终止，可从已完成的批次继续重试。"}</Typography.Text>
                <div style={{ marginTop: 8 }}><Button size="small" onClick={() => void retrySemanticIndex()}>继续重试</Button></div>
              </div>} />
          )}
          {reference && referenceUrl && (
            <Alert type="info" showIcon message="以图搜图" description={<Space><Image src={referenceUrl} width={72} height={54} style={{ objectFit: "contain" }} /><span>{reference.name} · {searchMode === "semantic" ? "使用多模态 Embedding 进行语义相似检索。" : "当前使用颜色与空间分布特征排序，不代表语义相似度。"}</span></Space>} />
          )}
          {error && <Alert type="error" showIcon message={error} />}
          <Spin spinning={loading}>
            {!images.length && !loading ? <Empty description={searchMode === "semantic" && !keyword && !reference ? "输入自然语言描述或上传参考图片开始语义检索" : info?.count ? "没有符合条件的图片" : "当前数据集暂无图片，请先导入样本"} /> : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(165px,1fr))", gap: 12 }}>
                {images.map((item) => (
                  <div key={item.id} style={{ border: selected?.id === item.id ? "2px solid #1677ff" : "1px solid #f0f0f0", borderRadius: 9, overflow: "hidden", background: "#fff" }}>
                    <div style={{ position: "relative", background: "#f5f7fa", cursor: "pointer" }}>
                      <Image src={root + "/" + datasetId + "/images/" + item.id} alt={item.filename} width="100%" height={132} style={{ objectFit: "contain" }} preview />
                      <Checkbox checked={selectedIds.includes(item.id)} onChange={(event) => setSelectedIds((old) => event.target.checked ? [...old, item.id] : old.filter((id) => id !== item.id))}
                        style={{ position: "absolute", top: 8, left: 8, background: "#fff", padding: 3, borderRadius: 4 }} />
                    </div>
                    <div onClick={() => setSelected(item)} style={{ padding: 9, cursor: "pointer" }}>
                      <Typography.Text strong ellipsis style={{ display: "block", fontSize: 12 }} title={item.filename}>{item.filename}</Typography.Text>
                      <Tag color="blue" style={{ marginTop: 6 }}>{item.scene}</Tag>
                      <div style={{ minHeight: 23, marginTop: 3 }}>{(item.tags || []).slice(0, 3).map((tag) => <Tag key={tag}>{tag}</Tag>)}</div>
                      {item.retrieval_mode === "semantic" && item.semantic_score !== undefined && (
                        <Typography.Text type="secondary" style={{ fontSize: 11 }}>语义排序分 {item.semantic_score.toFixed(4)}</Typography.Text>
                      )}
                      {item.rerank_applied && item.rerank_score !== undefined && (
                        <div style={{ marginTop: 3 }}>
                          <Tag color="purple">精排 #{item.rerank_rank}</Tag>
                          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                            Reranker 分 {item.rerank_score.toFixed(5)}
                          </Typography.Text>
                        </div>
                      )}
                      {item.fusion_score !== undefined && (
                        <div style={{ marginTop: 3 }}>
                          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                            RRF 融合分 {item.fusion_score.toFixed(5)}
                          </Typography.Text>
                          {item.semantic_score !== undefined && (
                            <Typography.Text type="secondary" style={{ fontSize: 10 }}>
                              向量分 {item.semantic_score.toFixed(4)}
                            </Typography.Text>
                          )}
                          {item.full_text_score !== undefined && (
                            <Typography.Text type="secondary" style={{ fontSize: 10 }}>
                              BM25 分 {item.full_text_score.toFixed(4)}
                            </Typography.Text>
                          )}
                          <div>{(item.retrieval_sources || []).map((source) => (
                            <Tag key={source} color={source === "vector" ? "blue" : "green"}>
                              {source === "vector" ? "语义召回" : source === "full_text" ? "全文召回" : source}
                            </Tag>
                          ))}</div>
                        </div>
                      )}
                      {item.similarity !== undefined && <div style={{ display: "grid", gap: 2 }}>
                        <Typography.Text type="secondary" style={{ fontSize: 11 }}>综合 {item.similarity.toFixed(1)}%</Typography.Text>
                        <Typography.Text type="secondary" style={{ fontSize: 10 }}>颜色 {item.color_similarity?.toFixed(1) ?? "-"}% · 空间 {item.spatial_similarity?.toFixed(1) ?? "-"}%</Typography.Text>
                      </div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Spin>
        </Space>
      </Card>

      {selected && <Card size="small" className="workbench-panel sample-inspector-panel" styles={{ body: { padding: 14 } }}>
        <div className="sample-inspector-content">
        {selected && (
          <Space direction="vertical" style={{ width: "100%" }} size="middle">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Typography.Text strong>样本详情</Typography.Text>
              <Popconfirm title="确定删除这张图片？" description="删除后将从当前数据集中移除。" onConfirm={() => void deleteImage(selected)}>
                <Button danger type="text" size="small" icon={<DeleteOutlined />} />
              </Popconfirm>
            </div>
            <Image src={root + "/" + datasetId + "/images/" + selected.id + "?original=true"} width="100%" style={{ maxHeight: 220, objectFit: "contain", background: "#f5f7fa", borderRadius: 8 }} />
            <Typography.Text strong ellipsis title={selected.filename}>{selected.filename}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{selected.width} × {selected.height} · {selected.id.slice(0, 12)}</Typography.Text>
            <Form layout="vertical" size="small">
              <Form.Item label="场景">
                <Input value={editScene} onChange={(event) => setEditScene(event.target.value)} />
              </Form.Item>
              <Form.Item label="标签">
                <Select mode="tags" value={editTags} onChange={setEditTags} options={tagOptions} placeholder="选择或输入标签" />
              </Form.Item>
              <Form.Item label="内容描述">
                <Input.TextArea rows={4} value={editCaption} onChange={(event) => setEditCaption(event.target.value)} />
              </Form.Item>
              <Button type="primary" block loading={busy} onClick={() => void saveImage()} icon={<EditOutlined />}>保存图片信息</Button>
            </Form>
          </Space>
        )}
        </div>
      </Card>}

      <DatasetDetailDrawer dataset={current} open={datasetDetailOpen} onClose={() => setDatasetDetailOpen(false)} />

      <Modal title="新建数据集" open={createOpen} onCancel={() => setCreateOpen(false)} footer={null} destroyOnHidden>
        <Form layout="vertical" onFinish={createDataset}>
          <Form.Item name="project" label="项目名称" rules={[{ required: true, whitespace: true }]}><Input placeholder="例如 traffic-demo" /></Form.Item>
          <Form.Item name="name" label="数据集名称" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item>
          <Form.Item name="description" label="描述"><Input.TextArea /></Form.Item>
          <Button type="primary" htmlType="submit" loading={busy}>创建</Button>
        </Form>
      </Modal>

      <Modal title="批量编辑图片" open={batchOpen} onCancel={() => setBatchOpen(false)} onOk={() => void batchUpdate()} confirmLoading={busy}>
        <Typography.Paragraph type="secondary">对已选中的 {selectedIds.length} 张图片统一设置场景或标签。</Typography.Paragraph>
        <Form layout="vertical">
          <Form.Item label="统一场景"><Input value={batchScene} onChange={(event) => setBatchScene(event.target.value)} placeholder="留空表示不修改" /></Form.Item>
          <Form.Item label="统一标签"><Select mode="tags" value={batchTags} onChange={setBatchTags} options={tagOptions} placeholder="留空表示不修改" /></Form.Item>
        </Form>
      </Modal>

      <Modal title="批量导入图片" open={uploadOpen} onCancel={() => setUploadOpen(false)} onOk={() => void uploadImages()} confirmLoading={busy} okText="开始导入" width={620}>
        <Space direction="vertical" style={{ width: "100%" }} size="middle">
          <Upload.Dragger {...uploadProps} listType="picture" style={{ padding: 12 }}>
            <p className="ant-upload-drag-icon"><UploadOutlined /></p>
            <p className="ant-upload-text">点击或拖拽图片到此处</p>
            <p className="ant-upload-hint">支持 JPEG、PNG、WebP；可多选上传</p>
          </Upload.Dragger>
          <Form layout="vertical">
            <Form.Item label="默认场景" required><Input value={uploadScene} onChange={(event) => setUploadScene(event.target.value)} placeholder="例如 pedestrian / night_road" /></Form.Item>
            <Form.Item label="批量标签"><Select mode="tags" value={uploadTags} onChange={setUploadTags} options={tagOptions} placeholder="选择或输入多个标签" /></Form.Item>
            <Form.Item label="批量描述"><Input.TextArea rows={2} value={uploadCaption} onChange={(event) => setUploadCaption(event.target.value)} /></Form.Item>
          </Form>
          <Typography.Text type="secondary">当前批次共 {files.length} 张图片；导入后可在右侧详情中逐张调整。</Typography.Text>
        </Space>
      </Modal>
    </div>
  );
}
