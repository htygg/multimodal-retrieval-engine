import { useEffect, useState } from "react";
import { Alert, Button, Card, Empty, Input, Space, Spin, Table, Tag, Typography, message } from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";

type Dataset = {
  id: string; project: string; name: string; description: string;
  created: string; count: number; partition_count: number; table: string;
};
const endpoint = "/api/v1/datasets";

export default function DatasetRegistry() {
  const [rows, setRows] = useState<Dataset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(endpoint);
      if (!response.ok) throw new Error("数据集列表加载失败（" + response.status + "）");
      setRows(await response.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  const filtered = rows.filter((row) =>
    [row.project, row.name, row.description].some((value) =>
      (value || "").toLowerCase().includes(keyword.toLowerCase())
    )
  );

  return (
    <Space direction="vertical" size="large" style={{ width: "100%" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>数据集管理</Typography.Title>
          <Typography.Text type="secondary">统一查看由图片工作台创建的真实数据集资产。</Typography.Text>
        </div>
        <Space>
          <Input allowClear prefix={<SearchOutlined />} placeholder="搜索项目、数据集名称" value={keyword}
            onChange={(event) => setKeyword(event.target.value)} style={{ width: 240 }} />
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>刷新</Button>
        </Space>
      </div>
      <Space wrap>
        <Card size="small"><Typography.Text type="secondary">数据集总数</Typography.Text><Typography.Title level={3} style={{ margin: 0 }}>{rows.length}</Typography.Title></Card>
        <Card size="small"><Typography.Text type="secondary">图片样本总数</Typography.Text><Typography.Title level={3} style={{ margin: 0 }}>{rows.reduce((sum, row) => sum + (row.count || 0), 0).toLocaleString()}</Typography.Title></Card>
        <Card size="small"><Typography.Text type="secondary">逻辑分区总数</Typography.Text><Typography.Title level={3} style={{ margin: 0 }}>{rows.reduce((sum, row) => sum + (row.partition_count || 0), 0).toLocaleString()}</Typography.Title></Card>
      </Space>
      {error && <Alert type="error" showIcon message={error} />}
      <Card>
        <Spin spinning={loading}>
          {!loading && filtered.length === 0 ? <Empty description={rows.length ? "没有匹配的数据集" : "暂无数据集，请先到图片工作台创建"} /> : (
            <Table rowKey="id" dataSource={filtered} pagination={{ pageSize: 10 }}
              columns={[
                { title: "数据集名称", dataIndex: "name", render: (value: string, row: Dataset) => <Space direction="vertical" size={0}><Typography.Text strong>{value}</Typography.Text><Typography.Text type="secondary" style={{ fontSize: 12 }}>{row.description || "暂无描述"}</Typography.Text></Space> },
                { title: "所属项目", dataIndex: "project", render: (value: string) => <Tag color="blue">{value}</Tag> },
                { title: "样本数", dataIndex: "count", align: "right" as const, render: (value: number) => (value || 0).toLocaleString() },
                { title: "场景分区", dataIndex: "partition_count", align: "right" as const, render: (value: number) => value || 0 },
                { title: "底层 Lance 表", dataIndex: "table", render: (value: string) => <Typography.Text code>{value}</Typography.Text> },
                { title: "创建时间", dataIndex: "created", render: (value: string) => value || "-" },
                { title: "状态", render: () => <Tag color="success">可用</Tag> },
              ]}
            />
          )}
        </Spin>
      </Card>
      <Alert type="info" showIcon message="图片工作台与数据集管理现在读取同一套 Catalog API。项目权限、创建人和成员授权尚未接入，本地开发版暂不展示虚构的权限信息。" />
    </Space>
  );
}
