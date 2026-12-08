import { useCallback, useEffect, useState } from 'react';
import {
  Button, Card, Col, Input, InputNumber, Modal, Row, Select, Space, Statistic, Table, Tag,
  Tooltip, message,
} from 'antd';
import {
  CheckOutlined, DollarOutlined, PlusOutlined, ReloadOutlined, SearchOutlined, StopOutlined,
} from '@ant-design/icons';
import api from '../../config/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import dayjs from 'dayjs';

const STATUS = {
  accrued: { color: 'orange', text: 'Accrued' },
  approved: { color: 'blue', text: 'Approved' },
  paid: { color: 'green', text: 'Paid' },
  cancelled: { color: 'default', text: 'Cancelled' },
};

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

/**
 * Partner Commissions.
 *
 * A channel partner sees this page with their own ledger and no buttons — the
 * server filters every read to their own rows, and the create/approve controls are
 * gated on `partner.commission.manage`, which no partner holds. The same component
 * therefore serves both the admin and the partner without a second route.
 */
const PartnerCommissions = () => {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('partner.commission.manage');

  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({ rows: 0, earned: 0, approved: 0, paid: 0, outstanding: 0 });
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [filters, setFilters] = useState({ search: '', status: undefined });

  const [createOpen, setCreateOpen] = useState(false);
  const [partners, setPartners] = useState([]);
  const [orders, setOrders] = useState([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [form, setForm] = useState({
    partner: undefined,
    salesOrder: undefined,
    baseAmount: 0,
    commissionPercent: 0,
    commissionAmount: 0,
    period: '',
    note: '',
  });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (page = 1, pageSize = 20, active = {}) => {
    setLoading(true);
    try {
      const res = await api.get('/partners/commissions', {
        params: {
          page,
          limit: pageSize,
          search: active.search || undefined,
          status: active.status || undefined,
        },
      });
      setRows(res.data || []);
      setSummary(res.summary || { rows: 0, earned: 0, approved: 0, paid: 0, outstanding: 0 });
      setPagination({
        current: res.pagination?.currentPage || page,
        pageSize: res.pagination?.itemsPerPage || pageSize,
        total: res.pagination?.totalItems || 0,
      });
    } catch (err) {
      message.error(err.message || 'Could not load commissions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(1, 20, filters); }, [load, filters]);

  const loadPartners = async () => {
    try {
      const res = await api.get('/partners');
      setPartners(res.data || []);
    } catch {
      // A partner cannot list partners; they never open this dialog anyway.
      setPartners([]);
    }
  };

  const searchOrders = async (term) => {
    if (!term || term.length < 2) { setOrders([]); return; }
    try {
      const res = await api.get('/sales-orders', { params: { search: term, limit: 20 } });
      setOrders(res.data || []);
    } catch { setOrders([]); }
  };

  useEffect(() => {
    const timer = setTimeout(() => { void searchOrders(orderSearch); }, 300);
    return () => clearTimeout(timer);
  }, [orderSearch]);

  const openCreate = () => {
    void loadPartners();
    setForm({
      partner: undefined, salesOrder: undefined, baseAmount: 0,
      commissionPercent: 0, commissionAmount: 0, period: '', note: '',
    });
    setCreateOpen(true);
  };

  const submit = async () => {
    if (!form.partner) { message.error('Choose a partner.'); return; }
    if (!form.salesOrder && !(form.commissionAmount > 0)) {
      message.error('Pick an order, or enter a commission amount.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.post('/partners/commissions', form);
      message.success(res.message || 'Commission recorded.');
      setCreateOpen(false);
      void load(1, pagination.pageSize, filters);
    } catch (err) {
      message.error(err.message || 'Could not record the commission.');
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (row, action) => {
    try {
      const res = await api.patch(`/partners/commissions/${row._id}/status`, { action });
      message.success(res.message || 'Updated.');
      void load(pagination.current, pagination.pageSize, filters);
    } catch (err) {
      message.error(err.message || 'Could not update the commission.');
    }
  };

  const columns = [
    {
      title: 'Order', dataIndex: 'orderNumber', width: 130,
      render: (v) => (v ? <span className="font-mono text-xs text-blue-600">{v}</span> : <span className="text-gray-300">manual</span>),
    },
    {
      title: 'Order Date', dataIndex: 'orderDate', width: 105,
      render: (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '—'),
    },
    { title: 'Partner', dataIndex: 'partnerName', width: 150, render: (v) => v || '—' },
    { title: 'Customer', dataIndex: 'customerName', width: 160, render: (v) => v || '—' },
    { title: 'Base', dataIndex: 'baseAmount', width: 110, align: 'right', render: money },
    {
      title: '%', dataIndex: 'commissionPercent', width: 70, align: 'right',
      render: (v) => (Number(v || 0) > 0 ? `${Number(v).toFixed(2)}%` : '—'),
    },
    {
      title: 'Commission', dataIndex: 'commissionAmount', width: 120, align: 'right',
      render: (v) => <span className="font-semibold">{money(v)}</span>,
    },
    {
      title: 'Status', dataIndex: 'status', width: 110,
      render: (v) => {
        const item = STATUS[v] || { color: 'default', text: v };
        return <Tag color={item.color} className="m-0">{item.text}</Tag>;
      },
    },
    ...(canManage ? [{
      title: 'Actions',
      key: 'actions',
      width: 150,
      render: (_, r) => (
        <Space size={2}>
          {r.status === 'accrued' && (
            <Tooltip title="Approve">
              <Button type="text" size="small" icon={<CheckOutlined />} onClick={() => changeStatus(r, 'approve')} />
            </Tooltip>
          )}
          {r.status === 'approved' && (
            <Tooltip title="Mark paid">
              <Button type="text" size="small" style={{ color: '#52c41a' }} icon={<DollarOutlined />} onClick={() => changeStatus(r, 'pay')} />
            </Tooltip>
          )}
          {r.status !== 'paid' && r.status !== 'cancelled' && (
            <Tooltip title="Cancel">
              <Button type="text" size="small" danger icon={<StopOutlined />} onClick={() => changeStatus(r, 'cancel')} />
            </Tooltip>
          )}
        </Space>
      ),
    }] : []),
  ];

  return (
    <div>
      <div className="flex flex-wrap justify-between items-start gap-2 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Partner Commissions</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {canManage
              ? 'Commission earned by channel partners, from accrual through to payment'
              : 'Your commission ledger'}
          </p>
        </div>
        <Space>
          {canManage && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Record Commission</Button>
          )}
          <Button icon={<ReloadOutlined />} onClick={() => load(pagination.current, pagination.pageSize, filters)} loading={loading}>
            Refresh
          </Button>
        </Space>
      </div>

      <Row gutter={12} className="mb-4">
        {[
          ['Entries', summary.rows, '#1890ff'],
          ['Earned', money(summary.earned), '#722ed1'],
          ['Paid', money(summary.paid), '#52c41a'],
          ['Outstanding', money(summary.outstanding), summary.outstanding > 0 ? '#fa8c16' : '#8c8c8c'],
        ].map(([title, value, color]) => (
          <Col span={6} key={title}>
            <Card size="small"><Statistic title={title} value={value} valueStyle={{ color, fontSize: 20 }} /></Card>
          </Col>
        ))}
      </Row>

      <Card size="small">
        <div className="flex flex-wrap gap-3 items-end mb-3">
          <div>
            <label className="text-xs text-gray-500 block mb-1">Search</label>
            <Input
              allowClear
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
              placeholder="Order, partner or customer"
              prefix={<SearchOutlined className="text-gray-400" />}
              className="w-64"
            />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Status</label>
            <Select
              allowClear
              className="w-40"
              value={filters.status}
              onChange={(v) => setFilters((f) => ({ ...f, status: v }))}
              options={Object.entries(STATUS).map(([value, item]) => ({ value, label: item.text }))}
            />
          </div>
        </div>

        <Table
          rowKey="_id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1000 }}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: pagination.total,
            showSizeChanger: false,
            onChange: (page, size) => load(page, size, filters),
          }}
        />
      </Card>

      <Modal
        open={createOpen}
        title="Record a partner commission"
        onCancel={() => setCreateOpen(false)}
        onOk={submit}
        okText="Record"
        confirmLoading={saving}
        width={640}
        destroyOnHidden
      >
        <div className="space-y-3 pt-2">
          <div>
            <label className="text-xs text-gray-500 block mb-1">Partner</label>
            <Select
              className="w-full"
              showSearch
              optionFilterProp="label"
              value={form.partner}
              onChange={(v) => setForm((f) => ({ ...f, partner: v }))}
              placeholder="Select a partner"
              options={partners.map((p) => ({ value: p._id, label: `${p.name}${p.phone ? ` · ${p.phone}` : ''}` }))}
              notFoundContent="No user holds the partner role yet"
            />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Order (optional)</label>
            <Select
              className="w-full"
              showSearch
              filterOption={false}
              allowClear
              value={form.salesOrder}
              onSearch={setOrderSearch}
              onChange={(v) => setForm((f) => ({ ...f, salesOrder: v }))}
              placeholder="Search an order to base the commission on"
              options={orders.map((o) => ({
                value: o._id,
                label: `${o.orderNumber} · ${o.dealerName || o.customerName || ''} · ₹${Number(o.grandTotal || 0).toLocaleString('en-IN')}`,
              }))}
              notFoundContent={orderSearch.length < 2 ? 'Type to search' : 'No orders found'}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Commission %</label>
              <InputNumber
                className="w-full" min={0} max={100}
                value={form.commissionPercent}
                onChange={(v) => setForm((f) => ({ ...f, commissionPercent: v }))}
              />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">…or fixed amount (₹)</label>
              <InputNumber
                className="w-full" min={0}
                value={form.commissionAmount}
                onChange={(v) => setForm((f) => ({ ...f, commissionAmount: v }))}
              />
            </div>
          </div>
          {!form.salesOrder && (
            <div>
              <label className="text-xs text-gray-500 block mb-1">Base amount (₹)</label>
              <InputNumber
                className="w-full" min={0}
                value={form.baseAmount}
                onChange={(v) => setForm((f) => ({ ...f, baseAmount: v }))}
              />
              <div className="text-[11px] text-gray-400 mt-1">
                Used only to work out the percentage. Pick an order instead and it is filled in for you.
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Period (optional)</label>
              <Input
                value={form.period}
                onChange={(e) => setForm((f) => ({ ...f, period: e.target.value }))}
                placeholder="e.g. Nov 2026"
              />
            </div>
            <div>
              <label className="text-xs text-gray-500 block mb-1">Note</label>
              <Input
                value={form.note}
                onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default PartnerCommissions;
