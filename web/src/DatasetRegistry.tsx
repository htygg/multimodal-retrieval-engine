import { useEffect, useMemo, useState } from "react";
import {
  Alert, Button, Card, Descriptions, Drawer, Empty, Form, Input, Modal,
  Popconfirm, Space, Spin, Statistic, Table, Tag, Typography, message,
} from "antd";
import { DeleteOutlined, EditOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";

type Dataset = {
  id: string; project: string; name: string; description: string; owner?: string;
  created: string; updated?: string; count: number; partition_count: number;
  table_count: number; table: string; storage_bytes: number; modalities: string[];
  status: string; version?: string;
};
type Detail = {
  scenes: Record<string, number>; count: number; partition_count: number;
  version: number; table: string; feature_version: string; fields: Record<string, string>;
};
const endpoint = "/api/v1/datasets";
const formatBytes = (value: number) => {
  if (!value) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return (value / 1024 ** index).toFixed(index > 1 ? 2 : 1) + " " + units[index];
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : "请求失败（" + response.status + "）");
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

export default function DatasetRegistry() {
  const [rows, setRows] = useState<Dataset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [selected, setSelected] = useState<Dataset>();
  const [detail, setDetail] = useState<Detail>();
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState<Dataset>();
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  async function load() {
    setLoading(true); setError("");
    try { setRows(await request<Dataset[]>(endpoint)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (!selected) { setDetail(undefined); return; }
    let active = true;
    setDetailLoading(true);
    request<Detail>(endpoint + "/" + selected.id)
      .then((value) => { if (active) setDetail(value); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selected]);

  const filtered = useMemo(() => rows.filter((row) =>
    [row.project, row.name, row.description, row.owner || ""].some((value) =>
      value.toLowerCase().includes(keyword.toLowerCase())
    )
  ), [rows, keyword]);
  const totalRecords = rows.reduce((sum, row) => sum + (row.count || 0), 0);
  const totalBytes = rows.reduce((sum, row) => sum + (row.storage_bytes || 0), 0);
  const totalPartitions = rows.reduce((sum, row) => sum + (row.partition_count || 0), 0);

  function openEdit(row: Dataset) {
    setEditing(row);
    form.setFieldsValue({ name: row.name, description: row.description, owner: row.owner || "" });
  }

  async function saveEdit() {
    if (!editing) return;
    try {
      const values = await form.validateFields();
      setSaving(true);
      const updated = await request<Dataset>(endpoint + "/" + editing.id, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values),
      });
      message.success("数据集信息已更新");
      setEditing(undefined);
      await load();
      if (selected?.id === editing.id) setSelected({ ...selected, ...updated });
    } catch (e) {
      if (e instanceof Error) message.error(e.message);
    } finally { setSaving(false); }
  }

  async function remove(row: Dataset) {
    try {
      await request(endpoint + "/" + row.id, { method: "DELETE" });
      message.success("数据集及其底层图片数据已删除");
      if (selected?.id === row.id) setSelected(undefined);
      await load();
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
  }

  async function archive(row: Dataset) {
    try {
      await request(endpoint + "/" + row.id + "/archive", { method: "POST" });
      message.success("数据集已归档，恢复前为只读状态");
      await load();
      if (selected?.id === row.id) setSelected({ ...selected, status: "已归档" });
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
  }

  async function restore(row: Dataset) {
    try {
      await request(endpoint + "/" + row.id + "/restore", { method: "POST" });
      message.success("数据集已恢复");
      await load();
    } catch (e) { message.error(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <Space direction="vertical" size="large" style={{ width: "100%" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>数据集管理</Typography.Title>
          <Typography.Text type="secondary">管理数据资产元信息、生命周期及底层 LanceDB 数据。</Typography.Text>
        </div>
        <Space>
          <Input allowClear prefix={<SearchOutlined />} placeholder="搜索项目、数据集或负责人" value={keyword}
            onChange={(event) => setKeyword(event.target.value)} style={{ width: 260 }} />
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>刷新</Button>
        </Space>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12 }}>
        <Card size="small"><Statistic title="数据集总数" value={rows.length} /></Card>
        <Card size="small"><Statistic title="图片样本总数" value={totalRecords} /></Card>
        <Card size="small"><Statistic title="业务场景数" value={totalPartitions} /></Card>
        <Card size="small"><Statistic title="原始图片容量" value={formatBytes(totalBytes)} /></Card>
      </div>
      {error && <Alert type="error" showIcon message={error} />}
      <Card>
        <Spin spinning={loading}>
          {!loading && filtered.length === 0 ? <Empty description={rows.length ? "没有匹配的数据集" : "暂无数据集，请先到图片工作台创建"} /> : (
            <Table rowKey="id" dataSource={filtered} pagination={{ pageSize: 10 }} scroll={{ x: 1250 }}
              columns={[
                { title: "数据集名称", dataIndex: "name", fixed: "left", render: (value: string, row: Dataset) =>
                  <a onClick={() => setSelected(row)}><Typography.Text strong>{value}</Typography.Text></a> },
                { title: "所属项目", dataIndex: "project", render: (value: string) => <Tag color="blue">{value}</Tag> },
                { title: "负责人", dataIndex: "owner", render: (value?: string) => value || "-" },
                { title: "数据模态", dataIndex: "modalities", render: (value: string[]) => value?.length ? value.map((v) => <Tag key={v}>{v}</Tag>) : "-" },
                { title: "样本数", dataIndex: "count", align: "right" as const, render: (v: number) => (v || 0).toLocaleString() },
                { title: "数据表数", dataIndex: "table_count", align: "right" as const },
                { title: "业务分区数", dataIndex: "partition_count", align: "right" as const },
                { title: "原始容量", dataIndex: "storage_bytes", render: (v: number) => formatBytes(v || 0) },
                { title: "创建时间", dataIndex: "created" },
                { title: "状态", dataIndex: "status", render: (v: string) => <Tag color={v === "可用" ? "success" : v === "已归档" ? "warning" : "default"}>{v}</Tag> },
                { title: "操作", fixed: "right", render: (_: unknown, row: Dataset) => (
                  <Space size={4}>
                    <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(row)}>编辑</Button>
                    {row.status === "已归档"
                      ? <Button type="link" size="small" onClick={() => void restore(row)}>恢复</Button>
                      : <Button type="link" size="small" onClick={() => void archive(row)}>归档</Button>}
                    <Popconfirm title="删除数据集？" description={"将同时删除底层 LanceDB 图片表及 " + row.count + " 条样本，此操作不可撤销。"} okText="确认删除" okButtonProps={{ danger: true }} onConfirm={() => void remove(row)}>
                      <Button type="link" danger size="small" icon={<DeleteOutlined />}>删除</Button>
                    </Popconfirm>
                  </Space>
                ) },
              ]}
            />
          )}
        </Spin>
      </Card>
      <Alert type="info" showIcon message="容量按 LanceDB 表中原始图片字节数统计，不包含索引、数据库文件开销及对象存储副本；业务分区数按场景值统计，不代表 Lance Fragment 或 IVF 分区。" />

      <Drawer title={selected?.name || "数据集详情"} width={760} open={!!selected} onClose={() => setSelected(undefined)}
        extra={selected && <Space><Button icon={<EditOutlined />} onClick={() => openEdit(selected)}>编辑</Button><Popconfirm title="确定删除数据集？" description="将同时删除底层图片表和全部样本。" okText="删除" okButtonProps={{ danger: true }} onConfirm={() => void remove(selected)}><Button danger icon={<DeleteOutlined />}>删除</Button></Popconfirm></Space>}>
        <Spin spinning={detailLoading}>
          {selected && detail && <>
            <Descriptions bordered size="small" column={2}>
              <Descriptions.Item label="数据集 ID">{selected.id}</Descriptions.Item>
              <Descriptions.Item label="所属项目">{selected.project}</Descriptions.Item>
              <Descriptions.Item label="负责人">{selected.owner || "-"}</Descriptions.Item>
              <Descriptions.Item label="状态">{selected.status}</Descriptions.Item>
              <Descriptions.Item label="描述" span={2}>{selected.description || "-"}</Descriptions.Item>
              <Descriptions.Item label="样本数">{detail.count.toLocaleString()}</Descriptions.Item>
              <Descriptions.Item label="业务场景数">{detail.partition_count}</Descriptions.Item>
              <Descriptions.Item label="底层 LanceDB 表" span={2}><Typography.Text code>{detail.table}</Typography.Text></Descriptions.Item>
              <Descriptions.Item label="特征版本">{detail.feature_version}</Descriptions.Item>
              <Descriptions.Item label="Lance 表版本">{detail.version}</Descriptions.Item>
            </Descriptions>
            <Typography.Title level={5} style={{ marginTop: 24 }}>业务场景分布</Typography.Title>
            <Table size="small" rowKey="scene" pagination={false}
              dataSource={Object.entries(detail.scenes).map(([scene, count]) => ({ scene, count }))}
              columns={[{ title: "场景", dataIndex: "scene" }, { title: "样本数", dataIndex: "count", align: "right" }]} />
            <Typography.Title level={5} style={{ marginTop: 24 }}>当前物理表字段</Typography.Title>
            <Table size="small" pagination={false} rowKey="field"
              dataSource={Object.entries(detail.fields).map(([field, type]) => ({ field, type }))}
              columns={[{ title: "字段", dataIndex: "field", render: (v: string) => <Typography.Text code>{v}</Typography.Text> }, { title: "类型", dataIndex: "type" }]} />
            <Alert style={{ marginTop: 16 }} type="warning" showIcon message="当前实现仍是一张图片表。多逻辑表、动态业务 Schema 和正式版本快照将在后续数据建模阶段实现。" />
          </>}
        </Spin>
      </Drawer>

      <Modal title="编辑数据集" open={!!editing} onCancel={() => setEditing(undefined)} onOk={() => void saveEdit()} confirmLoading={saving} destroyOnHidden>
        <Form form={form} layout="vertical">
          <Form.Item label="数据集名称" name="name" rules={[{ required: true, whitespace: true }, { max: 100 }]}><Input /></Form.Item>
          <Form.Item label="数据集描述" name="description"><Input.TextArea rows={4} maxLength={500} showCount /></Form.Item>
          <Form.Item label="负责人" name="owner"><Input maxLength={100} /></Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
