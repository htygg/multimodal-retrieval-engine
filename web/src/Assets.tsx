import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Form,
  Image,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from "antd";
import {
  PlusOutlined,
  SearchOutlined,
  UploadOutlined,
} from "@ant-design/icons";

type Dataset = {
  id: string;
  project: string;
  name: string;
  description: string;
};
type Info = {
  scenes: Record<string, number>;
  count: number;
  version: number;
  table: string;
  fields: Record<string, string>;
};
type Hit = {
  id: string;
  filename: string;
  scene: string;
  caption: string;
  width: number;
  height: number;
};
const root = "/api/v1/datasets";
const accept = "image/jpeg,image/png,image/webp";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "请求失败，请检查输入和 API 服务（" + res.status + "）",
    );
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
  useEffect(() => {
    request<Dataset[]>(root)
      .then((rows) => {
        setList(rows);
        select(rows[0]?.id || "");
      })
      .catch((e) => fail(e.message));
  }, []);
  async function create(data: Dataset) {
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
    } catch (e) {
      message.error(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Space direction="vertical" size="large" style={{ width: "100%" }}>
      <Space wrap>
        <Select
          style={{ width: 320 }}
          placeholder="选择项目和数据集"
          showSearch
          optionFilterProp="label"
          value={id || undefined}
          onChange={select}
          options={list.map((d) => ({
            value: d.id,
            label: d.project + " / " + d.name,
          }))}
        />
        <Button icon={<PlusOutlined />} onClick={() => show(true)}>
          新建数据集
        </Button>
      </Space>
      {error ? (
        <Alert type="error" message={error} />
      ) : current ? (
        <Gallery key={id} dataset={current} />
      ) : (
        <Empty description="新建数据集后即可导入图片" />
      )}
      <Modal
        open={open}
        title="新建图片数据集"
        onCancel={() => show(false)}
        footer={null}
        destroyOnHidden
      >
        <Form layout="vertical" onFinish={create}>
          <Form.Item
            name="project"
            label="项目名称"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input maxLength={80} />
          </Form.Item>
          <Form.Item
            name="name"
            label="数据集名称"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea maxLength={500} />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={busy}>
            创建
          </Button>
        </Form>
      </Modal>
    </Space>
  );
}

function Gallery({ dataset }: { dataset: Dataset }) {
  const url = root + "/" + dataset.id;
  const [info, update] = useState<Info>();
  const [hits, setHits] = useState<Hit[]>([]);
  const [query, setQuery] = useState({
    q: "",
    scene: "",
    file: undefined as File | undefined,
    page: 0,
  });
  const [loading, load] = useState(true);
  const [error, fail] = useState("");
  const [revision, refresh] = useState(0);
  const [open, show] = useState(false);
  const [files, pick] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState("");
  useEffect(() => {
    let active = true;
    load(true);
    fail("");
    const body = new FormData();
    body.set("scene", query.scene);
    body.set("q", query.q);
    if (query.file) body.set("file", query.file);
    Promise.all([
      request<Info>(url),
      request<Hit[]>(url + "/search?limit=25&offset=" + query.page * 24, {
        method: "POST",
        body,
      }),
    ])
      .then(([meta, rows]) => {
        if (active) {
          update(meta);
          setHits(rows);
        }
      })
      .catch((e) => {
        if (active) {
          fail(e.message);
          setHits([]);
        }
      })
      .finally(() => {
        if (active) load(false);
      });
    return () => {
      active = false;
    };
  }, [url, query, revision]);
  async function upload(values: { scene: string; caption?: string }) {
    setBusy(true);
    let added = 0,
      duplicates = 0;
    const errors: string[] = [];
    for (const file of files) {
      const body = new FormData();
      body.set("file", file);
      body.set("scene", values.scene);
      body.set("caption", values.caption || "");
      try {
        const result = await request<{ duplicate: boolean }>(url + "/images", {
          method: "POST",
          body,
        });
        if (result.duplicate) duplicates++;
        else added++;
      } catch (e) {
        errors.push(file.name + " " + String(e));
      }
    }
    setReport(
      "新增 " +
        added +
        " 张，重复 " +
        duplicates +
        " 张，失败 " +
        errors.length +
        " 张。" +
        errors.join(" / "),
    );
    setBusy(false);
    show(false);
    pick([]);
    refresh((n) => n + 1);
  }
  return (
    <Card
      title={dataset.name}
      extra={
        <Button
          type="primary"
          icon={<UploadOutlined />}
          onClick={() => show(true)}
        >
          导入图片
        </Button>
      }
    >
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        {dataset.description && (
          <Typography.Text>{dataset.description}</Typography.Text>
        )}
        {info && (
          <details>
            <summary style={{ cursor: "pointer" }}>
              共 {info.count} 张 · {Object.keys(info.scenes).length} 个场景 ·
              Lance 表版本 {info.version}　查看表结构
            </summary>
            <p>{info.table}</p>
            {Object.entries(info.fields).map(([k, v]) => (
              <Tag key={k}>
                {k} · {v}
              </Tag>
            ))}
          </details>
        )}
        {report && (
          <Alert message={report} closable onClose={() => setReport("")} />
        )}
        <Space wrap>
          <Select
            style={{ width: 180 }}
            value={query.scene}
            onChange={(scene) => setQuery({ ...query, scene, page: 0 })}
            options={[
              { value: "", label: "全部场景" },
              ...Object.entries(info?.scenes || {}).map(([value, n]) => ({
                value,
                label: value + " (" + n + ")",
              })),
            ]}
          />
          <Input.Search
            style={{ width: 300 }}
            placeholder="文件名、场景或描述"
            allowClear
            enterButton={<SearchOutlined />}
            onSearch={(q) => setQuery({ ...query, q, page: 0 })}
          />
          <label>
            以图搜图　
            <input
              id="reference"
              type="file"
              accept={accept}
              onChange={(e) =>
                setQuery({ ...query, file: e.target.files?.[0], page: 0 })
              }
            />
          </label>
          {query.file && (
            <Button
              onClick={() => {
                setQuery({ ...query, file: undefined, page: 0 });
                const el = document.getElementById(
                  "reference",
                ) as HTMLInputElement;
                if (el) el.value = "";
              }}
            >
              清除参考图
            </Button>
          )}
        </Space>
        {query.file && (
          <Typography.Text type="secondary">
            按颜色和空间分布相似度排序
          </Typography.Text>
        )}
        {error && <Alert type="error" message={error} />}
        <Spin spinning={loading}>
          {!hits.length && !loading && !error && (
            <Empty
              description={
                info?.count ? "没有匹配图片" : "导入第一批图片，按场景管理样本"
              }
            />
          )}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))",
              gap: 16,
            }}
          >
            {hits.slice(0, 24).map((h) => {
              const src = url + "/images/" + h.id;
              return (
                <Card
                  size="small"
                  key={h.id}
                  cover={
                    <Image
                      src={src}
                      alt={h.filename}
                      height={165}
                      style={{ objectFit: "contain", background: "#f5f7fb" }}
                      preview={{ src: src + "?original=true" }}
                    />
                  }
                >
                  <Typography.Text
                    ellipsis
                    style={{ width: "100%" }}
                    title={h.filename}
                  >
                    {h.filename}
                  </Typography.Text>
                  <Tag color="blue">{h.scene}</Tag>
                  {h.width} × {h.height}
                  <div style={{ overflowWrap: "anywhere" }}>{h.caption}</div>
                </Card>
              );
            })}
          </div>
        </Spin>
        <Space>
          <Button
            disabled={!query.page || loading}
            onClick={() => setQuery({ ...query, page: query.page - 1 })}
          >
            上一页
          </Button>
          第 {query.page + 1} 页
          <Button
            disabled={hits.length <= 24 || loading}
            onClick={() => setQuery({ ...query, page: query.page + 1 })}
          >
            下一页
          </Button>
        </Space>
      </Space>
      <Modal
        title="批量导入图片"
        open={open}
        closable={!busy}
        onCancel={() => {
          if (!busy) {
            show(false);
            pick([]);
          }
        }}
        footer={null}
        destroyOnHidden
      >
        <Form layout="vertical" onFinish={upload} disabled={busy}>
          <Form.Item label="JPEG / PNG / WebP，每张最多 10 MB、2400 万像素">
            <input
              disabled={busy}
              type="file"
              multiple
              accept={accept}
              onChange={(e) => pick(Array.from(e.target.files || []))}
            />
          </Form.Item>
          <Form.Item
            label="场景分区"
            name="scene"
            rules={[{ required: true, whitespace: true }]}
          >
            <Input maxLength={80} placeholder="例如 夜间道路" />
          </Form.Item>
          <Form.Item label="本批图片描述" name="caption">
            <Input.TextArea maxLength={500} />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            loading={busy}
            disabled={!files.length}
          >
            导入 {files.length} 张
          </Button>
        </Form>
      </Modal>
    </Card>
  );
}
