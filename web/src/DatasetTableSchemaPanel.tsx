import { useEffect, useState } from "react";
import {
  Alert, Button, Empty, Form, Input, message, Modal, Select, Space, Table, Tag, Typography,
} from "antd";
import { PlusOutlined, ReloadOutlined } from "@ant-design/icons";

type TableItem = {
  id: string; name: string; display_name: string; description: string;
  modality: string; storage_table: string; status: string;
  latest_schema_version: number | null; schema_version_count: number;
};
type SchemaField = {
  name: string; type: string; required?: boolean; description?: string;
  default?: string | number | boolean | null;
};
type SchemaVersion = {
  id: string; version: number; fields: SchemaField[];
  change_note: string; created_at?: string;
};
type CompatibilityResult = {
  compatible: boolean;
  breaking_change_count: number;
  manual_review_count: number;
  changes: Array<{
    field: string; change: string; breaking: boolean;
    message: string; manual_review?: boolean;
  }>;
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : "请求失败（" + response.status + "）");
  }
  return response.json();
}

export default function DatasetTableSchemaPanel({ datasetId }: { datasetId: string }) {
  const [tables, setTables] = useState<TableItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [schemas, setSchemas] = useState<SchemaVersion[]>([]);
  const [compatibility, setCompatibility] = useState<CompatibilityResult>();
  const [tableOpen, setTableOpen] = useState(false);
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [schemaText, setSchemaText] = useState('[\n  { "name": "asset_id", "type": "string", "required": true }\n]');
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const selected = tables.find((item) => item.id === selectedId);

  async function loadTables(preferredId?: string) {
    const rows = await request<TableItem[]>("/api/v1/datasets/" + datasetId + "/tables");
    setTables(rows);
    const next = preferredId || selectedId;
    setSelectedId(next && rows.some((row) => row.id === next) ? next : rows[0]?.id);
  }

  async function loadSchemas(tableId: string) {
    setSchemas(await request<SchemaVersion[]>(
      "/api/v1/datasets/tables/" + tableId + "/schemas",
    ));
  }

  useEffect(() => {
    let active = true;
    request<TableItem[]>("/api/v1/datasets/" + datasetId + "/tables")
      .then((rows) => {
        if (!active) return;
        setTables(rows);
        setSelectedId((current) =>
          current && rows.some((row) => row.id === current) ? current : rows[0]?.id,
        );
      })
      .catch((error) => message.error(error instanceof Error ? error.message : String(error)));
    return () => { active = false; };
  }, [datasetId]);

  useEffect(() => {
    setCompatibility(undefined);
    if (!selectedId) {
      setSchemas([]);
      return;
    }
    let active = true;
    request<SchemaVersion[]>("/api/v1/datasets/tables/" + selectedId + "/schemas")
      .then((rows) => { if (active) setSchemas(rows); })
      .catch((error) => message.error(error instanceof Error ? error.message : String(error)));
    return () => { active = false; };
  }, [selectedId]);

  async function analyzeCompatibility() {
    if (!selected || schemas.length < 2) return;
    try {
      const from = schemas[1].version;
      const to = schemas[0].version;
      const result = await request<CompatibilityResult>(
        "/api/v1/datasets/tables/" + selected.id +
        "/schemas/compatibility?from_version=" + from + "&to_version=" + to,
      );
      setCompatibility(result);
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error));
    }
  }

  async function createTable() {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const created = await request<TableItem>(
        "/api/v1/datasets/" + datasetId + "/tables",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values),
        },
      );
      await loadTables(created.id);
      setTableOpen(false);
      form.resetFields();
      message.success("逻辑数据表已创建");
    } catch (error) {
      if (error instanceof Error) message.error(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function createSchema() {
    if (!selected) return;
    let fields: SchemaField[];
    try {
      fields = JSON.parse(schemaText) as SchemaField[];
      if (!Array.isArray(fields) || fields.length === 0) {
        throw new Error("Schema 必须是非空字段数组");
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : "JSON 格式错误");
      return;
    }
    setSaving(true);
    try {
      await request<SchemaVersion>(
        "/api/v1/datasets/tables/" + selected.id + "/schemas",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expected_version: selected.latest_schema_version || 0,
            change_note: "通过数据集详情页创建",
            fields,
          }),
        },
      );
      await Promise.all([loadTables(selected.id), loadSchemas(selected.id)]);
      setSchemaOpen(false);
      message.success("Schema 新版本已创建");
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      <Alert
        type="info"
        showIcon
        message="逻辑数据表是 Dataset 内的业务结构定义；底层 LanceDB 物理表是存储实现，两者不要求一一对应。当前页面管理逻辑目录，不会创建或修改物理表。"
      />
      <Space wrap>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setTableOpen(true)}>
          新建逻辑数据表
        </Button>
        <Button icon={<ReloadOutlined />} onClick={() => void loadTables()}>刷新</Button>
      </Space>
      <Table
        rowKey="id"
        size="small"
        pagination={false}
        dataSource={tables}
        locale={{ emptyText: <Empty description="尚未登记逻辑数据表" /> }}
        columns={[
          { title: "表名称", dataIndex: "name", render: (value, row) => (
            <Space direction="vertical" size={0}>
              <Typography.Text strong>{row.display_name || value}</Typography.Text>
              <Typography.Text type="secondary" code>{value}</Typography.Text>
            </Space>
          ) },
          { title: "描述", dataIndex: "description", render: (value) => value || "-" },
          { title: "模态", dataIndex: "modality", render: (value) => <Tag>{value}</Tag> },
          { title: "Schema", dataIndex: "latest_schema_version", render: (value) => value ? "V" + value : "未定义" },
          { title: "底层映射", dataIndex: "storage_table", render: (value) => value || "-" },
          { title: "操作", render: (_, row) => (
            <Button type="link" onClick={() => setSelectedId(row.id)}>管理 Schema</Button>
          ) },
        ]}
      />
      <Space wrap>
        <Select
          style={{ minWidth: 280 }}
          placeholder="选择数据表查看 Schema"
          value={selectedId}
          onChange={setSelectedId}
          options={tables.map((row) => ({
            value: row.id, label: (row.display_name || row.name) + "（" + row.name + "）",
          }))}
        />
        <Button
          type="primary"
          disabled={!selected}
          onClick={() => {
            setSchemaText('[\n  { "name": "asset_id", "type": "string", "required": true }\n]');
            setSchemaOpen(true);
          }}
        >
          新建 Schema 版本
        </Button>
      </Space>
      {selected ? <>
        <Typography.Title level={5} style={{ margin: 0 }}>
          {selected.name} · {selected.latest_schema_version ? "当前 V" + selected.latest_schema_version : "尚无 Schema"}
        </Typography.Title>
        {schemas.length > 0
          ? <Table
              rowKey="name"
              size="small"
              pagination={false}
              dataSource={schemas[0].fields}
              columns={[
                { title: "字段名", dataIndex: "name", render: (value) => <Typography.Text code>{value}</Typography.Text> },
                { title: "类型", dataIndex: "type" },
                { title: "必填", dataIndex: "required", render: (value) => value ? "是" : "否" },
                { title: "默认值", dataIndex: "default", render: (value) => value == null ? "-" : String(value) },
                { title: "说明", dataIndex: "description", render: (value) => value || "-" },
              ]}
            />
          : <Empty description="尚未创建 Schema 版本" />}
        <Space style={{ marginTop: 16 }}>
          <Typography.Title level={5} style={{ margin: 0 }}>版本历史</Typography.Title>
          <Button size="small" disabled={schemas.length < 2} onClick={() => void analyzeCompatibility()}>
            分析最新版本兼容性
          </Button>
        </Space>
        {compatibility && (
          <>
            <Alert
              type={compatibility.compatible ? (compatibility.manual_review_count ? "warning" : "success") : "error"}
              showIcon
              message={compatibility.compatible ? "未发现明确的破坏性变更" : "检测到破坏性 Schema 变更"}
              description={"破坏性变更 " + compatibility.breaking_change_count + " 项 · 需人工复核 " + compatibility.manual_review_count + " 项"}
              style={{ marginTop: 12 }}
            />
            <Table
              rowKey={(row) => row.field + row.change}
              size="small"
              pagination={false}
              dataSource={compatibility.changes}
              columns={[
                { title: "字段", dataIndex: "field" },
                { title: "变更类型", dataIndex: "change" },
                { title: "影响", dataIndex: "breaking", render: (value) => value ? <Tag color="error">破坏性</Tag> : <Tag color="success">兼容 / 提示</Tag> },
                { title: "说明", dataIndex: "message" },
              ]}
            />
          </>
        )}
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={schemas}
          columns={[
            { title: "版本", dataIndex: "version", render: (value) => "V" + value },
            { title: "变更说明", dataIndex: "change_note", render: (value) => value || "-" },
            { title: "字段数", dataIndex: "fields", render: (value: SchemaField[]) => value.length },
            { title: "创建时间", dataIndex: "created_at", render: (value) => value || "-" },
          ]}
        />
      </> : <Empty description="请先创建或选择逻辑数据表" />}
      <Modal
        title="新建逻辑数据表"
        open={tableOpen}
        onCancel={() => setTableOpen(false)}
        onOk={() => void createTable()}
        confirmLoading={saving}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item label="表名称（英文）" name="name" rules={[
            { required: true },
            { pattern: /^[a-z][a-z0-9_]{1,62}$/, message: "以小写字母开头，仅允许小写字母、数字和下划线" },
          ]}>
            <Input placeholder="例如 media_assets" />
          </Form.Item>
          <Form.Item label="展示名称" name="display_name"><Input /></Form.Item>
          <Form.Item label="数据模态" name="modality" initialValue="structured">
            <Select options={["image", "video", "audio", "text", "structured", "mixed"].map((value) => ({ value, label: value }))} />
          </Form.Item>
          <Form.Item label="描述" name="description"><Input.TextArea rows={3} /></Form.Item>
          <Form.Item label="底层物理表映射（可选）" name="storage_table">
            <Input placeholder="仅登记映射，不会创建物理表" />
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        title={"创建 Schema 版本" + (selected ? " · " + selected.name : "")}
        open={schemaOpen}
        onCancel={() => setSchemaOpen(false)}
        onOk={() => void createSchema()}
        confirmLoading={saving}
        width={720}
        destroyOnHidden
      >
        <Alert
          type="info"
          showIcon
          message="字段类型支持 string、text、integer、float、boolean、timestamp、date、json、binary、vector。"
          style={{ marginBottom: 12 }}
        />
        <Input.TextArea
          value={schemaText}
          onChange={(event) => setSchemaText(event.target.value)}
          autoSize={{ minRows: 10, maxRows: 22 }}
          spellCheck={false}
        />
      </Modal>
    </Space>
  );
}
