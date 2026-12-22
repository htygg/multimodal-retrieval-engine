import { useEffect, useState } from "react";
import {
  Alert, Descriptions, Drawer, Empty, Space, Spin, Statistic, Table, Tabs, Tag, Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import DatasetTableSchemaPanel from "./DatasetTableSchemaPanel";

type DatasetSummary = {
  id: string; project: string; name: string; description?: string; owner?: string;
  created?: string; updated?: string; count?: number; partition_count?: number;
  table_count?: number; table?: string; storage_bytes?: number; modalities?: string[];
  status?: string;
};
type DatasetDetailData = {
  scenes: Record<string, number>; count: number; partition_count: number;
  version: number; table: string; feature_version: string; fields: Record<string, string>;
};

async function getDetail(id: string): Promise<DatasetDetailData> {
  const response = await fetch("/api/v1/datasets/" + id);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : "数据集详情加载失败");
  }
  return response.json();
}

const formatBytes = (value = 0) => {
  if (!value) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return (value / 1024 ** index).toFixed(index > 1 ? 2 : 1) + " " + units[index];
};

/**
 * Dataset-level detail shared by Dataset Registry and Image Workbench.
 * This is intentionally separate from the image/sample inspector.
 */
export default function DatasetDetailDrawer({
  dataset, open, onClose,
}: {
  dataset?: DatasetSummary;
  open: boolean;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<DatasetDetailData>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !dataset?.id) return;
    let active = true;
    setLoading(true);
    setError("");
    getDetail(dataset.id)
      .then((value) => { if (active) setDetail(value); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, dataset?.id]);

  const fieldRows = Object.entries(detail?.fields || {}).map(([field, type]) => ({ field, type, kind: ["id", "filename", "width", "height", "thumbnail", "original"].includes(field) ? "系统字段" : field === "vector" ? "检索特征" : "样本元数据" }));
  const fieldColumns: ColumnsType<{field:string;type:string;kind:string}> = [
    { title: "字段名称", dataIndex: "field", render: (value: string) => <Typography.Text code>{value}</Typography.Text> },
    { title: "数据类型", dataIndex: "type", width: 180 },
    { title: "字段来源", dataIndex: "kind", render: (value: string) => <Tag color={value === "检索特征" ? "purple" : value === "系统字段" ? "default" : "blue"}>{value}</Tag> },
  ];

  const tableRows = detail ? [{
    key: detail.table,
    name: detail.table,
    kind: "LanceDB 图片样本表",
    records: detail.count,
    version: detail.version,
    feature: detail.feature_version,
  }] : [];
  const tableColumns: ColumnsType<(typeof tableRows)[number]> = [
    { title: "物理表名称", dataIndex: "name", render: (value: string) => <Typography.Text code>{value}</Typography.Text> },
    { title: "表类型", dataIndex: "kind" },
    { title: "样本数", dataIndex: "records", align: "right", render: (value: number) => value.toLocaleString() },
    { title: "Lance 版本", dataIndex: "version", align: "right" },
    { title: "特征版本", dataIndex: "feature" },
  ];
  const partitionRows = Object.entries(detail?.scenes || {}).map(([scene, count]) => ({ scene, count }));
  const partitionColumns: ColumnsType<(typeof partitionRows)[number]> = [
    { title: "业务场景值", dataIndex: "scene" },
    { title: "样本数", dataIndex: "count", align: "right" },
  ];

  return (
    <Drawer
      title={<Space><span>{dataset?.name || "数据集详情"}</span><Tag color={dataset?.status === "已归档" ? "warning" : "success"}>{dataset?.status || "可用"}</Tag></Space>}
      width="min(1040px, 92vw)"
      open={open}
      onClose={onClose}
      destroyOnClose
    >
      <Spin spinning={loading}>
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        {dataset && detail && <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, marginBottom: 20 }}>
            <Statistic title="样本数" value={detail.count} />
            <Statistic title="业务场景数" value={detail.partition_count} />
            <Statistic title="物理表数" value={1} />
            <Statistic title="原始图片容量" value={formatBytes(dataset.storage_bytes)} />
          </div>
          <Tabs
            items={[
              {
                key: "overview", label: "概览", children: <Descriptions bordered size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
                  <Descriptions.Item label="数据集 ID">{dataset.id}</Descriptions.Item>
                  <Descriptions.Item label="所属项目">{dataset.project}</Descriptions.Item>
                  <Descriptions.Item label="负责人">{dataset.owner || "-"}</Descriptions.Item>
                  <Descriptions.Item label="数据集名称">{dataset.name}</Descriptions.Item>
                  <Descriptions.Item label="创建时间">{dataset.created || "-"}</Descriptions.Item>
                  <Descriptions.Item label="最近更新">{dataset.updated || "-"}</Descriptions.Item>
                  <Descriptions.Item label="数据模态">{(dataset.modalities || ["图片"]).join(" / ")}</Descriptions.Item>
                  <Descriptions.Item label="数据状态">{dataset.status || "可用"}</Descriptions.Item>
                  <Descriptions.Item label="检索特征版本">{detail.feature_version}</Descriptions.Item>
                  <Descriptions.Item label="描述" span={3}>{dataset.description || "-"}</Descriptions.Item>
                </Descriptions>,
              },
              {
                key: "logical-catalog",
                label: "逻辑表与 Schema",
                children: <DatasetTableSchemaPanel datasetId={dataset.id} />,
              },
              {
                key: "tables", label: "物理存储表", children: <>
                  <Alert type="info" showIcon message="当前版本每个图片数据集对应一张 LanceDB 物理表。这里展示实际存在的表，不展示尚未建设的逻辑表。" style={{ marginBottom: 12 }} />
                  <Table rowKey="key" size="small" pagination={false} dataSource={tableRows} columns={tableColumns} />
                </>,
              },
              {
                key: "schema", label: "物理字段", children: <>
                  <Alert type="info" showIcon message="以下字段来自当前 LanceDB 表的真实 Arrow Schema；逻辑 Schema 的定义和版本管理请在“逻辑表与 Schema”页签中操作。" style={{ marginBottom: 12 }} />
                  <Table rowKey="field" size="small" pagination={false} dataSource={fieldRows} columns={fieldColumns} />
                </>,
              },
              {
                key: "partitions", label: "业务分区", children: <>
                  <Alert type="info" showIcon message="当前按 Scene 统计业务场景分布；这不是 Lance Fragment 分区，也不是向量索引 IVF 分区。" style={{ marginBottom: 12 }} />
                  {partitionRows.length ? <Table rowKey="scene" size="small" pagination={false} dataSource={partitionRows} columns={partitionColumns} /> : <Empty description="暂无业务场景数据" />}
                </>,
              },
              {
                key: "permissions", label: "权限", children: <Alert type="warning" showIcon message="数据集级成员授权和权限继承尚未接入真实后端。本页面不展示模拟授权数据。当前访问控制以部署环境和服务端权限配置为准。" />,
              },
            ]}
          />
        </>}
      </Spin>
    </Drawer>
  );
}
