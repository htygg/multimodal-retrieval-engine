import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Descriptions, Drawer, Empty, Input, Space, Spin, Statistic, Table, Tag, Typography } from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";

type Dataset = {
  id: string; project: string; name: string; description: string; created: string;
  count: number; partition_count: number; table_count: number; table: string;
  storage_bytes: number; modalities: string[]; status: string;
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

export default function DatasetRegistry() {
  const [rows, setRows] = useState<Dataset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [selected, setSelected] = useState<Dataset>();
  const [detail, setDetail] = useState<Detail>();
  const [detailLoading, setDetailLoading] = useState(false);

  async function load() {
    setLoading(true); setError("");
    try {
      const response = await fetch(endpoint);
      if (!response.ok) throw new Error("数据集列表加载失败（" + response.status + "）");
      setRows(await response.json());
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!selected) { setDetail(undefined); return; }
    let active = true;
    setDetailLoading(true);
    fetch(endpoint + "/" + selected.id)
      .then(async (response) => {
        if (!response.ok) throw new Error("数据集详情加载失败（" + response.status + "）");
        return response.json();
      })
      .then((value) => { if (active) setDetail(value); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selected]);

  const filtered = useMemo(() => rows.filter((row) =>
    [row.project, row.name, row.description].some((value) =>
      (value || "").toLowerCase().includes(keyword.toLowerCase())
    )
  ), [rows, keyword]);
  const totalRecords = rows.reduce((sum, row) => sum + (row.count || 0), 0);
  const totalBytes = rows.reduce((sum, row) => sum + (row.storage_bytes || 0), 0);
  const totalPartitions = rows.reduce((sum, row) => sum + (row.partition_count || 0), 0);

  return (
    <Space direction="vertical" size="large" style={{ width: "100%" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>数据集管理</Typography.Title>
          <Typography.Text type="secondary">统一管理真实数据资产；点击数据集名称查看实际表结构与样本分布。</Typography.Text>
        </div>
        <Space>
          <Input allowClear prefix={<SearchOutlined />} placeholder="搜索项目、数据集名称" value={keyword}
            onChange={(event) => setKeyword(event.target.value)} style={{ width: 240 }} />
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>刷新</Button>
        </Space>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12 }}>
        <Card size="small"><Statistic title="数据集总数" value={rows.length} /></Card>
        <Card size="small"><Statistic title="图片样本总数" value={totalRecords} /></Card>
        <Card size="small"><Statistic title="业务场景分区数" value={totalPartitions} /></Card>
        <Card size="small"><Statistic title="原始图片容量" value={formatBytes(totalBytes)} /></Card>
      </div>
      {error && <Alert type="error" showIcon message={error} />}
      <Card>
        <Spin spinning={loading}>
          {!loading && filtered.length === 0 ? <Empty description={rows.length ? "没有匹配的数据集" : "暂无数据集，请先到图片工作台创建"} /> : (
            <Table rowKey="id" dataSource={filtered} pagination={{ pageSize: 10 }} scroll={{ x: 1050 }}
              columns={[
                { title: "数据集名称", dataIndex: "name", fixed: "left", render: (value: string, row: Dataset) =>
                  <a onClick={() => setSelected(row)}><Typography.Text strong>{value}</Typography.Text></a> },
                { title: "所属项目", dataIndex: "project", render: (value: string) => <Tag color="blue">{value}</Tag> },
                { title: "数据模态", dataIndex: "modalities", render: (value: string[]) => value?.length ? value.map((v) => <Tag key={v}>{v}</Tag>) : "-" },
                { title: "样本数", dataIndex: "count", align: "right" as const, render: (v: number) => (v || 0).toLocaleString() },
                { title: "数据表数", dataIndex: "table_count", align: "right" as const },
                { title: "业务分区数", dataIndex: "partition_count", align: "right" as const },
                { title: "原始容量", dataIndex: "storage_bytes", render: (v: number) => formatBytes(v || 0) },
                { title: "创建时间", dataIndex: "created" },
                { title: "状态", dataIndex: "status", render: (v: string) => <Tag color={v === "可用" ? "success" : "default"}>{v}</Tag> },
              ]}
            />
          )}
        </Spin>
      </Card>
      <Alert type="info" showIcon message="容量按当前 LanceDB 表中原始图片字节数统计，不包含索引、数据库文件开销及对象存储副本；业务分区数按场景值统计，不代表 Lance Fragment 或 IVF 分区。" />
      <Drawer title={selected?.name || "数据集详情"} width={720} open={!!selected} onClose={() => setSelected(undefined)}>
        <Spin spinning={detailLoading}>
          {selected && detail && <>
            <Descriptions bordered size="small" column={2}>
              <Descriptions.Item label="数据集 ID">{selected.id}</Descriptions.Item>
              <Descriptions.Item label="所属项目">{selected.project}</Descriptions.Item>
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
            <Alert style={{ marginTop: 16 }} type="warning" showIcon message="当前实现仍是单张图片表。多逻辑表、动态业务 Schema 和正式版本快照将在后续数据建模阶段实现。" />
          </>}
        </Spin>
      </Drawer>
    </Space>
  );
}
