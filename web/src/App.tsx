import Assets from './Assets'
import DatasetRegistry from './DatasetRegistry'
import { useEffect, useMemo, useState } from 'react'
import {
  AppstoreOutlined, ApiOutlined, BarChartOutlined, CloudUploadOutlined,
  DatabaseOutlined, DeploymentUnitOutlined, FileSearchOutlined,
  MenuFoldOutlined, MenuUnfoldOutlined,
  SearchOutlined, SettingOutlined, TeamOutlined,
  PlusOutlined, MoreOutlined, EditOutlined,
  EnvironmentOutlined, FileImageOutlined, AudioOutlined, VideoCameraOutlined,
  TableOutlined, DownloadOutlined,
} from '@ant-design/icons'
import {
  Alert, Avatar, Badge, Button, Card, Checkbox, Col, Descriptions, Divider,
  Drawer, Dropdown, Empty, Form, Input, InputNumber, Layout, Menu, Modal,
  Progress, Row, Select, Space, Spin, Statistic, Switch, Table, Tabs, Tag,
  Typography, Upload, message,
} from 'antd'
import type { MenuProps, TableProps } from 'antd'
import ReactECharts from 'echarts-for-react'

const { Header, Sider, Content } = Layout
const { Title, Text, Paragraph } = Typography

type PageKey = 'assets' | 'overview' | 'projects' | 'datasets' | 'templates' | 'ingestion' | 'tasks' | 'indexes' | 'playground' | 'history' | 'models' | 'apis' | 'tenants' | 'monitoring'
type Dataset = { key: string; name: string; scene: string; modality: string[]; records: string; size: string; partitions: number; tables: number; creator: string; owner: string; updated: string; status: string; version: string }
const datasets: Dataset[] = [
  { key:'ds-001', name:'outdoor_travel', scene:'户外旅行', modality:['图片','视频','文本'], records:'128.6 万', size:'2.8 TB', partitions:36, tables:5, creator:'张三', owner:'李四', updated:'2026-12-18 09:32', status:'可用', version:'V1.3' },
  { key:'ds-002', name:'traffic_video_events', scene:'交通视频分析', modality:['视频','图片'], records:'248.2 万', size:'6.4 TB', partitions:48, tables:4, creator:'王五', owner:'赵六', updated:'2026-12-17 15:32', status:'可用', version:'V2.1' },
  { key:'ds-003', name:'industrial_audio', scene:'工业音频质检', modality:['音频','文本'], records:'86.4 万', size:'860 GB', partitions:12, tables:3, creator:'李四', owner:'李四', updated:'2026-12-17 14:08', status:'导入中', version:'V1.0' },
  { key:'ds-004', name:'document_assets', scene:'文档图文解析', modality:['文本','图片'], records:'12.6 万', size:'320 GB', partitions:8, tables:3, creator:'陈晨', owner:'张三', updated:'2026-12-16 13:46', status:'待处理', version:'V1.0' },
]
const tables = [
  { key:'1', name:'media_assets', desc:'原始媒体资产主表', rows:'128.6 万', modality:'图片 / 视频', schema:'V1.3', storage:'2.1 TB' },
  { key:'2', name:'video_segments', desc:'视频切片与时间范围', rows:'42.8 万', modality:'视频片段', schema:'V1.2', storage:'460 GB' },
  { key:'3', name:'text_descriptions', desc:'文本描述与内容摘要', rows:'96.2 万', modality:'文本', schema:'V1.0', storage:'120 GB' },
  { key:'4', name:'locations', desc:'地区与地理位置实体', rows:'3,620', modality:'结构化', schema:'V1.0', storage:'1.2 GB' },
  { key:'5', name:'asset_relations', desc:'媒体资产关联关系', rows:'18.4 万', modality:'关系', schema:'V1.0', storage:'8.6 GB' },
]
const templateData = [
  { key:'outdoor', name:'户外旅行数据模板', scene:'户外旅行', desc:'适用于旅行图片、视频、游记及地点素材。', modalities:['图片','视频','文本'], fields:7, scope:'项目模板', icon:<EnvironmentOutlined /> },
  { key:'traffic', name:'交通视频数据模板', scene:'交通视频分析', desc:'适用于道路监控、车辆事件及视频片段。', modalities:['视频','图片'], fields:8, scope:'行业模板', icon:<VideoCameraOutlined /> },
  { key:'industrial', name:'工业音频数据模板', scene:'工业音频质检', desc:'适用于设备声音、音频质检及语音转写。', modalities:['音频','文本'], fields:6, scope:'行业模板', icon:<AudioOutlined /> },
  { key:'generic', name:'通用多模态模板', scene:'通用', desc:'只包含平台公共字段，可按需扩展业务字段。', modalities:['图片','视频','音频','文本'], fields:4, scope:'系统模板', icon:<FileImageOutlined /> },
]
const trendOption = {
  tooltip:{trigger:'axis'}, legend:{data:['检索请求','写入请求'],bottom:0,textStyle:{color:'#7b8497'}},
  grid:{left:12,right:16,top:18,bottom:42,containLabel:true},
  xAxis:{type:'category',boundaryGap:false,data:['09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00'],axisLine:{lineStyle:{color:'#e8ebf2'}},axisLabel:{color:'#8b93a5'}},
  yAxis:{type:'value',splitLine:{lineStyle:{color:'#eef0f5'}},axisLabel:{color:'#8b93a5'}},
  series:[
    {name:'检索请求',type:'line',smooth:true,symbol:'none',data:[120,180,160,240,210,310,280,360],lineStyle:{width:3,color:'#315efb'},areaStyle:{color:'rgba(49,94,251,.08)'}},
    {name:'写入请求',type:'line',smooth:true,symbol:'none',data:[42,56,48,72,65,88,76,104],lineStyle:{width:2,color:'#18a87a'}},
  ],
}
const menuItems: MenuProps['items'] = [
  {key:'assets',icon:<FileImageOutlined/>,label:'图片工作台'},
  {key:'overview',icon:<AppstoreOutlined/>,label:'平台总览'},
  {key:'projects',icon:<TeamOutlined/>,label:'项目管理'},
  {type:'group',label:'数据资产',children:[
    {key:'datasets',icon:<DatabaseOutlined/>,label:'数据集管理'},
    {key:'templates',icon:<TableOutlined/>,label:'导入模板'},
    {key:'ingestion',icon:<CloudUploadOutlined/>,label:'导入任务'},
    {key:'tasks',icon:<FileSearchOutlined/>,label:'任务中心'},
  ]},
  {type:'group',label:'检索服务',children:[
    {key:'indexes',icon:<DeploymentUnitOutlined/>,label:'索引管理'},
    {key:'playground',icon:<FileSearchOutlined/>,label:'检索实验室'},
    {key:'history',icon:<BarChartOutlined/>,label:'检索历史'},
    {key:'models',icon:<DeploymentUnitOutlined/>,label:'模型目录'},
  ]},
  {type:'group',label:'平台管理',children:[
    {key:'apis',icon:<ApiOutlined/>,label:'服务与 API'},
    {key:'tenants',icon:<TeamOutlined/>,label:'租户与权限'},
    {key:'monitoring',icon:<BarChartOutlined/>,label:'运维监控'},
  ]},
]
function Heading({title,sub,extra}:{title:string;sub:string;extra?:React.ReactNode}) {
  return <div className="page-heading"><div><Title level={3}>{title}</Title><Text type="secondary">{sub}</Text></div>{extra}</div>
}
function StateTag({status}:{status:string}) {
  const color=status==='可用'?'success':status==='导入中'?'processing':status==='异常'?'error':'default'
  return <Tag color={color}>{status}</Tag>
}
function DatasetDetail({dataset,onBack}:{dataset:Dataset;onBack:()=>void}) {
  const [active,setActive]=useState('overview')
  const [memberOpen,setMemberOpen]=useState(false)
  const schemaRows=[
    {key:'1',field:'asset_id',type:'string',required:'是',desc:'资产唯一标识',kind:'系统字段'},
    {key:'2',field:'region',type:'string',required:'是',desc:'地区，例如云南、四川',kind:'业务字段'},
    {key:'3',field:'season',type:'enum',required:'是',desc:'春、夏、秋、冬',kind:'业务字段'},
    {key:'4',field:'weather',type:'enum',required:'否',desc:'晴、阴、雨、雪',kind:'业务字段'},
    {key:'5',field:'modality',type:'enum',required:'是',desc:'image / video / text',kind:'系统字段'},
    {key:'6',field:'embedding',type:'vector[1024]',required:'否',desc:'图文语义向量',kind:'技术字段'},
  ]
  const permissionRows=[
    {key:'1',member:'张三',type:'用户',role:'Owner',scope:'数据集',source:'创建者'},
    {key:'2',member:'李四',type:'用户',role:'Editor',scope:'数据集',source:'直接授权'},
    {key:'3',member:'旅行算法组',type:'用户组',role:'Searcher',scope:'数据集',source:'项目继承'},
    {key:'4',member:'travel-search-api',type:'服务账号',role:'Searcher',scope:'数据集',source:'直接授权'},
  ]
  const tabItems=[
    {key:'overview',label:'概览',children:<>
      <Row gutter={[12,12]}>{[['记录数','128.6 万'],['存储容量','2.8 TB'],['逻辑分区','36'],['关联数据表','5']].map(([k,v])=><Col xs={12} md={6} key={k}><Card size="small"><Text type="secondary">{k}</Text><Title level={4} style={{margin:'8px 0 0'}}>{v}</Title></Card></Col>)}</Row>
      <Card title="基本信息" className="section-row" extra={<Button type="link" icon={<EditOutlined/>}>编辑信息</Button>}>
        <Descriptions column={{xs:1,sm:2,md:3}} size="small">
          <Descriptions.Item label="数据集 ID">{dataset.key}</Descriptions.Item><Descriptions.Item label="业务场景">{dataset.scene}</Descriptions.Item><Descriptions.Item label="当前版本">{dataset.version}</Descriptions.Item>
          <Descriptions.Item label="创建人">{dataset.creator}</Descriptions.Item><Descriptions.Item label="负责人">{dataset.owner}</Descriptions.Item><Descriptions.Item label="最近更新">{dataset.updated}</Descriptions.Item>
          <Descriptions.Item label="所属项目">Travel Intelligence</Descriptions.Item><Descriptions.Item label="数据来源">OBS / 批量导入</Descriptions.Item><Descriptions.Item label="状态"><StateTag status={dataset.status}/></Descriptions.Item>
          <Descriptions.Item label="数据模态">{dataset.modality.join(' / ')}</Descriptions.Item><Descriptions.Item label="可见范围">项目成员及授权用户</Descriptions.Item><Descriptions.Item label="标签">户外、旅行、多模态</Descriptions.Item>
        </Descriptions>
      </Card>
      <Card title="数据组成" className="section-row"><Table size="small" pagination={false} rowKey="key" dataSource={tables.slice(0,3)} columns={[{title:'数据表',dataIndex:'name'},{title:'说明',dataIndex:'desc'},{title:'记录数',dataIndex:'rows'},{title:'模态',dataIndex:'modality'}]}/></Card>
      <Card title="数据质量概况" className="section-row"><Row gutter={20}>{[['完整性',98],['准确性',96],['唯一性',99],['一致性',94]].map(([k,v])=><Col xs={12} md={6} key={String(k)}><Text type="secondary">{k}</Text><Progress percent={Number(v)} /></Col>)}</Row><Text type="secondary">示例指标；正式版本由质量评估任务计算产生。</Text></Card>
    </>},
    {key:'tables',label:'数据表',children:<Card title="数据表清单" extra={<Button type="primary" icon={<PlusOutlined/>}>关联数据表</Button>}><Table rowKey="key" dataSource={tables} columns={[{title:'表名称',dataIndex:'name',render:v=><Text strong>{v}</Text>},{title:'说明',dataIndex:'desc'},{title:'记录数',dataIndex:'rows'},{title:'数据类型',dataIndex:'modality'},{title:'Schema 版本',dataIndex:'schema'},{title:'存储量',dataIndex:'storage'},{title:'操作',render:()=> <Button type="link">查看</Button>}]} /></Card>},
    {key:'partitions',label:'数据分区',children:<Card title="逻辑分区" extra={<Button>分区策略</Button>}><Alert type="info" showIcon message="这里展示业务逻辑分区。Lance Fragment 和 IVF 索引内部聚类分区分别在存储信息和索引详情中查看。" className="demo-alert"/><Table rowKey="key" dataSource={[{key:'1',partition:'region=云南/season=秋季',rows:'42.6 万',size:'920 GB',updated:'2026-12-18'},{key:'2',partition:'region=四川/season=夏季',rows:'36.8 万',size:'760 GB',updated:'2026-12-17'},{key:'3',partition:'region=贵州/season=春季',rows:'28.4 万',size:'610 GB',updated:'2026-12-16'},{key:'4',partition:'region=西藏/season=秋季',rows:'20.8 万',size:'510 GB',updated:'2026-12-15'}]} columns={[{title:'分区路径',dataIndex:'partition'},{title:'记录数',dataIndex:'rows'},{title:'存储量',dataIndex:'size'},{title:'最近更新',dataIndex:'updated'},{title:'操作',render:()=> <Button type="link">查看样本</Button>}]} /></Card>},
    {key:'schema',label:'Schema',children:<Card title="Schema 定义" extra={<Space><Tag color="blue">V1.3</Tag><Button>查看变更</Button><Button type="primary">编辑 Schema</Button></Space>}><Table rowKey="key" dataSource={schemaRows} columns={[{title:'字段名',dataIndex:'field',render:v=><Text code>{v}</Text>},{title:'数据类型',dataIndex:'type'},{title:'必填',dataIndex:'required'},{title:'字段说明',dataIndex:'desc'},{title:'字段类别',dataIndex:'kind',render:v=><Tag>{v}</Tag>}]} /></Card>},
    {key:'samples',label:'数据样本',children:<Card title="多模态样本预览" extra={<Space><Select defaultValue="全部模态" options={['全部模态','图片','视频','文本'].map(v=>({value:v,label:v}))}/><Input.Search placeholder="搜索样本 ID / 标签" style={{width:220}}/></Space>}><Row gutter={[12,12]}>{['山地徒步路线','秋季湖泊风景','露营营地','森林步道','雪山风光','户外骑行'].map((v,i)=><Col xs={12} md={8} xl={4} key={v}><div className="sample-tile"><div className="sample-placeholder"><FileImageOutlined/></div><Text strong>{v}</Text><Text type="secondary">asset_{String(i+1).padStart(4,'0')} · 图片</Text></div></Col>)}</Row></Card>},
    {key:'quality',label:'质量评估',children:<Card title="质量评估报告" extra={<Button type="primary">发起评估</Button>}><Alert type="info" showIcon message="展示最近一次质量评估结果；正式版应支持规则配置、评估任务、历史趋势和问题样本定位。" className="demo-alert"/><Row gutter={16}>{[['完整性',98],['准确性',96],['唯一性',99],['一致性',94],['空值率',2]].map(([k,v])=><Col xs={12} md={4} key={String(k)}><Statistic title={String(k)} value={Number(v)} suffix="%"/></Col>)}</Row></Card>},
    {key:'versions',label:'版本管理',children:<Card title="数据集版本" extra={<Button type="primary">创建版本快照</Button>}><Table rowKey="key" dataSource={[{key:'1',version:'V1.3',desc:'新增四川地区秋季旅行素材',time:'2026-12-18 09:32',creator:'李四',status:'当前版本'},{key:'2',version:'V1.2',desc:'更新视频片段与文本描述',time:'2026-12-12 16:20',creator:'张三',status:'历史版本'},{key:'3',version:'V1.0',desc:'首次发布',time:'2026-12-01 10:00',creator:'张三',status:'历史版本'}]} columns={[{title:'版本',dataIndex:'version'},{title:'变更说明',dataIndex:'desc'},{title:'创建时间',dataIndex:'time'},{title:'创建人',dataIndex:'creator'},{title:'状态',dataIndex:'status',render:v=><Tag color={v==='当前版本'?'success':'default'}>{v}</Tag>},{title:'操作',render:()=> <Button type="link">查看快照</Button>}]} /></Card>},
    {key:'permissions',label:'权限管理',children:<Card title="数据集成员与授权" extra={<Button type="primary" icon={<PlusOutlined/>} onClick={()=>setMemberOpen(true)}>添加成员</Button>}><Alert type="info" showIcon message="权限遵循 Tenant → Workspace → Project → Dataset 的继承关系；可在数据集上追加授权。检索权限与原始文件下载权限应分别控制。" className="demo-alert"/><Table rowKey="key" dataSource={permissionRows} columns={[{title:'成员 / 主体',dataIndex:'member',render:v=><Text strong>{v}</Text>},{title:'主体类型',dataIndex:'type'},{title:'角色',dataIndex:'role',render:v=><Tag color={v==='Owner'?'blue':v==='Searcher'?'purple':'default'}>{v}</Tag>},{title:'授权范围',dataIndex:'scope'},{title:'授权来源',dataIndex:'source'},{title:'操作',render:()=> <Button type="link">调整权限</Button>}]} /></Card>},
    {key:'audit',label:'操作记录',children:<Card title="数据集操作记录"><Table rowKey="key" dataSource={[{key:'1',action:'导入数据',operator:'李四',time:'2026-12-18 09:32',result:'成功'},{key:'2',action:'更新 Schema',operator:'张三',time:'2026-12-17 16:20',result:'成功'},{key:'3',action:'授权成员',operator:'张三',time:'2026-12-16 11:08',result:'成功'}]} columns={[{title:'操作',dataIndex:'action'},{title:'操作人',dataIndex:'operator'},{title:'时间',dataIndex:'time'},{title:'结果',dataIndex:'result',render:v=><Tag color="success">{v}</Tag>}]} /></Card>},
  ]
  return <><div className="detail-back"><Button type="link" onClick={onBack}>‹ 返回数据集列表</Button></div><div className="dataset-detail-head"><div><Space wrap><Title level={3} style={{margin:0}}>{dataset.name}</Title><StateTag status={dataset.status}/><Tag color="blue">{dataset.version}</Tag></Space><Text type="secondary">{dataset.key} · {dataset.scene} · Travel Intelligence</Text><div className="tag-row">{dataset.modality.map(m=><Tag key={m}>{m}</Tag>)}</div></div><Space><Button icon={<DownloadOutlined/>}>导出元数据</Button><Button>编辑数据集</Button><Dropdown menu={{items:[{key:'freeze',label:'冻结数据集'},{key:'archive',label:'归档'},{key:'delete',label:'删除数据集',danger:true}]}}><Button icon={<MoreOutlined/>}/></Dropdown></Space></div><Tabs activeKey={active} onChange={setActive} items={tabItems}/><Modal title="添加数据集成员" open={memberOpen} onCancel={()=>setMemberOpen(false)} onOk={()=>{setMemberOpen(false);message.success('已提交授权（原型）')}}><Form layout="vertical"><Form.Item label="用户 / 用户组 / 服务账号"><Select showSearch placeholder="选择成员" options={['王五','数据标注组','travel-search-api'].map(v=>({value:v,label:v}))}/></Form.Item><Form.Item label="角色"><Select defaultValue="Viewer" options={['Owner','Admin','Editor','Viewer','Searcher'].map(v=>({value:v,label:v}))}/></Form.Item><Form.Item label="数据访问范围"><Checkbox defaultChecked>允许检索</Checkbox> <Checkbox>允许下载原始文件</Checkbox></Form.Item></Form></Modal></>
}
function DatasetList({onOpen}:{onOpen:(d:Dataset)=>void}) {
 const cols:TableProps<Dataset>['columns']=[
  {title:'数据集名称',dataIndex:'name',fixed:'left',width:190,render:(v:string,r:Dataset)=><a onClick={()=>onOpen(r)}><Text strong>{v}</Text></a>},
  {title:'业务场景',dataIndex:'scene',width:130},
  {title:'模态',dataIndex:'modality',width:140,render:(v:string[])=>v.map(x=><Tag key={x}>{x}</Tag>)},
  {title:'记录数',dataIndex:'records',width:100},{title:'容量',dataIndex:'size',width:100},
  {title:'分区数',dataIndex:'partitions',width:85},{title:'数据表',dataIndex:'tables',width:80},
  {title:'创建人',dataIndex:'creator',width:90},{title:'负责人',dataIndex:'owner',width:90},
  {title:'更新时间',dataIndex:'updated',width:150},{title:'状态',dataIndex:'status',width:90,render:(v:string)=><StateTag status={v}/>},
  {title:'操作',fixed:'right',width:110,render:(_:unknown,r:Dataset)=><Space><Button type="link" onClick={()=>onOpen(r)}>详情</Button><Button type="text" icon={<MoreOutlined/>}/></Space>},
 ]
 return <Table rowKey="key" columns={cols} dataSource={datasets} scroll={{x:1400}}/>
}
function TemplatesPage({onImport}:{onImport:(key:string)=>void}) {
 return <><Heading title="导入模板" sub="通过模板复用业务字段、Schema 映射与多模态处理策略" extra={<Button type="primary" icon={<PlusOutlined/>}>新建模板</Button>}/><Alert type="info" showIcon message="模板定义外部数据如何映射到目标数据集 Schema；模板与 Dataset Schema 独立版本管理，模板可在多个数据集中复用。" className="demo-alert"/><Row gutter={[16,16]}>{templateData.map(t=><Col xs={24} md={12} xl={6} key={t.key}><Card className="template-card" actions={[<Button type="link" onClick={()=>onImport(t.key)}>使用模板</Button>,<Button type="link">查看配置</Button>]}><div className="template-icon">{t.icon}</div><Space><Title level={5} style={{margin:0}}>{t.name}</Title><Tag>{t.scope}</Tag></Space><Text type="secondary">{t.desc}</Text><Divider/><Space wrap>{t.modalities.map(m=><Tag key={m}>{m}</Tag>)}</Space><div className="template-meta"><Text type="secondary">{t.fields} 个业务字段</Text><Text type="secondary">{t.scene}</Text></div></Card></Col>)}</Row><Card title="模板设计原则" className="section-row"><Descriptions column={{xs:1,md:2}}><Descriptions.Item label="系统字段">asset_id、modality、created_at 等平台公共字段</Descriptions.Item><Descriptions.Item label="业务字段">region、season、weather 等场景自定义字段</Descriptions.Item><Descriptions.Item label="技术字段">embedding、model_version、frame_timestamp 等处理字段</Descriptions.Item><Descriptions.Item label="版本策略">模板发布新版本，不覆盖历史导入任务使用的模板版本</Descriptions.Item></Descriptions></Card></>
}
function ImportDrawer({open,template,onClose}:{open:boolean;template:string;onClose:()=>void}) {
 const [step,setStep]=useState(0)
 const [selectedTemplate,setSelectedTemplate]=useState(template)
 const selected=templateData.find(t=>t.key===selectedTemplate)||templateData[0]
 const [modality,setModality]=useState(selected.modalities[0])
 const fields=selected.key==='outdoor'?[['地区','region','选择地区',['云南','四川','贵州','西藏']],['季节','season','选择季节',['春季','夏季','秋季','冬季']],['天气','weather','选择天气',['晴天','阴天','雨天','雪天']],['景点类型','scenic_type','选择类型',['山地','湖泊','森林','海滨']],['活动类型','activity_type','选择活动',['徒步','露营','骑行','攀登']]]:selected.key==='traffic'?[['道路区域','road_region','输入道路区域'],['车辆类型','vehicle_type','选择车辆类型',['轿车','货车','客车','工程机械']],['事件类型','event_type','选择事件',['违停','拥堵','施工','事故']],['采集时间','capture_time','选择时间']]:selected.key==='industrial'?[['设备类型','device_type','输入设备类型'],['生产线','production_line','输入生产线'],['声音类型','sound_type','选择声音类型',['正常','异常摩擦','撞击','振动']],['采样率','sample_rate','选择采样率',['16kHz','44.1kHz','48kHz']]]:[['业务标签','tags','输入业务标签']]
 return <Drawer title="新建数据导入任务" width={600} open={open} onClose={onClose} extra={<Button type="primary" onClick={()=>{if(step<2)setStep(step+1);else{message.success('导入任务已创建（原型）');onClose();setStep(0)}}}>{step===2?'创建导入任务':'下一步'}</Button>}>
  <div className="wizard-steps"><div className={step>=0?'active':''}>1. 基本配置</div><div className={step>=1?'active':''}>2. 字段映射</div><div className={step>=2?'active':''}>3. 预览确认</div></div>
  {step===0&&<Form layout="vertical"><Form.Item label="目标数据集" required><Select defaultValue="outdoor_travel" options={datasets.map(d=>({value:d.name,label:d.name}))}/></Form.Item><Form.Item label="导入模板"><Select value={selectedTemplate} onChange={v=>{setSelectedTemplate(v);setModality((templateData.find(t=>t.key===v)||templateData[0]).modalities[0])}} options={templateData.map(t=>({value:t.key,label:t.name}))}/></Form.Item><Form.Item label="本次导入模态"><Select value={modality} onChange={setModality} options={selected.modalities.map(v=>({value:v,label:v}))}/></Form.Item><Form.Item label="数据来源"><Select defaultValue="upload" options={[{value:'upload',label:'本地文件上传'},{value:'obs',label:'OBS / S3 对象存储'},{value:'api',label:'API / SDK 写入'}]}/></Form.Item><Form.Item label="选择文件"><Upload.Dragger multiple beforeUpload={()=>false}><p><CloudUploadOutlined style={{fontSize:26}}/></p><p>点击或拖拽文件到此区域</p><p className="ant-upload-hint">支持媒体文件、CSV、JSONL 等</p></Upload.Dragger></Form.Item></Form>}
  {step===1&&<><Alert type="info" message="以下字段由所选业务模板动态生成；最终写入字段必须映射到目标 Dataset Schema。" showIcon/><Form layout="vertical" className="section-row">{fields.map(([label,name,placeholder,options])=><Form.Item key={String(name)} label={<span>{label} <Text type="secondary" code>{name}</Text></span>}><>{Array.isArray(options)?<Select placeholder={String(placeholder)} mode={name==='activity_type'?'multiple':undefined} options={options.map(v=>({value:v,label:v}))}/>:<Input placeholder={String(placeholder)}/>}</></Form.Item>)}<Divider/><Text strong>多模态处理策略</Text><Form.Item label="自动生成 Embedding"><Switch defaultChecked/></Form.Item><Form.Item label="启用图片 / 视频理解"><Switch/></Form.Item><Form.Item label="启用 OCR / ASR"><Switch/></Form.Item></Form></>}
  {step===2&&<><Alert type="success" message="字段映射校验通过（演示状态），请确认后创建导入任务。" showIcon/><Descriptions column={1} bordered size="small" className="section-row"><Descriptions.Item label="目标数据集">outdoor_travel</Descriptions.Item><Descriptions.Item label="模板版本">{selected.name} · V1.0</Descriptions.Item><Descriptions.Item label="数据模态">{modality}</Descriptions.Item><Descriptions.Item label="业务字段">{fields.map(x=>x[0]).join('、')}</Descriptions.Item><Descriptions.Item label="处理策略">Embedding 开启；多模态理解按配置执行</Descriptions.Item><Descriptions.Item label="写入目标">media_assets / 对应模态数据表</Descriptions.Item></Descriptions><Text type="secondary">正式实现还需提供文件解析预览、字段映射校验、重复数据检测、失败明细和断点续传。</Text></>}
 </Drawer>
}
function IngestionPage({onCreate}:{onCreate:()=>void}) {
 return <><Heading title="导入任务" sub="跟踪数据导入、字段校验、预处理和写入状态" extra={<Button type="primary" icon={<PlusOutlined/>} onClick={onCreate}>新建导入任务</Button>}/><Row gutter={12}>{[['待处理','3'],['处理中','1'],['已完成','28'],['失败','2']].map(([k,v])=><Col xs={12} md={6} key={k}><Card size="small"><Statistic title={k} value={v}/></Card></Col>)}</Row><Card className="section-row"><Table rowKey="key" dataSource={[{key:'1',name:'云南秋季旅行图片导入',template:'户外旅行模板 V1.0',dataset:'outdoor_travel',progress:100,status:'已完成',time:'2026-12-18 09:32'},{key:'2',name:'道路施工视频导入',template:'交通视频模板 V1.2',dataset:'traffic_video_events',progress:64,status:'处理中',time:'2026-12-18 09:10'},{key:'3',name:'设备声音批量导入',template:'工业音频模板 V1.0',dataset:'industrial_audio',progress:0,status:'待处理',time:'2026-12-18 08:52'}]} columns={[{title:'任务名称',dataIndex:'name',render:v=><Text strong>{v}</Text>},{title:'导入模板',dataIndex:'template'},{title:'目标数据集',dataIndex:'dataset'},{title:'进度',dataIndex:'progress',render:v=><Progress percent={v} size="small"/>},{title:'状态',dataIndex:'status',render:v=><Tag color={v==='已完成'?'success':v==='处理中'?'processing':'default'}>{v}</Tag>},{title:'创建时间',dataIndex:'time'},{title:'操作',render:()=> <Button type="link">查看详情</Button>}]} /></Card></>
}
function Overview() {
 const [data,setData]=useState<any>(null)
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState('')
 const load=()=>{setLoading(true);fetch('/api/v1/datasets/overview').then(async r=>{if(!r.ok)throw new Error('总览数据加载失败（'+r.status+'）');return r.json()}).then(setData).catch(e=>setError(e instanceof Error?e.message:String(e))).finally(()=>setLoading(false))}
 useEffect(()=>{load()},[])
 const fmt=(n:number)=>{if(!n)return '0 B';const units=['B','KB','MB','GB','TB'];const i=Math.min(Math.floor(Math.log(n)/Math.log(1024)),4);return (n/1024**i).toFixed(i>1?2:1)+' '+units[i]}
 return <><Heading title="平台总览" sub="基于真实 Catalog 与 LanceDB 数据统计平台资产概况" extra={<Button onClick={load} loading={loading}>刷新数据</Button>}/>
 {error&&<Alert type="error" showIcon message={error} className="demo-alert"/>}
 <Spin spinning={loading}>
 {data&&<>
 <Row gutter={[16,16]}>
  {[['数据集总数',data.dataset_count],['数据记录总数',data.record_count],['逻辑数据表',data.table_count],['原始数据容量',fmt(data.storage_bytes)]].map(([k,v])=><Col xs={12} xl={6} key={String(k)}><Card className="metric-card"><Text type="secondary">{k}</Text><Title level={3} style={{margin:'8px 0 0'}}>{typeof v==='number'?v.toLocaleString():v}</Title></Card></Col>)}
 </Row>
 <Row gutter={[16,16]} className="section-row">
  <Col xs={24} xl={12}><Card title="数据模态分布"><Table size="small" pagination={false} rowKey="modality" dataSource={Object.entries(data.modality_counts||{}).map(([modality,count])=>({modality,count}))} columns={[{title:'模态',dataIndex:'modality'},{title:'样本数',dataIndex:'count',align:'right'}]}/></Card></Col>
  <Col xs={24} xl={12}><Card title="数据资产说明"><Descriptions column={1} size="small"><Descriptions.Item label="业务场景数">{data.scene_count}</Descriptions.Item><Descriptions.Item label="统计范围">当前已登记 Dataset 对应的 LanceDB 图片表</Descriptions.Item><Descriptions.Item label="容量口径">原始图片字节数，不含索引和存储副本</Descriptions.Item><Descriptions.Item label="服务性能">尚未接入请求埋点，暂无 P95 / QPS 真实指标</Descriptions.Item></Descriptions></Card></Col>
 </Row>
 <Card title="最近更新的数据集" className="section-row"><Table size="small" rowKey="id" pagination={false} dataSource={data.recent_datasets||[]} columns={[{title:'数据集',dataIndex:'name',render:v=><Text strong>{v}</Text>},{title:'项目',dataIndex:'project'},{title:'样本数',dataIndex:'count',align:'right'},{title:'场景数',dataIndex:'partition_count',align:'right'},{title:'容量',dataIndex:'storage_bytes',render:v=>fmt(v||0)},{title:'创建时间',dataIndex:'created'}]}/></Card>
 {data.metrics_available===false&&<Alert className="section-row" type="info" showIcon message={data.metrics_note||'服务请求指标尚未接入。当前不展示模拟请求趋势或虚构的 P95。'}/>}
 </>}
 {!data&&!loading&&!error&&<Empty description="暂无资产数据"/>}
 </Spin></>
}
function Indexes() {
 return <><Heading title="索引管理" sub="管理向量索引、全文索引及构建状态" extra={<Button type="primary">创建索引</Button>}/><Alert type="info" showIcon message="当前展示原型数据。生产实现需要补充索引定义、构建任务、切换、重建和回滚能力。" className="demo-alert"/><Card><Table rowKey="key" dataSource={[{key:'1',name:'outdoor_travel_vector',dataset:'outdoor_travel',type:'向量索引 · IVF_PQ',metric:'Cosine',status:'可用',progress:100},{key:'2',name:'traffic_video_fts',dataset:'traffic_video_events',type:'全文索引',metric:'BM25',status:'构建中',progress:62}]} columns={[{title:'索引名称',dataIndex:'name'},{title:'所属数据集',dataIndex:'dataset'},{title:'索引类型',dataIndex:'type'},{title:'距离 / 排序',dataIndex:'metric'},{title:'构建进度',dataIndex:'progress',render:v=><Progress percent={v} size="small"/>},{title:'状态',dataIndex:'status',render:v=><Tag>{v}</Tag>},{title:'操作',render:()=> <Button type="link">管理</Button>}]} /></Card></>
}
function Playground() {
 const [query,setQuery]=useState('秋季云南山区的徒步旅行视频')
 const [searched,setSearched]=useState(false)
 return <><Heading title="检索实验室" sub="验证多模态向量检索、全文检索和混合召回效果"/><Row gutter={16}><Col xs={24} xl={8}><Card title="检索配置"><Form layout="vertical"><Form.Item label="查询模态"><Select defaultValue="text" options={['文本','图片','视频','音频'].map(v=>({value:v,label:v}))}/></Form.Item><Form.Item label="检索策略"><Select defaultValue="hybrid" options={[{value:'vector',label:'向量检索'},{value:'keyword',label:'全文检索'},{value:'hybrid',label:'混合检索'}]}/></Form.Item><Form.Item label="目标数据集"><Select defaultValue="outdoor_travel" options={datasets.map(d=>({value:d.name,label:d.name}))}/></Form.Item><Form.Item label="Top K"><InputNumber min={1} max={100} defaultValue={10} style={{width:'100%'}}/></Form.Item><Button type="primary" block onClick={()=>setSearched(true)}>执行检索</Button></Form></Card></Col><Col xs={24} xl={16}><Card title="查询输入"><Input.TextArea rows={4} value={query} onChange={e=>setQuery(e.target.value)}/><Text type="secondary">当前为交互原型，查询结果使用演示数据。</Text></Card><Card title="检索结果" className="section-row">{searched?<Alert type="warning" message="当前结果为静态演示，尚未连接真实检索 API。"/>:<Empty description="输入查询条件并执行检索"/>}</Card></Col></Row></>
}

function ProjectsPage() {
 return <><Heading title="项目管理" sub="按项目组织数据集、索引、任务和成员权限" extra={<Button type="primary" icon={<PlusOutlined/>}>新建项目</Button>}/><Row gutter={[16,16]}>{[{name:'Travel Intelligence',desc:'户外旅行素材检索与内容理解',sets:8,members:12,updated:'2026-12-18 09:32'},{name:'Traffic Analytics',desc:'道路视频事件识别与检索',sets:6,members:9,updated:'2026-12-17 15:32'},{name:'Industrial Audio QA',desc:'工业设备音频质检与异常分析',sets:4,members:7,updated:'2026-12-16 14:08'}].map(p=><Col xs={24} md={12} xl={8} key={p.name}><Card title={p.name} extra={<Tag color="blue">运行中</Tag>}><Paragraph type="secondary">{p.desc}</Paragraph><Row gutter={12}><Col span={12}><Statistic title="数据集" value={p.sets}/></Col><Col span={12}><Statistic title="成员" value={p.members}/></Col></Row><Divider/><Text type="secondary">最近更新：{p.updated}</Text><div style={{marginTop:12}}><Button type="link">项目详情</Button><Button type="link">成员权限</Button></div></Card></Col>)}</Row></>
}
function TaskCenter() {
 const data=[{key:'1',id:'JOB-20261218-001',name:'云南秋季旅行图片导入',type:'数据导入',dataset:'outdoor_travel',progress:100,status:'成功',owner:'李四',time:'2026-12-18 09:32'},{key:'2',id:'JOB-20261218-002',name:'道路视频向量索引构建',type:'索引构建',dataset:'traffic_video_events',progress:64,status:'运行中',owner:'王五',time:'2026-12-18 09:10'},{key:'3',id:'JOB-20261218-003',name:'工业音频 Embedding 生成',type:'数据处理',dataset:'industrial_audio',progress:0,status:'排队中',owner:'赵六',time:'2026-12-18 08:52'},{key:'4',id:'JOB-20261217-018',name:'文档图文解析导入',type:'数据导入',dataset:'document_assets',progress:0,status:'失败',owner:'陈晨',time:'2026-12-17 18:20'}]
 return <><Heading title="任务中心" sub="统一查看数据导入、数据处理、索引构建等异步任务"/><Row gutter={12} className="section-row">{[['运行中','1'],['排队中','1'],['成功','28'],['失败','2']].map(([k,v])=><Col xs={12} md={6} key={k}><Card size="small"><Statistic title={k} value={v}/></Card></Col>)}</Row><Card><Table rowKey="key" dataSource={data} columns={[{title:'任务 ID',dataIndex:'id'},{title:'任务名称',dataIndex:'name',render:v=><Text strong>{v}</Text>},{title:'任务类型',dataIndex:'type'},{title:'关联数据集',dataIndex:'dataset'},{title:'进度',dataIndex:'progress',render:v=><Progress percent={v} size="small"/>},{title:'状态',dataIndex:'status',render:v=><Tag color={v==='成功'?'success':v==='运行中'?'processing':v==='失败'?'error':'default'}>{v}</Tag>},{title:'发起人',dataIndex:'owner'},{title:'创建时间',dataIndex:'time'},{title:'操作',render:()=> <Button type="link">查看日志</Button>}]} /></Card></>
}
function SearchHistory() {
 const data=[{key:'1',query:'秋季云南山区的徒步旅行视频',dataset:'outdoor_travel',strategy:'混合检索',count:10,latency:'42 ms',user:'张三',time:'2026-12-18 10:12'},{key:'2',query:'道路施工与挖掘机事件',dataset:'traffic_video_events',strategy:'向量检索',count:20,latency:'68 ms',user:'李四',time:'2026-12-18 09:46'},{key:'3',query:'设备异常摩擦声音',dataset:'industrial_audio',strategy:'混合检索',count:10,latency:'35 ms',user:'王五',time:'2026-12-17 17:20'}]
 return <><Heading title="检索历史" sub="查看历史查询、检索策略、响应时间及结果规模"/><Card><Table rowKey="key" dataSource={data} columns={[{title:'查询内容',dataIndex:'query',render:v=><Text strong>{v}</Text>},{title:'数据集',dataIndex:'dataset'},{title:'检索策略',dataIndex:'strategy'},{title:'返回数量',dataIndex:'count'},{title:'耗时',dataIndex:'latency'},{title:'调用人',dataIndex:'user'},{title:'查询时间',dataIndex:'time'},{title:'操作',render:()=> <Button type="link">复用查询</Button>}]} /></Card></>
}
function ModelCatalog() {
 const data=[{key:'1',name:'Qwen-VL Embedding',task:'图文向量化',modality:'图片 / 文本',provider:'内部模型服务',version:'V2.1',status:'可用'},{key:'2',name:'Whisper Large',task:'语音识别 ASR',modality:'音频',provider:'模型服务',version:'V3',status:'可用'},{key:'3',name:'OCR Engine',task:'文字识别',modality:'图片 / 文档',provider:'模型服务',version:'V1.8',status:'可用'},{key:'4',name:'Video VLM',task:'视频内容理解',modality:'视频',provider:'外部 API',version:'V1.0',status:'待配置'}]
 return <><Heading title="模型目录" sub="登记多模态数据处理与检索所使用的模型、版本和服务端点" extra={<Button type="primary" icon={<PlusOutlined/>}>登记模型</Button>}/><Alert type="info" showIcon message="模型目录负责模型元信息和服务引用；模型部署、推理运行与资源调度由模型服务平台承载。" className="demo-alert"/><Card><Table rowKey="key" dataSource={data} columns={[{title:'模型名称',dataIndex:'name',render:v=><Text strong>{v}</Text>},{title:'模型任务',dataIndex:'task'},{title:'支持模态',dataIndex:'modality'},{title:'服务来源',dataIndex:'provider'},{title:'版本',dataIndex:'version'},{title:'状态',dataIndex:'status',render:v=><Tag color={v==='可用'?'success':'default'}>{v}</Tag>},{title:'操作',render:()=> <Button type="link">查看配置</Button>}]} /></Card></>
}
function AdminPage({page}:{page:'apis'|'tenants'|'monitoring'}) {
 const c={apis:['服务与 API','管理服务端点、API Key 和调用情况'],tenants:['租户与权限','管理租户、工作空间、项目和访问控制'],monitoring:['运维监控','服务健康、请求性能、任务状态和运行日志']}[page]
 return <><Heading title={c[0]} sub={c[1]} extra={<Tag color="warning">规划中</Tag>}/><Alert type="info" showIcon message="该模块当前为页面框架，真实管理接口和权限模型尚未接入。"/><Card className="section-row"><Empty description="暂无可展示的真实数据"/></Card></>
}
export default function App() {
 const [page,setPage]=useState<PageKey>('assets')
 const [collapsed,setCollapsed]=useState(false)
 const [selected,setSelected]=useState<Dataset|null>(null)
 const [drawer,setDrawer]=useState(false)
 const [template,setTemplate]=useState('outdoor')
 const title=useMemo(()=>({assets:'图片工作台',overview:'平台总览',projects:'项目管理',datasets:'数据集管理',templates:'导入模板',ingestion:'导入任务',tasks:'任务中心',indexes:'索引管理',playground:'检索实验室',history:'检索历史',models:'模型目录',apis:'服务与 API',tenants:'租户与权限',monitoring:'运维监控'}[page]),[page])
 const startImport=(key:string)=>{setTemplate(key);setDrawer(true)}
 const content=page==='assets'?<Assets/>:selected?<DatasetDetail dataset={selected} onBack={()=>setSelected(null)}/>:page==='overview'?<Overview/>:page==='projects'?<ProjectsPage/>:page==='tasks'?<TaskCenter/>:page==='history'?<SearchHistory/>:page==='models'?<ModelCatalog/>:page==='datasets'?<DatasetRegistry/>:page==='templates'?<TemplatesPage onImport={startImport}/>:page==='ingestion'?<IngestionPage onCreate={()=>startImport('outdoor')}/>:page==='indexes'?<Indexes/>:page==='playground'?<Playground/>:<AdminPage page={page as 'apis'|'tenants'|'monitoring'}/>
 return <Layout className="app-shell"><Sider trigger={null} collapsible collapsed={collapsed} width={248} className="side-nav"><div className="brand"><div className="brand-mark"><SearchOutlined/></div>{!collapsed&&<div><div className="brand-name">MRE Console</div><div className="brand-caption">多模态检索引擎</div></div>}</div><Menu theme="light" mode="inline" selectedKeys={[selected?'datasets':page]} items={menuItems} onClick={({key})=>{setSelected(null);setPage(key as PageKey)}} className="main-menu"/>{!collapsed&&<div className="sider-bottom"><div className="engine-status">其他页面为演示数据</div><Text type="secondary">图片工作台已接入 API</Text></div>}</Sider><Layout><Header className="top-header"><Space><Button type="text" icon={collapsed?<MenuUnfoldOutlined/>:<MenuFoldOutlined/>} onClick={()=>setCollapsed(!collapsed)}/><Text type="secondary">控制台</Text><Text type="secondary">/</Text><Text strong>{selected?'数据集详情':title}</Text></Space><Space><Tag color="blue">开发环境</Tag><Avatar size="small" style={{background:'#e8edff',color:'#315efb'}}>A</Avatar><Text>管理员</Text><Button type="text" icon={<SettingOutlined/>}/></Space></Header><Content className="main-content">{content}<div className="footer-note">多模态检索引擎 · LanceDB + FastAPI</div></Content></Layout><ImportDrawer key={template} open={drawer} template={template} onClose={()=>setDrawer(false)}/></Layout>
}
