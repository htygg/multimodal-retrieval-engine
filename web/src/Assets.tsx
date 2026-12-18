import { useEffect, useState } from "react";
import {
  Alert, Button, Card, Empty, Form, Image, Input, Modal, Progress, Select,
  Space, Spin, Tag, Typography, message,
} from "antd";
import { PlusOutlined, SearchOutlined, UploadOutlined } from "@ant-design/icons";

type Dataset = { id: string; project: string; name: string; description: string };
type Info = {
  scenes: Record<string, number>;
  count: number;
  partition_count: number;
  version: number;
  table: string;
  feature_version: string;
  fields: Record<string, string>;
};
type Hit = {
  id: string; filename: string; scene: string; caption: string;
  width: number; height: number;
  similarity?: number; color_similarity?: number; spatial_similarity?: number;
};
const root = "/api/v1/datasets";
const accept = "image/jpeg,image/png,image/webp";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : `请求失败（${res.status}）`);
  }
  return res.json();
}

export default function Assets() {
  const [list, setList] = useState<Dataset[]>([]);
  const [id, select] = useState("");
  const [error, fail] = useState("");
  const [open, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const current = list.find((d) => d.id === id);

  async function loadDatasets() {
    try {
      const rows = await request<Dataset[]>(root);
      setList(rows);
      if (!id && rows.length) select(rows[0].id);
      else if (id && !rows.some((row) => row.id === id)) select(rows[0]?.id || "");
      fail("");
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
  }
  useEffect(() => { void loadDatasets(); }, []);

  async function create(data: Omit<Dataset, "id">) {
    setBusy(true);
    try {
      const d = await request<Dataset>(root, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      setList((old) => [d, ...old]);
      select(d.id);
      show(false);
      fail("");
      message.success("数据集创建成功");
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Space direction="vertical" size="large" style={{ width: "100%" }}>
      <Space wrap>
        <Select
          style={{ width: 340 }}
          placeholder="选择项目和数据集"
          showSearch
          optionFilterProp="label"
          value={id || undefined}
          onChange={select}
          options={list.map((d) => ({ value: d.id, label: d.project + " / " + d.name }))}
        />
        <Button icon={<PlusOutlined />} onClick={() => show(true)}>新建数据集</Button>
        <Button onClick={() => void loadDatasets()}>刷新列表</Button>
      </Space>
      {error ? <Alert type="error" message={error} /> : current ? (
        <Gallery key={id} dataset={current} />
      ) : <Empty description="新建数据集后即可导入图片" />}
      <Modal open={open} title="新建图片数据集" onCancel={() => show(false)} footer={null} destroyOnHidden>
        <Form layout="vertical" onFinish={create}>
          <Form.Item name="project" label="项目名称" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={80} placeholder="例如 traffic-demo" />
          </Form.Item>
          <Form.Item name="name" label="数据集名称" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={100} placeholder="例如 traffic_images" />
          </Form.Item>
          <Form.Item name="description" label="描述"><Input.TextArea maxLength={500} /></Form.Item>
          <Button type="primary" htmlType="submit" loading={busy}>创建</Button>
        </Form>
      </Modal>
    </Space>
  );
}

function Similarity({ hit }: { hit: Hit }) {
  if (hit.similarity === undefined) return null;
  return (
    <div style={{ marginTop: 10 }}>
      <Space align="center" style={{ width: "100%", justifyContent: "space-between" }}>
        <Typography.Text strong>综合相似度</Typography.Text>
        <Typography.Text strong style={{ color: hit.similarity >= 75 ? "#159765" : undefined }}>
          {hit.similarity.toFixed(1)}%
        </Typography.Text>
      </Space>
      <Progress percent={hit.similarity} showInfo={false} size="small" />
      <Space wrap size={[12, 4]}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          颜色 {hit.color_similarity?.toFixed(1)}%
        </Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          空间分布 {hit.spatial_similarity?.toFixed(1)}%
        </Typography.Text>
      </Space>
    </div>
  );
}

function Gallery({ dataset }: { dataset: Dataset }) {
  const url = root + "/" + dataset.id;
  const [info, update] = useState<Info>();
  const [hits, setHits] = useState<Hit[]>([]);
  const [scene, setScene] = useState("");
  const [keyword, setKeyword] = useState("");
  const [submittedKeyword, setSubmittedKeyword] = useState("");
  const [reference, setReference] = useState<File>();
  const [referenceUrl, setReferenceUrl] = useState("");
  const [page, setPage] = useState(0);
  const [loading, load] = useState(true);
  const [error, fail] = useState("");
  const [revision, refresh] = useState(0);
  const [open, show] = useState(false);
  const [files, pick] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState("");

  useEffect(() => {
    if (!reference) { setReferenceUrl(""); return; }
    const objectUrl = URL.createObjectURL(reference);
    setReferenceUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [reference]);

  useEffect(() => {
    let active = true;
    load(true);
    fail("");
    const body = new FormData();
    body.set("scene", scene);
    body.set("q", submittedKeyword);
    if (reference) body.set("file", reference);
    Promise.all([
      request<Info>(url),
      request<Hit[]>(url + "/search?limit=25&offset=" + page * 24, { method: "POST", body }),
    ])
      .then(([meta, rows]) => {
        if (active) { update(meta); setHits(rows); }
      })
      .catch((e) => {
        if (active) { fail(e instanceof Error ? e.message : String(e)); setHits([]); }
      })
      .finally(() => { if (active) load(false); });
    return () => { active = false; };
  }, [url, scene, submittedKeyword, reference, page, revision]);

  async function upload(values: { scene: string; caption?: string }) {
    setBusy(true);
    let added = 0, duplicates = 0;
    const errors: string[] = [];
    for (const file of files) {
      const body = new FormData();
      body.set("file", file);
      body.set("scene", values.scene);
      body.set("caption", values.caption || "");
      try {
        const result = await request<{ duplicate: boolean }>(url + "/images", { method: "POST", body });
        if (result.duplicate) duplicates++; else added++;
      } catch (e) { errors.push(file.name + "：" + (e instanceof Error ? e.message : String(e))); }
    }
    setReport(`新增 ${added} 张，重复 ${duplicates} 张，失败 ${errors.length} 张。` + errors.join(" / "));
    setBusy(false);
    show(false);
    pick([]);
    refresh((n) => n + 1);
  }

  function clearReference() {
    setReference(undefined);
    setPage(0);
    const input = document.getElementById("reference-image") as HTMLInputElement | null;
    if (input) input.value = "";
  }

  return (
    <Card title={dataset.name} extra={
      <Button type="primary" icon={<UploadOutlined />} onClick={() => show(true)}>导入图片</Button>
    }>
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        {dataset.description && <Typography.Text type="secondary">{dataset.description}</Typography.Text>}
        {info && (
          <Card size="small" style={{ background: "#fafbfd" }}>
            <Space wrap size="large">
              <Typography.Text>样本总数：<Typography.Text strong>{info.count}</Typography.Text></Typography.Text>
              <Typography.Text>场景分区：<Typography.Text strong>{info.partition_count}</Typography.Text></Typography.Text>
              <Typography.Text>Lance 版本：<Typography.Text strong>{info.version}</Typography.Text></Typography.Text>
            </Space>
            <details style={{ marginTop: 8 }}>
              <summary style={{ cursor: "pointer" }}>查看表结构与检索特征</summary>
              <p>{info.table} · {info.feature_version}</p>
              {Object.entries(info.fields).map(([k, v]) => <Tag key={k}>{k} · {v}</Tag>)}
            </details>
          </Card>
        )}
        {report && <Alert message={report} closable onClose={() => setReport("")} />}
        <Space wrap>
          <Select
            style={{ width: 180 }} value={scene}
            onChange={(value) => { setScene(value); setPage(0); }}
            options={[{ value: "", label: "全部场景" }, ...Object.entries(info?.scenes || {}).map(([value, n]) => ({ value, label: value + " (" + n + ")" }))]}
          />
          <Input.Search
            style={{ width: 300 }} placeholder="文件名、场景或描述" allowClear
            value={keyword} onChange={(e) => setKeyword(e.target.value)}
            enterButton={<SearchOutlined />}
            onSearch={(value) => { setSubmittedKeyword(value); setPage(0); }}
          />
          <Button onClick={() => { setSubmittedKeyword(keyword); setPage(0); }}>搜索</Button>
          <label style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
            <Button onClick={() => document.getElementById("reference-image")?.click()}>
              <SearchOutlined /> 选择参考图片
            </Button>
            <input
              id="reference-image" type="file" accept={accept} hidden
              onChange={(e) => { setReference(e.target.files?.[0]); setPage(0); }}
            />
          </label>
        </Space>

        {reference && (
          <Card size="small" title="当前参考图片" extra={<Button size="small" onClick={clearReference}>清除参考图</Button>}>
            <Space align="start" wrap>
              {referenceUrl && <Image src={referenceUrl} width={180} height={130} style={{ objectFit: "contain", background: "#f3f5f8" }} />}
              <Space direction="vertical" size={4}>
                <Typography.Text strong>{reference.name}</Typography.Text>
                <Typography.Text type="secondary">{(reference.size / 1024).toFixed(1)} KB · {reference.type || "图片文件"}</Typography.Text>
                <Tag color="processing">正在按颜色与空间分布特征检索</Tag>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  综合评分 = 颜色特征与空间分布特征的加权距离换算值；不是语义相似度。
                </Typography.Text>
              </Space>
            </Space>
          </Card>
        )}
        {error && <Alert type="error" message={error} />}
        <Spin spinning={loading}>
          {!hits.length && !loading && !error && <Empty description={info?.count ? "没有匹配图片" : "导入第一批图片，按场景管理样本"} />}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 16 }}>
            {hits.slice(0, 24).map((hit, index) => {
              const src = url + "/images/" + hit.id;
              return (
                <Card size="small" key={hit.id} cover={
                  <Image src={src} alt={hit.filename} height={165}
                    style={{ objectFit: "contain", background: "#f5f7fb" }}
                    preview={{ src: src + "?original=true" }} />
                }>
                  <Space direction="vertical" size={4} style={{ width: "100%" }}>
                    <Space align="center" wrap>
                      {reference && <Tag color="blue">#{index + 1}</Tag>}
                      <Typography.Text ellipsis style={{ maxWidth: 170 }} title={hit.filename}>{hit.filename}</Typography.Text>
                    </Space>
                    <Space wrap><Tag color="blue">{hit.scene}</Tag><Typography.Text type="secondary" style={{ fontSize: 12 }}>{hit.width} × {hit.height}</Typography.Text></Space>
                    {hit.caption && <Typography.Text type="secondary">{hit.caption}</Typography.Text>}
                    <Similarity hit={hit} />
                  </Space>
                </Card>
              );
            })}
          </div>
        </Spin>
        <Space>
          <Button disabled={!page || loading} onClick={() => setPage((p) => p - 1)}>上一页</Button>
          第 {page + 1} 页
          <Button disabled={hits.length <= 24 || loading} onClick={() => setPage((p) => p + 1)}>下一页</Button>
        </Space>
      </Space>
      <Modal title="批量导入图片" open={open} closable={!busy}
        onCancel={() => { if (!busy) { show(false); pick([]); } }}
        footer={null} destroyOnHidden>
        <Form layout="vertical" onFinish={upload} disabled={busy}>
          <Form.Item label="JPEG / PNG / WebP，每张最多 10 MB、2400 万像素">
            <input disabled={busy} type="file" multiple accept={accept}
              onChange={(e) => pick(Array.from(e.target.files || []))} />
          </Form.Item>
          {files.length > 0 && <Typography.Text type="secondary">已选择 {files.length} 张图片</Typography.Text>}
          <Form.Item label="场景分区" name="scene" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={80} placeholder="例如 pedestrian / traffic / night_road" />
          </Form.Item>
          <Form.Item label="本批图片描述" name="caption"><Input.TextArea maxLength={500} /></Form.Item>
          <Button type="primary" htmlType="submit" loading={busy} disabled={!files.length}>导入 {files.length} 张</Button>
        </Form>
      </Modal>
    </Card>
  );
}
