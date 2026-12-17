import { useMemo, useState } from 'react'
import {
  ApiOutlined, AppstoreOutlined, BarChartOutlined, CloudUploadOutlined,
  CodeOutlined, DatabaseOutlined, DeploymentUnitOutlined, ExperimentOutlined,
  FileSearchOutlined, FolderOpenOutlined, KeyOutlined, MenuFoldOutlined,
  MenuUnfoldOutlined, SearchOutlined, SettingOutlined, ShieldCheckOutlined,
  ThunderboltOutlined, TeamOutlined,
} from '@ant-design/icons'
import {
  Alert, Avatar, Badge, Button, Card, Col, Divider, Empty, Input, Layout,
  Menu, Progress, Row, Select, Space, Statistic, Table, Tag, Typography,
  Upload, message,
} from 'antd'
import type { MenuProps, TableProps } from 'antd'
import ReactECharts from 'echarts-for-react'

const { Header, Sider, Content } = Layout
const { Title, Text, Paragraph } = Typography

type PageKey = 'overview' | 'datasets' | 'indexes' | 'playground' | 'ingestion' | 'apis' | 'tenants' | 'monitoring'

const menuItems: MenuProps['items'] = [
  { key: 'overview', icon: <AppstoreOutlined />, label: '总览' },
  { type: 'group', label: '数据与检索', children: [
    { key: 'datasets', icon: <DatabaseOutlined />, label: '数据集管理' },
    { key: 'indexes', icon: <DeploymentUnitOutlined />, label: '索引管理' },
    { key: 'playground', icon: <FileSearchOutlined />, label: '检索实验室' },
    { key: 'ingestion', icon: <CloudUploadOutlined />, label: '数据接入' },
  ] },
  { type: 'group', label: '平台管理', children: [
    { key: 'apis', icon: <ApiOutlined />, label: '服务与 API' },
    { key: 'tenants', icon: <TeamOutlined />, label: '租户与权限' },
    { key: 'monitoring', icon: <BarChartOutlined />, label: '运维监控' },
  ] },
]

const collections = [
  { name: 'traffic_video_events', modality: '视频 / 图像', records: '2,481,903', dimension: 1024, index: 'IVF_PQ', status: 'Ready', updated: '2026-12-17 15:32' },
  { name: 'industrial_audio', modality: '音频', records: '864,210', dimension: 768, index: 'HNSW', status: 'Ready', updated: '2026-12-17 14:08' },
  { name: 'document_assets', modality: '文本 / 图像', records: '126,804', dimension: 1024, index: 'IVF_FLAT', status: 'Building', updated: '2026-12-17 13:46' },
]
const indexRows = [
  { key: '1', name: 'traffic_video_events_vector', collection: 'traffic_video_events', type: '向量索引 · IVF_PQ', metric: 'Cosine', status: 'Ready', progress: 100 },
  { key: '2', name: 'industrial_audio_hnsw', collection: 'industrial_audio', type: '向量索引 · HNSW', metric: 'L2', status: 'Ready', progress: 100 },
  { key: '3', name: 'document_assets_fts', collection: 'document_assets', type: '全文索引', metric: 'BM25', status: 'Building', progress: 62 },
]
const trendOption = {
  tooltip: { trigger: 'axis' },
  legend: { data: ['检索请求', '写入请求'], bottom: 0, textStyle: { color: '#7b8497' } },
  grid: { left: 12, right: 16, top: 18, bottom: 42, containLabel: true },
  xAxis: { type: 'category', boundaryGap: false, data: ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00'], axisLine: { lineStyle: { color: '#e8ebf2' } }, axisLabel: { color: '#8b93a5' } },
  yAxis: { type: 'value', splitLine: { lineStyle: { color: '#eef0f5' } }, axisLabel: { color: '#8b93a5' } },
  series: [
    { name: '检索请求', type: 'line', smooth: true, symbol: 'none', data: [120, 180, 160, 240, 210, 310, 280, 360], lineStyle: { width: 3, color: '#315efb' }, areaStyle: { color: 'rgba(49,94,251,.08)' } },
    { name: '写入请求', type: 'line', smooth: true, symbol: 'none', data: [42, 56, 48, 72, 65, 88, 76, 104], lineStyle: { width: 2, color: '#18a87a' } },
  ],
}

function PageHeading({ title, subtitle, extra }: { title: string; subtitle: string; extra?: React.ReactNode }) {
  return <div className="page-heading"><div><Title level={3}>{title}</Title><Text type="secondary">{subtitle}</Text></div>{extra}</div>
}

function Overview() {
  return <>
    <PageHeading title="平台总览" subtitle="多模态检索引擎运行状态与资源概况" extra={<Tag color="blue">演示数据</Tag>} />
    <Row gutter={[16, 16]}>
      {[['数据集总数', '28', '+3 本周', <DatabaseOutlined />], ['向量记录数', '348.6 万', '+12.8%', <FolderOpenOutlined />], ['索引数量', '46', '42 个可用', <DeploymentUnitOutlined />], ['检索 P95', '38 ms', '目标 < 100 ms', <ThunderboltOutlined />]].map(([label, value, note, icon]) =>
        <Col xs={24} sm={12} xl={6} key={String(label)}><Card className="metric-card"><div className="metric-top"><Text type="secondary">{label}</Text><span className="metric-icon">{icon}</span></div><Statistic value={String(value)} /><Text type="secondary" className="metric-note">{note}</Text></Card></Col>)}
    </Row>
    <Row gutter={[16, 16]} className="section-row">
      <Col xs={24} xl={16}><Card title="服务请求趋势" extra={<Select size="small" defaultValue="today" options={[{value:'today',label:'今天'},{value:'7d',label:'近 7 天'}]} />}><ReactECharts option={trendOption} style={{ height: 300 }} /></Card></Col>
      <Col xs={24} xl={8}><Card title="资源使用概况" className="resource-card">
        <div className="resource-line"><div><Text>向量存储</Text><Text strong> 2.4 TB / 5 TB</Text></div><Progress percent={48} showInfo={false} /></div>
        <div className="resource-line"><div><Text>对象存储</Text><Text strong> 6.8 TB / 10 TB</Text></div><Progress percent={68} showInfo={false} strokeColor="#18a87a" /></div>
        <div className="resource-line"><div><Text>索引构建队列</Text><Text strong> 3 / 20</Text></div><Progress percent={15} showInfo={false} strokeColor="#e6a23c" /></div>
        <Divider />
        <Space direction="vertical" size={12}><Badge status="success" text="检索服务运行正常" /><Badge status="processing" text="1 个索引正在构建" /><Badge status="default" text="最近一次备份：待配置" /></Space>
      </Card></Col>
    </Row>
    <Card title="数据集概览" className="section-row" extra={<Button type="link" onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: 'datasets' }))}>查看全部</Button>}>
      <CollectionTable />
    </Card>
  </>
}

function CollectionTable() {
  const columns: TableProps<typeof collections[number]>['columns'] = [
    { title: '数据集名称', dataIndex: 'name', render: (v: string) => <Text strong>{v}</Text> },
    { title: '模态', dataIndex: 'modality' },
    { title: '记录数', dataIndex: 'records' },
    { title: '向量维度', dataIndex: 'dimension' },
    { title: '索引类型', dataIndex: 'index' },
    { title: '状态', dataIndex: 'status', render: (v: string) => <Tag color={v === 'Ready' ? 'success' : 'processing'}>{v === 'Ready' ? '可用' : '构建中'}</Tag> },
  ]
  return <Table rowKey="name" size="middle" pagination={false} columns={columns} dataSource={collections} scroll={{ x: 760 }} />
}

function Datasets() {
  return <><PageHeading title="数据集管理" subtitle="管理 Collection、Schema、数据规模及多模态样本" extra={<Button type="primary" icon={<DatabaseOutlined />} onClick={() => message.info('Collection 创建接口将在后续版本接入')}>创建数据集</Button>} />
    <Alert type="info" showIcon message="当前页面展示控制台交互原型数据，尚未连接真实数据集 API。" className="demo-alert" />
    <Card><CollectionTable /></Card>
  </>
}

function Indexes() {
  const columns = [
    { title: '索引名称', dataIndex: 'name', render: (v: string) => <Text strong>{v}</Text> },
    { title: '所属数据集', dataIndex: 'collection' },
    { title: '索引类型', dataIndex: 'type' },
    { title: '距离 / 排序', dataIndex: 'metric' },
    { title: '构建进度', dataIndex: 'progress', render: (v: number) => <Progress percent={v} size="small" /> },
    { title: '状态', dataIndex: 'status', render: (v: string) => <Tag color={v === 'Ready' ? 'success' : 'processing'}>{v === 'Ready' ? '可用' : '构建中'}</Tag> },
    { title: '操作', render: () => <Button type="link" onClick={() => message.info('索引操作 API 尚未接入')}>管理</Button> },
  ]
  return <><PageHeading title="索引管理" subtitle="查看向量索引、全文索引及构建状态" extra={<Button type="primary" onClick={() => message.info('索引创建流程将在后续版本接入')}>创建索引</Button>} /><Alert type="info" showIcon message="索引列表为演示数据；索引构建、重建和删除能力尚未接通后端。" className="demo-alert" /><Card><Table rowKey="key" columns={columns} dataSource={indexRows} scroll={{ x: 900 }} /></Card></>
}

function Playground() {
  const [mode, setMode] = useState('text')
  const [strategy, setStrategy] = useState('hybrid')
  const [query, setQuery] = useState('夜间道路上出现的挖掘机施工')
  const [searched, setSearched] = useState(false)
  const modes = [{value:'text',label:'文本检索'},{value:'image',label:'以图搜图'},{value:'video',label:'视频片段'},{value:'audio',label:'音频检索'}]
  const resultCards = [
    { id: 'asset-000183', title: '道路施工片段_00183.mp4', desc: '夜间道路右侧，一台挖掘机正在进行路面开挖作业。', score: '0.943', type: '视频', time: '00:01:24 - 00:01:39' },
    { id: 'asset-000527', title: '施工现场抓拍_00527.jpg', desc: '城市道路施工区域，挖掘机与施工围挡同时出现。', score: '0.912', type: '图像', time: '—' },
    { id: 'asset-001029', title: '夜间工程机械作业_01029.mp4', desc: '低照度环境下工程机械进行土方作业。', score: '0.887', type: '视频', time: '00:03:10 - 00:03:22' },
  ]
  return <><PageHeading title="检索实验室" subtitle="交互式验证跨模态检索、混合召回与排序效果" extra={<Tag color="processing">Playground</Tag>} />
    <Row gutter={[16, 16]}>
      <Col xs={24} xl={8}><Card title="检索配置" className="play-config">
        <Text type="secondary">查询模态</Text><Select value={mode} onChange={setMode} options={modes} style={{width:'100%', marginTop:8, marginBottom:18}} />
        <Text type="secondary">检索策略</Text><Select value={strategy} onChange={setStrategy} style={{width:'100%', marginTop:8, marginBottom:18}} options={[{value:'vector',label:'纯向量检索'},{value:'keyword',label:'全文关键词检索'},{value:'hybrid',label:'混合检索（向量 + 全文）'}]} />
        <Text type="secondary">目标数据集</Text><Select defaultValue="traffic_video_events" style={{width:'100%', marginTop:8, marginBottom:18}} options={collections.map(c=>({value:c.name,label:c.name}))} />
        <Text type="secondary">召回数量 Top K</Text><Select defaultValue={10} style={{width:'100%', marginTop:8, marginBottom:18}} options={[5,10,20,50].map(v=>({value:v,label:String(v)}))} />
        <Text type="secondary">相似度阈值</Text><Select defaultValue="0.75" style={{width:'100%', marginTop:8, marginBottom:22}} options={['0.60','0.70','0.75','0.80','0.90'].map(v=>({value:v,label:v}))} />
        <Button type="primary" block icon={<SearchOutlined />} onClick={() => setSearched(true)}>执行检索</Button>
      </Card></Col>
      <Col xs={24} xl={16}><Card title="查询输入">
        {mode === 'image' ? <Upload.Dragger multiple={false} beforeUpload={() => { message.info('文件上传 API 将在后续版本接入'); return false }} showUploadList={false}><p className="ant-upload-drag-icon"><CloudUploadOutlined /></p><p>上传图片作为查询样本</p><p className="ant-upload-hint">支持 JPG、PNG、WEBP</p></Upload.Dragger> :
          <Input.TextArea value={query} onChange={e=>setQuery(e.target.value)} rows={4} placeholder="输入自然语言检索条件..." />}
        <div className="query-footer"><Text type="secondary">Embedding 模型：由数据集配置决定（当前为交互原型）</Text><Button type="link" icon={<ExperimentOutlined />} onClick={() => message.info('模型配置将在后续版本接入')}>模型配置</Button></div>
      </Card>
      <Card title="检索结果" className="results-card" extra={searched ? <Tag color="success">演示结果 · 3 条</Tag> : <Tag>等待检索</Tag>}>
        {!searched ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="输入查询条件并执行检索，查看召回结果" /> :
          <><Alert type="warning" showIcon message="以下为静态演示结果，不代表真实 LanceDB 检索结果。" className="demo-alert" />
          {resultCards.map((item, i)=><div className="result-item" key={item.id}><div className="result-thumb">{item.type === '视频' ? 'VIDEO' : 'IMAGE'}</div><div className="result-info"><Text strong>{item.title}</Text><Paragraph type="secondary" ellipsis={{rows:2}}>{item.desc}</Paragraph><Space><Tag>{item.type}</Tag><Text type="secondary">{item.time}</Text></Space></div><div className="result-score"><Text type="secondary">相似度</Text><Title level={4} style={{color:'#315efb',margin:0}}>{item.score}</Title><Text type="secondary">#{i+1}</Text></div></div>)}</>}
      </Card></Col>
    </Row>
  </>
}

function Ingestion() {
  return <><PageHeading title="数据接入" subtitle="导入多模态数据、配置数据源与跟踪处理任务" extra={<Button type="primary" icon={<CloudUploadOutlined />} onClick={() => message.info('批量导入任务 API 将在后续版本接入')}>新建导入任务</Button>} />
    <Row gutter={[16,16]}><Col xs={24} md={8}><Card><Statistic title="待处理任务" value={3} /></Card></Col><Col xs={24} md={8}><Card><Statistic title="处理中" value={1} /></Card></Col><Col xs={24} md={8}><Card><Statistic title="今日完成" value={28} /></Card></Col></Row>
    <Card className="section-row" title="支持的数据接入方式"><Row gutter={[16,16]}>{[['文件批量导入','图片、音频、视频、文本及 JSONL',<CloudUploadOutlined />],['对象存储','S3、OBS、MinIO 等兼容存储',<DatabaseOutlined />],['API / SDK','通过 REST API 或 Python SDK 写入',<CodeOutlined />]].map(([t,d,ic])=><Col xs={24} md={8} key={String(t)}><div className="ingest-option"><div className="metric-icon">{ic}</div><Title level={5}>{t}</Title><Text type="secondary">{d}</Text><Button type="link" onClick={()=>message.info('该接入方式将在后续版本实现')}>配置接入</Button></div></Col>)}</Row></Card>
  </>
}

function GenericAdmin({ page }: { page: 'apis' | 'tenants' | 'monitoring' }) {
  const config = {
    apis: { title:'服务与 API', subtitle:'管理服务端点、访问凭证及调用情况', icon:<ApiOutlined />, stats:[['服务端点','2'],['有效 API Key','0'],['今日调用','—']] },
    tenants: { title:'租户与权限', subtitle:'管理租户、工作空间、项目与访问控制', icon:<ShieldCheckOutlined />, stats:[['租户','1'],['工作空间','1'],['成员','1']] },
    monitoring: { title:'运维监控', subtitle:'服务健康、请求性能、任务状态与运行日志', icon:<BarChartOutlined />, stats:[['服务状态','正常'],['P95 延迟','—'],['异常请求','—']] },
  }[page]
  return <><PageHeading title={config.title} subtitle={config.subtitle} extra={<Tag color="warning">规划中</Tag>} /><Alert type="info" showIcon message="该模块已纳入控制台导航，当前提供页面框架；真实管理接口与权限模型将在后续阶段实现。" className="demo-alert" /><Row gutter={[16,16]}>{config.stats.map(([label,value])=><Col xs={24} md={8} key={label}><Card><Statistic title={label} value={value} /></Card></Col>)}</Row><Card className="section-row"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无可展示的真实数据" /></Card></>
}

export default function App() {
  const [page, setPage] = useState<PageKey>('overview')
  const [collapsed, setCollapsed] = useState(false)
  const title = useMemo(() => ({ overview:'总览', datasets:'数据集管理', indexes:'索引管理', playground:'检索实验室', ingestion:'数据接入', apis:'服务与 API', tenants:'租户与权限', monitoring:'运维监控' })[page], [page])
  const renderPage = () => {
    switch(page) {
      case 'overview': return <Overview />
      case 'datasets': return <Datasets />
      case 'indexes': return <Indexes />
      case 'playground': return <Playground />
      case 'ingestion': return <Ingestion />
      case 'apis': case 'tenants': case 'monitoring': return <GenericAdmin page={page} />
    }
  }
  return <Layout className="app-shell">
    <Sider trigger={null} collapsible collapsed={collapsed} width={248} className="side-nav">
      <div className="brand"><div className="brand-mark"><SearchOutlined /></div>{!collapsed && <div><div className="brand-name">MRE Console</div><div className="brand-caption">MULTIMODAL RETRIEVAL</div></div>}</div>
      <Menu theme="light" mode="inline" selectedKeys={[page]} items={menuItems} onClick={({key})=>setPage(key as PageKey)} className="main-menu" />
      {!collapsed && <div className="sider-bottom"><div className="engine-status"><Badge status="success" /><span>引擎服务状态正常</span></div><Text type="secondary">版本 0.1.0 · Preview</Text></div>}
    </Sider>
    <Layout>
      <Header className="top-header"><Space><Button type="text" icon={collapsed?<MenuUnfoldOutlined/>:<MenuFoldOutlined/>} onClick={()=>setCollapsed(!collapsed)} /><Text type="secondary">控制台</Text><Text type="secondary">/</Text><Text strong>{title}</Text></Space><Space><Tag color="blue">开发环境</Tag><Avatar size="small" style={{background:'#e8edff',color:'#315efb'}}>A</Avatar><Text>Admin</Text><Button type="text" icon={<SettingOutlined />} /></Space></Header>
      <Content className="main-content">{renderPage()}<div className="footer-note">Multimodal Retrieval Engine · Built with LanceDB & FastAPI</div></Content>
    </Layout>
  </Layout>
}
