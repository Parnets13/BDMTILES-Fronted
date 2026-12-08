import { useState, useEffect, useCallback } from 'react';
import {
  Table, Button, Input, Select, Tag, Space, Form, InputNumber, Modal, message, Tooltip,
  Row, Col, Card, Statistic, DatePicker, Checkbox, Upload, Alert, Divider, Image, Grid,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, ReloadOutlined, RollbackOutlined, ExperimentOutlined,
  CameraOutlined, CheckOutlined, CloseOutlined, DollarOutlined, InboxOutlined,
} from '@ant-design/icons';
import api from '../../config/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import dayjs from 'dayjs';

const { Option } = Select;
const { TextArea } = Input;

const STATUS_OPTIONS = [
  { value: 'issued', label: 'Issued', color: 'blue' },
  { value: 'with_customer', label: 'With Customer', color: 'orange' },
  { value: 'returned', label: 'Returned', color: 'green' },
  { value: 'damaged', label: 'Damaged', color: 'red' },
  { value: 'lost', label: 'Lost', color: 'volcano' },
];

const ISSUED_TO_TYPES = [
  { value: 'dealer', label: 'Dealer' },
  { value: 'architect', label: 'Architect' },
  { value: 'builder', label: 'Builder' },
  { value: 'customer', label: 'Customer' },
  { value: 'contractor', label: 'Contractor' },
];

const RECOVERY_ACTIONS = [
  { value: 'credit_note', label: 'Supplier credit note' },
  { value: 'write_off', label: 'Write off (marketing expense)' },
  { value: 'deposit_forfeited', label: 'Forfeit the deposit' },
  { value: 'adjustment', label: 'Adjustment' },
];

const getStatusColor = (status) => {
  const found = STATUS_OPTIONS.find((s) => s.value === status);
  return found ? found.color : 'default';
};

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

/**
 * Sample management.
 *
 * One screen for both kinds of sample. An outbound sample is tracked by where it
 * is; a supplier sample is money the business spent, so it carries a cost, an
 * approval and a recovery trail. The two are told apart by the Direction column
 * rather than by separate pages — they are issued by the same people and share the
 * same numbering.
 */
const SampleManagement = () => {
  const { hasPermission } = useAuth();
  // Below `sm` the two- and three-column form rows collapse to one column. Without
  // this the issue form kept its desktop grid on a phone and every field was a
  // 100px sliver with its label wrapping over the next one.
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.sm;
  const canManage = hasPermission('sample.management');
  const canApprove = hasPermission('sample.accounting.approve');
  const canRecover = hasPermission('sample.accounting.recover');

  const [samples, setSamples] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(undefined);
  const [directionFilter, setDirectionFilter] = useState(undefined);
  const [accountingFilter, setAccountingFilter] = useState(undefined);
  const [stats, setStats] = useState({ total: 0, issued: 0, returned: 0, damaged: 0, supplierSamples: 0, awaitingApproval: 0 });
  const [summary, setSummary] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [formDirection, setFormDirection] = useState('outbound');
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returningId, setReturningId] = useState(null);
  const [returnCondition, setReturnCondition] = useState('good');
  const [returnNotes, setReturnNotes] = useState('');
  const [products, setProducts] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [warehouses, setWarehouses] = useState([]);
  const [suppliers, setSuppliers] = useState([]);

  // Accounting dialogs
  const [accountingRow, setAccountingRow] = useState(null);
  const [accountingNotes, setAccountingNotes] = useState('');
  const [recoveryRow, setRecoveryRow] = useState(null);
  const [recoveryForm, setRecoveryForm] = useState({ action: 'credit_note', amount: 0, creditNoteNumber: '', note: '' });
  const [photoRow, setPhotoRow] = useState(null);
  const [photoFiles, setPhotoFiles] = useState([]);
  const [photoLabel, setPhotoLabel] = useState('');
  const [saving, setSaving] = useState(false);

  const [form] = Form.useForm();

  const fetchStats = useCallback(async () => {
    try {
      const res = await api.get('/samples/stats');
      if (res.success) setStats(res.data);
    } catch { /* the list below already reports failures */ }
  }, []);

  const fetchSummary = useCallback(async () => {
    try {
      const res = await api.get('/samples/accounting/summary');
      if (res.success) setSummary(res.data);
    } catch { /* summary is supplementary; the table is the source */ }
  }, []);

  const fetchSamples = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page: pagination.current,
        limit: pagination.pageSize,
        search: search || undefined,
        status: statusFilter || undefined,
        direction: directionFilter || undefined,
        accountingStatus: accountingFilter || undefined,
      };
      const res = await api.get('/samples', { params });
      if (res.success) {
        setSamples(res.data);
        setPagination((p) => ({ ...p, total: res.pagination?.totalItems || 0 }));
      }
    } catch (err) {
      message.error(err.message || 'Failed to fetch samples');
    } finally {
      setLoading(false);
    }
  }, [pagination.current, pagination.pageSize, search, statusFilter, directionFilter, accountingFilter]);

  useEffect(() => { fetchSamples(); }, [fetchSamples]);
  useEffect(() => { fetchStats(); fetchSummary(); }, [fetchStats, fetchSummary]);

  const reloadAll = () => { fetchSamples(); fetchStats(); fetchSummary(); };

  const searchProducts = useCallback(async (val) => {
    try {
      const res = await api.get('/products', { params: { search: val || undefined, limit: 50 } });
      if (res.success) setProducts(res.data || []);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { searchProducts(productSearch); }, 300);
    return () => clearTimeout(timer);
  }, [productSearch, searchProducts]);

  // Lookups come from the sample router, not the masters, so the people who issue
  // samples can actually load them.
  const loadWarehouses = useCallback(async () => {
    try {
      const res = await api.get('/samples/lookups/warehouses');
      if (res.success) setWarehouses(res.data || []);
    } catch { setWarehouses([]); }
  }, []);

  const searchSuppliers = useCallback(async (term = '') => {
    try {
      const res = await api.get('/samples/lookups/suppliers', { params: { search: term || undefined, limit: 100 } });
      if (res.success) setSuppliers(res.data || []);
    } catch { setSuppliers([]); }
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    void loadWarehouses();
    void searchProducts('');
    if (formDirection === 'supplier') void searchSuppliers('');
  }, [modalOpen, formDirection, loadWarehouses, searchProducts, searchSuppliers]);

  const openIssue = (direction) => {
    form.resetFields();
    form.setFieldsValue({ quantity: 1, direction });
    setFormDirection(direction);
    setModalOpen(true);
  };

  const handleIssue = async () => {
    try {
      const values = await form.validateFields();
      if (values.expectedReturnDate) values.expectedReturnDate = values.expectedReturnDate.format('YYYY-MM-DD');
      setSaving(true);
      const res = await api.post('/samples', values);
      if (res.success) {
        message.success(res.message || 'Sample recorded');
        setModalOpen(false);
        form.resetFields();
        reloadAll();
      }
    } catch (err) {
      if (err.errorFields) return;
      message.error(err.message || 'Could not save the sample');
    } finally {
      setSaving(false);
    }
  };

  const handleReturn = async () => {
    try {
      const res = await api.patch(`/samples/${returningId}/return`, {
        condition: returnCondition,
        damageNotes: returnCondition === 'damaged' ? returnNotes : undefined,
      });
      if (res.success) {
        message.success('Sample marked as returned');
        setReturnModalOpen(false);
        setReturningId(null);
        setReturnCondition('good');
        setReturnNotes('');
        reloadAll();
      }
    } catch (err) {
      message.error(err.message || 'Return failed');
    }
  };

  const submitAccounting = async (action) => {
    if (!accountingRow) return;
    setSaving(true);
    try {
      const res = await api.patch(`/samples/${accountingRow._id}/accounting`, { action, notes: accountingNotes });
      message.success(res.message || 'Updated.');
      setAccountingRow(null);
      setAccountingNotes('');
      reloadAll();
    } catch (err) {
      message.error(err.message || 'Could not update the approval.');
    } finally {
      setSaving(false);
    }
  };

  const submitRecovery = async () => {
    if (!recoveryRow) return;
    setSaving(true);
    try {
      const res = await api.post(`/samples/${recoveryRow._id}/recovery`, recoveryForm);
      message.success(res.message || 'Recovery recorded.');
      setRecoveryRow(null);
      reloadAll();
    } catch (err) {
      message.error(err.message || 'Could not record the recovery.');
    } finally {
      setSaving(false);
    }
  };

  const submitPhotos = async () => {
    if (!photoRow) return;
    if (!photoFiles.length) { message.error('Choose at least one photo.'); return; }
    setSaving(true);
    try {
      const body = new FormData();
      photoFiles.forEach((file) => body.append('photos', file.originFileObj || file));
      if (photoLabel) body.append('label', photoLabel);
      const res = await api.post(`/samples/${photoRow._id}/photos`, body);
      message.success(res.message || 'Photos attached.');
      setPhotoRow(null);
      setPhotoFiles([]);
      setPhotoLabel('');
      reloadAll();
    } catch (err) {
      message.error(err.message || 'Could not attach the photos.');
    } finally {
      setSaving(false);
    }
  };

  const openRecovery = (row) => {
    setRecoveryRow(row);
    setRecoveryForm({
      action: 'credit_note',
      // Default to whatever is still outstanding — the common case is recovering
      // the balance in one go.
      amount: Number(row.unrecoveredAmount || 0),
      creditNoteNumber: '',
      note: '',
    });
  };

  const columns = [
    {
      title: 'Sample #', dataIndex: 'sampleNumber', key: 'num', width: 150,
      render: (v) => <span className="text-xs font-mono text-blue-600">{v}</span>,
    },
    {
      title: 'Direction', dataIndex: 'direction', key: 'direction', width: 100,
      render: (v) => (
        <Tag color={v === 'supplier' ? 'purple' : 'blue'} className="m-0">
          {v === 'supplier' ? 'Supplier' : 'Outbound'}
        </Tag>
      ),
    },
    {
      title: 'Product', dataIndex: 'productName', key: 'product', width: 150,
      render: (v, r) => (
        <div>
          <div>{v || '-'}</div>
          {r.productCode && <div className="text-[10px] text-gray-400 font-mono">{r.productCode}</div>}
        </div>
      ),
    },
    { title: 'Qty', dataIndex: 'quantity', key: 'qty', width: 60 },
    {
      title: 'Issued To', key: 'issuedTo', width: 160,
      render: (_, r) => (r.direction === 'supplier'
        ? <span>{r.supplier?.companyName || '—'}</span>
        : <span>{r.issuedTo || '—'}</span>),
    },
    {
      title: 'Issue Date', dataIndex: 'issueDate', key: 'issueDate', width: 100,
      render: (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '-'),
    },
    {
      title: 'Status', dataIndex: 'status', key: 'status', width: 110,
      render: (s) => <Tag color={getStatusColor(s)}>{s?.replace('_', ' ')}</Tag>,
    },
    {
      title: 'Cost', key: 'cost', width: 130, align: 'right',
      render: (_, r) => (Number(r.totalCost || 0) > 0 ? (
        <div>
          <div className="font-medium">{money(r.totalCost)}</div>
          <div className="text-[10px] text-gray-400">
            {Number(r.recoveredAmount || 0) > 0 ? `${money(r.recoveredAmount)} recovered` : 'nothing recovered'}
          </div>
        </div>
      ) : <span className="text-gray-300">—</span>),
    },
    {
      title: 'Accounting', dataIndex: 'accountingStatus', key: 'accounting', width: 130,
      render: (v, r) => {
        if (v === 'not_required') return <span className="text-gray-300">—</span>;
        const map = {
          pending: { color: 'orange', text: 'Pending' },
          approved: { color: 'green', text: 'Approved' },
          rejected: { color: 'red', text: 'Rejected' },
        };
        const item = map[v] || { color: 'default', text: v };
        return (
          <div>
            <Tag color={item.color} className="m-0">{item.text}</Tag>
            {Number(r.unrecoveredAmount || 0) > 0 && v === 'approved' && (
              <div className="text-[10px] text-red-500 mt-0.5">{money(r.unrecoveredAmount)} unrecovered</div>
            )}
          </div>
        );
      },
    },
    {
      title: 'Actions', key: 'actions', width: 170, fixed: 'right',
      render: (_, record) => (
        <Space size={2}>
          {(record.status === 'issued' || record.status === 'with_customer') && canManage && (
            <Tooltip title="Mark returned">
              <Button
                type="text" size="small" style={{ color: '#52c41a' }}
                icon={<RollbackOutlined />}
                onClick={() => { setReturningId(record._id); setReturnModalOpen(true); }}
              />
            </Tooltip>
          )}
          {canManage && (
            <Tooltip title={`Photos${(record.photos || []).length ? ` (${record.photos.length})` : ''}`}>
              <Button type="text" size="small" icon={<CameraOutlined />} onClick={() => setPhotoRow(record)} />
            </Tooltip>
          )}
          {canApprove && record.accountingStatus === 'pending' && (
            <Tooltip title="Approve / reject the cost">
              <Button type="text" size="small" icon={<CheckOutlined />} onClick={() => { setAccountingRow(record); setAccountingNotes(''); }} />
            </Tooltip>
          )}
          {canRecover && record.accountingStatus === 'approved' && Number(record.unrecoveredAmount || 0) > 0 && (
            <Tooltip title="Record a recovery">
              <Button type="text" size="small" icon={<DollarOutlined />} onClick={() => openRecovery(record)} />
            </Tooltip>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Sample Management</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Samples issued to dealers and architects, and supplier samples carrying a cost to approve and recover
          </p>
        </div>
        <Space>
          <Button icon={<PlusOutlined />} onClick={() => openIssue('outbound')}>Issue Sample</Button>
          <Button type="primary" icon={<InboxOutlined />} onClick={() => openIssue('supplier')}>
            Record Supplier Sample
          </Button>
        </Space>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={12} sm={8} md={4}>
          <Card size="small" className="text-center"><Statistic title="Total" value={stats.total} prefix={<ExperimentOutlined />} /></Card>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Card size="small" className="text-center"><Statistic title="Issued / Pending" value={stats.issued} valueStyle={{ color: '#1890ff' }} /></Card>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Card size="small" className="text-center"><Statistic title="Returned" value={stats.returned} valueStyle={{ color: '#52c41a' }} /></Card>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Card size="small" className="text-center"><Statistic title="Damaged" value={stats.damaged} valueStyle={{ color: '#f5222d' }} /></Card>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Card size="small" className="text-center"><Statistic title="Supplier Samples" value={stats.supplierSamples || 0} valueStyle={{ color: '#722ed1' }} /></Card>
        </Col>
        <Col xs={12} sm={8} md={4}>
          <Card size="small" className="text-center">
            <Statistic title="Awaiting Approval" value={stats.awaitingApproval || 0} valueStyle={{ color: '#fa8c16' }} />
          </Card>
        </Col>
      </Row>

      {/* Investment position. Only meaningful once a supplier sample has been
          approved, so it stays hidden until there is one. */}
      {summary?.totals?.samples > 0 && (
        <Card size="small" title="Sample Investment" className="border-l-4 border-l-purple-400">
          <Row gutter={16}>
            <Col xs={12} md={6}><Statistic title="Approved Samples" value={summary.totals.samples} /></Col>
            <Col xs={12} md={6}><Statistic title="Invested" value={money(summary.totals.investment)} /></Col>
            <Col xs={12} md={6}><Statistic title="Recovered" value={money(summary.totals.recovered)} valueStyle={{ color: '#52c41a' }} /></Col>
            <Col xs={12} md={6}>
              <Statistic
                title="Unrecovered"
                value={money(summary.totals.unrecovered)}
                valueStyle={{ color: summary.totals.unrecovered > 0 ? '#f5222d' : '#8c8c8c' }}
              />
            </Col>
          </Row>
          {summary.bySupplier?.length > 0 && (
            <>
              <Divider className="my-3" />
              <Table
                size="small"
                rowKey={(r) => r.supplier || r.supplierName}
                dataSource={summary.bySupplier}
                pagination={false}
                columns={[
                  { title: 'Supplier', dataIndex: 'supplierName' },
                  { title: 'Samples', dataIndex: 'samples', width: 90, align: 'right' },
                  { title: 'Invested', dataIndex: 'investment', width: 120, align: 'right', render: money },
                  { title: 'Recovered', dataIndex: 'recovered', width: 120, align: 'right', render: money },
                  {
                    title: 'Unrecovered', dataIndex: 'unrecovered', width: 130, align: 'right',
                    render: (v) => <span className={v > 0 ? 'text-red-600 font-medium' : ''}>{money(v)}</span>,
                  },
                ]}
              />
            </>
          )}
        </Card>
      )}

      <div className="bg-white rounded-lg p-4 shadow-sm border border-gray-200 flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search sample #, product, issued to..."
          prefix={<SearchOutlined />}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPagination((p) => ({ ...p, current: 1 })); }}
          className="w-72"
          allowClear
        />
        <Select
          placeholder="Status"
          value={statusFilter}
          onChange={(v) => { setStatusFilter(v); setPagination((p) => ({ ...p, current: 1 })); }}
          allowClear className="w-40"
        >
          {STATUS_OPTIONS.map((s) => <Option key={s.value} value={s.value}>{s.label}</Option>)}
        </Select>
        <Select
          placeholder="Direction"
          value={directionFilter}
          onChange={(v) => { setDirectionFilter(v); setPagination((p) => ({ ...p, current: 1 })); }}
          allowClear className="w-40"
        >
          <Option value="outbound">Outbound</Option>
          <Option value="supplier">Supplier</Option>
        </Select>
        <Select
          placeholder="Accounting"
          value={accountingFilter}
          onChange={(v) => { setAccountingFilter(v); setPagination((p) => ({ ...p, current: 1 })); }}
          allowClear className="w-40"
        >
          <Option value="pending">Pending</Option>
          <Option value="approved">Approved</Option>
          <Option value="rejected">Rejected</Option>
        </Select>
        <Button
          onClick={() => {
            setSearch(''); setStatusFilter(undefined);
            setDirectionFilter(undefined); setAccountingFilter(undefined);
          }}
        >
          Reset
        </Button>
        <Button icon={<ReloadOutlined />} onClick={reloadAll}>Refresh</Button>
      </div>

      <div className="bg-white rounded-lg shadow-sm border border-gray-200">
        <Table
          dataSource={samples}
          columns={columns}
          rowKey="_id"
          loading={loading}
          size="small"
          scroll={{ x: 1500 }}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: pagination.total,
            showSizeChanger: true,
            showTotal: (total) => `Total ${total} samples`,
            onChange: (page, pageSize) => setPagination((p) => ({ ...p, current: page, pageSize })),
          }}
        />
      </div>

      {/* Issue / record modal — one form, two directions */}
      <Modal
        title={formDirection === 'supplier' ? 'Record Supplier Sample' : 'Issue Sample'}
        open={modalOpen}
        onCancel={() => { setModalOpen(false); form.resetFields(); }}
        onOk={handleIssue}
        okText={formDirection === 'supplier'
          ? (isMobile ? 'Record' : 'Record & Send for Approval')
          : 'Issue'}
        width={isMobile ? '100%' : 860}
        style={isMobile ? { top: 8, paddingBottom: 0, maxWidth: '100vw' } : undefined}
        styles={isMobile ? { body: { maxHeight: '72vh', overflowY: 'auto', paddingTop: 8 } } : undefined}
        confirmLoading={saving}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" className={isMobile ? '' : 'mt-4'}>
          <Form.Item name="direction" hidden><Input /></Form.Item>

          {formDirection === 'supplier' && (
            <Alert
              type="info"
              showIcon
              className="mb-3"
              message="A supplier sample carries a cost"
              description={isMobile
                ? 'The cost is recorded as an expense pending approval.'
                : 'The cost is recorded as an expense pending approval. Attach a photo and an approver can accept it; recover it later with a supplier credit note or a write-off.'}
            />
          )}

          <Row gutter={[16, 0]}>
            <Col xs={24} sm={16}>
              <Form.Item name="product" label="Product" rules={[{ required: true }]}>
                <Select
                  showSearch
                  placeholder="Search product..."
                  onSearch={(v) => setProductSearch(v)}
                  filterOption={false}
                  listHeight={220}
                  virtual={false}
                  notFoundContent={productSearch.length === 0 ? 'Loading...' : 'No products found'}
                >
                  {products.map((p) => (
                    <Option key={p._id} value={p._id}>
                      {p.itemName || p.name} {p.shade ? `- ${p.shade}` : ''}
                    </Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="shade" label="Shade"><Input /></Form.Item>
            </Col>
          </Row>

          <Row gutter={[16, 0]}>
            <Col xs={12} sm={8}>
              <Form.Item name="batch" label="Batch"><Input /></Form.Item>
            </Col>
            <Col xs={12} sm={8}>
              <Form.Item name="quantity" label="Quantity" initialValue={1}>
                <InputNumber min={1} className="w-full" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="warehouse" label="Warehouse">
                <Select allowClear placeholder="Select warehouse" showSearch optionFilterProp="children">
                  {warehouses.map((w) => (
                    <Option key={w._id} value={w._id}>{w.name}</Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
          </Row>

          {formDirection === 'supplier' ? (
            <Row gutter={[16, 0]}>
              <Col xs={24} sm={12}>
                <Form.Item name="supplier" label="Supplier" rules={[{ required: true, message: 'A supplier sample needs a supplier' }]}>
                  <Select
                    showSearch
                    placeholder="Search supplier..."
                    onSearch={(v) => searchSuppliers(v)}
                    filterOption={false}
                    notFoundContent="No suppliers found"
                  >
                    {suppliers.map((s) => (
                      <Option key={s._id} value={s._id}>
                        {s.companyName}{s.supplierCode ? ` · ${s.supplierCode}` : ''}
                      </Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col xs={12} sm={6}>
                <Form.Item name="unitCost" label="Cost per unit (₹)" rules={[{ required: true, message: 'Required' }]}>
                  <InputNumber min={0} className="w-full" />
                </Form.Item>
              </Col>
              <Col xs={12} sm={6}>
                <Form.Item name="issueDate" label="Date">
                  <DatePicker className="w-full" format="DD/MM/YYYY" />
                </Form.Item>
              </Col>
            </Row>
          ) : (
            <>
              <Row gutter={[16, 0]}>
                <Col xs={24} sm={12}>
                  <Form.Item name="issuedTo" label="Issued To" rules={[{ required: true, message: 'Required' }]}>
                    <Input placeholder="Name of person/company" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="issuedToType" label="Issued To Type" rules={[{ required: true }]}>
                    <Select placeholder="Select type">
                      {ISSUED_TO_TYPES.map((t) => <Option key={t.value} value={t.value}>{t.label}</Option>)}
                    </Select>
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={[16, 0]}>
                <Col xs={24} sm={12}>
                  <Form.Item name="issuedToContact" label="Contact Number"><Input /></Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item name="expectedReturnDate" label="Expected Return Date">
                    <DatePicker className="w-full" format="DD/MM/YYYY" />
                  </Form.Item>
                </Col>
              </Row>
              <Row gutter={[16, 0]}>
                <Col xs={12} sm={12}>
                  <Form.Item name="depositAmount" label="Deposit Amount (₹)">
                    <InputNumber min={0} className="w-full" />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={12}>
                  <Form.Item name="depositCollected" valuePropName="checked" label=" ">
                    <Checkbox>Deposit Collected</Checkbox>
                  </Form.Item>
                </Col>
              </Row>
            </>
          )}

          <Form.Item name="remarks" label="Remarks"><TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>

      {/* Return modal */}
      <Modal
        title="Mark Sample Returned"
        open={returnModalOpen}
        onCancel={() => { setReturnModalOpen(false); setReturningId(null); setReturnCondition('good'); setReturnNotes(''); }}
        onOk={handleReturn}
        okText="Confirm Return"
        width={580}
        destroyOnHidden
      >
        <div className="py-2 space-y-4">
          <div>
            <label className="text-sm text-gray-600 block mb-1">Condition</label>
            <Select value={returnCondition} onChange={setReturnCondition} className="w-full">
              <Option value="good">Good</Option>
              <Option value="damaged">Damaged</Option>
            </Select>
          </div>
          {returnCondition === 'damaged' && (
            <div>
              <label className="text-sm text-gray-600 block mb-1">Damage Notes</label>
              <TextArea rows={3} value={returnNotes} onChange={(e) => setReturnNotes(e.target.value)} placeholder="Describe the damage..." />
              <div className="text-[11px] text-gray-400 mt-1">
                A damaged sample with a recorded cost is written off automatically.
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Approve / reject the cost */}
      <Modal
        title="Sample cost approval"
        open={Boolean(accountingRow)}
        onCancel={() => { setAccountingRow(null); setAccountingNotes(''); }}
        footer={[
          <Button key="cancel" onClick={() => { setAccountingRow(null); setAccountingNotes(''); }}>Cancel</Button>,
          <Button key="reject" danger loading={saving} icon={<CloseOutlined />} onClick={() => submitAccounting('reject')}>Reject</Button>,
          <Button key="approve" type="primary" loading={saving} icon={<CheckOutlined />} onClick={() => submitAccounting('approve')}>Approve</Button>,
        ]}
        destroyOnHidden
      >
        <div className="space-y-3">
          <div className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
            <div className="font-semibold text-gray-800">{accountingRow?.sampleNumber}</div>
            <div className="text-[11px] text-gray-500">
              {accountingRow?.productName} · {accountingRow?.supplier?.companyName || 'supplier'}
            </div>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">Cost to approve</span>
            <span className="text-lg font-bold text-gray-800">{money(accountingRow?.totalCost)}</span>
          </div>
          {(accountingRow?.photos || []).length === 0 && (
            <Alert
              type="warning"
              showIcon
              message="No photo attached"
              description="A supplier sample cost cannot be approved without at least one photo. Attach one from the camera icon in the row first."
            />
          )}
          <div>
            <label className="text-xs text-gray-500 block mb-1">Notes</label>
            <TextArea rows={2} value={accountingNotes} onChange={(e) => setAccountingNotes(e.target.value)} />
          </div>
        </div>
      </Modal>

      {/* Recovery */}
      <Modal
        title="Record a recovery"
        open={Boolean(recoveryRow)}
        onCancel={() => setRecoveryRow(null)}
        onOk={submitRecovery}
        okText="Record recovery"
        confirmLoading={saving}
        destroyOnHidden
      >
        <div className="space-y-3">
          <div className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
            <div className="font-semibold text-gray-800">{recoveryRow?.sampleNumber}</div>
            <div className="text-[11px] text-gray-500">
              Cost {money(recoveryRow?.totalCost)} · recovered {money(recoveryRow?.recoveredAmount)} ·{' '}
              <span className="text-red-600">unrecovered {money(recoveryRow?.unrecoveredAmount)}</span>
            </div>
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">How was it recovered?</label>
            <Select
              className="w-full"
              value={recoveryForm.action}
              onChange={(v) => setRecoveryForm((f) => ({ ...f, action: v }))}
              options={RECOVERY_ACTIONS}
            />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Amount (₹)</label>
            <InputNumber
              className="w-full"
              min={0}
              value={recoveryForm.amount}
              onChange={(v) => setRecoveryForm((f) => ({ ...f, amount: v }))}
            />
          </div>
          {recoveryForm.action === 'credit_note' && (
            <div>
              <label className="text-xs text-gray-500 block mb-1">Supplier credit note number</label>
              <Input
                value={recoveryForm.creditNoteNumber}
                onChange={(e) => setRecoveryForm((f) => ({ ...f, creditNoteNumber: e.target.value }))}
                placeholder="e.g. CN/2026/114"
              />
            </div>
          )}
          <div>
            <label className="text-xs text-gray-500 block mb-1">Note</label>
            <TextArea
              rows={2}
              value={recoveryForm.note}
              onChange={(e) => setRecoveryForm((f) => ({ ...f, note: e.target.value }))}
            />
          </div>
        </div>
      </Modal>

      {/* Photos */}
      <Modal
        title="Sample photos"
        open={Boolean(photoRow)}
        onCancel={() => { setPhotoRow(null); setPhotoFiles([]); setPhotoLabel(''); }}
        onOk={submitPhotos}
        okText="Attach"
        confirmLoading={saving}
        destroyOnHidden
      >
        <div className="space-y-3">
          {(photoRow?.photos || []).length > 0 && (
            <div>
              <div className="text-xs text-gray-500 mb-1">Already attached</div>
              <div className="flex flex-wrap gap-2">
                <Image.PreviewGroup>
                  {photoRow.photos.map((p, i) => (
                    <Image key={`${p.url}-${i}`} src={p.url} width={64} height={64} className="rounded object-cover" />
                  ))}
                </Image.PreviewGroup>
              </div>
            </div>
          )}
          <Upload
            multiple
            accept="image/*"
            listType="picture"
            beforeUpload={() => false}
            fileList={photoFiles}
            onChange={({ fileList }) => setPhotoFiles(fileList)}
          >
            <Button icon={<CameraOutlined />}>Choose photos</Button>
          </Upload>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Label (optional)</label>
            <Input value={photoLabel} onChange={(e) => setPhotoLabel(e.target.value)} placeholder="e.g. damaged corner" />
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default SampleManagement;
