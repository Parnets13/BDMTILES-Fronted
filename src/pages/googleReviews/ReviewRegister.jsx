import { useCallback, useEffect, useState } from 'react';
import {
  Button, Card, Col, Input, Popconfirm, Row, Select, Space, Statistic, Table, Tag, message,
} from 'antd';
import {
  CheckCircleOutlined, ReloadOutlined, RollbackOutlined, SearchOutlined, UndoOutlined,
} from '@ant-design/icons';
import googleReviewService from '../../services/googleReviewService.js';
import { useAuth } from '../../context/AuthContext.jsx';

/**
 * Review Register.
 *
 * Every review that has been recorded, with what it owes and whether it has been
 * paid. Reversing an entry and marking an incentive paid are both gated on
 * `google.review.manage` — the same permission the server checks — so a button is
 * never offered that the API would refuse.
 */
const ReviewRegister = () => {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('google.review.manage');

  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({ reviews: 0, totalAmount: 0, paidAmount: 0, unpaidAmount: 0 });
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [filters, setFilters] = useState({
    search: '',
    paid: undefined,
    dateFrom: undefined,
    dateTo: undefined,
  });

  // Stable across renders: the active filter set is passed in, not closed over, so
  // changing a filter does not also re-create the loader and fire a second request.
  const load = useCallback(async (page = 1, pageSize = 20, active = {}) => {
    setLoading(true);
    try {
      const res = await googleReviewService.getReviews({
        page,
        limit: pageSize,
        search: active.search || undefined,
        paid: active.paid,
        dateFrom: active.dateFrom || undefined,
        dateTo: active.dateTo || undefined,
      });
      setRows(res.data || []);
      setSummary(res.summary || { reviews: 0, totalAmount: 0, paidAmount: 0, unpaidAmount: 0 });
      setPagination({
        current: res.pagination?.currentPage || page,
        pageSize: res.pagination?.itemsPerPage || pageSize,
        total: res.pagination?.totalItems || 0,
      });
    } catch (err) {
      message.error(err.message || 'Could not load the review register.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(1, 20, filters); }, [load, filters]);

  const setIncentivePaid = async (row, action) => {
    try {
      const res = await googleReviewService.setIncentivePaid(row._id, action);
      message.success(res.message || 'Updated.');
      void load(pagination.current, pagination.pageSize, filters);
    } catch (err) {
      message.error(err.message || 'Could not update the incentive.');
    }
  };

  const reverse = async (row) => {
    try {
      const res = await googleReviewService.reverse(row._id);
      message.success(res.message || 'Review entry reversed.');
      void load(pagination.current, pagination.pageSize, filters);
    } catch (err) {
      message.error(err.message || 'Could not reverse the review.');
    }
  };

  const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
  const when = (v) => (v ? new Date(v).toLocaleDateString('en-IN') : '—');

  const columns = [
    { title: 'Customer', dataIndex: 'name', render: (v, r) => (
      <div>
        <div className="font-medium text-gray-800">{v || '—'}</div>
        <div className="text-[11px] text-gray-400">{r.customerCode || '—'}</div>
      </div>
    ) },
    { title: 'Phone', dataIndex: 'contactNumber', width: 125, render: (v) => v || '—' },
    { title: 'Collected On', dataIndex: 'googleReviewSubmittedDate', width: 120, render: when },
    { title: 'Collected By', dataIndex: ['reviewCollectedBy', 'name'], width: 150, render: (v) => v || '—' },
    { title: 'Incentive', dataIndex: 'reviewIncentiveAmount', width: 110, align: 'right', render: money },
    {
      title: 'Status',
      dataIndex: 'reviewIncentivePaid',
      width: 150,
      render: (paid, r) => (paid ? (
        <div>
          <Tag color="green" className="m-0">Paid</Tag>
          <div className="text-[10px] text-gray-400 mt-0.5">
            {when(r.reviewIncentivePaidDate)}{r.reviewIncentivePaidBy?.name ? ` · ${r.reviewIncentivePaidBy.name}` : ''}
          </div>
        </div>
      ) : (
        <Tag color={Number(r.reviewIncentiveAmount || 0) > 0 ? 'orange' : 'default'} className="m-0">
          {Number(r.reviewIncentiveAmount || 0) > 0 ? 'Pending' : 'No incentive'}
        </Tag>
      )),
    },
    ...(canManage ? [{
      title: 'Action',
      key: 'action',
      width: 210,
      render: (_, r) => (
        <Space size={4}>
          {r.reviewIncentivePaid ? (
            <Popconfirm
              title="Mark this incentive unpaid?"
              description="Use this only to correct a wrong click, before the money has left."
              okText="Mark unpaid"
              onConfirm={() => setIncentivePaid(r, 'unpay')}
            >
              <Button size="small" icon={<UndoOutlined />}>Unpay</Button>
            </Popconfirm>
          ) : (
            <Button
              size="small"
              type="primary"
              icon={<CheckCircleOutlined />}
              disabled={Number(r.reviewIncentiveAmount || 0) <= 0}
              onClick={() => setIncentivePaid(r, 'pay')}
            >
              Mark Paid
            </Button>
          )}
          <Popconfirm
            title="Reverse this review entry?"
            description="The review will be removed and the customer becomes eligible again."
            okText="Reverse"
            okButtonProps={{ danger: true }}
            onConfirm={() => reverse(r)}
          >
            <Button size="small" danger icon={<RollbackOutlined />} disabled={r.reviewIncentivePaid}>
              Reverse
            </Button>
          </Popconfirm>
        </Space>
      ),
    }] : []),
  ];

  return (
    <div>
      <div className="flex justify-between items-start mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Google Review Register</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Every recorded review and the incentive it owes
          </p>
        </div>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => load(pagination.current, pagination.pageSize, filters)}
          loading={loading}
        >
          Refresh
        </Button>
      </div>

      <Row gutter={12} className="mb-4">
        {[
          ['Reviews', summary.reviews, '#1890ff'],
          ['Total Incentive', money(summary.totalAmount), '#fa8c16'],
          ['Paid', money(summary.paidAmount), '#52c41a'],
          ['Pending', money(summary.unpaidAmount), summary.unpaidAmount > 0 ? '#fa8c16' : '#8c8c8c'],
        ].map(([title, value, color]) => (
          <Col span={6} key={title}>
            <Card size="small">
              <Statistic title={title} value={value} valueStyle={{ color, fontSize: 20 }} />
            </Card>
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
              onPressEnter={() => load(1, pagination.pageSize, filters)}
              placeholder="Name, code or phone"
              prefix={<SearchOutlined className="text-gray-400" />}
              className="w-56"
            />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Incentive</label>
            <Select
              allowClear
              value={filters.paid}
              onChange={(v) => setFilters((f) => ({ ...f, paid: v }))}
              placeholder="Any"
              className="w-36"
              options={[
                { value: 'false', label: 'Pending' },
                { value: 'true', label: 'Paid' },
              ]}
            />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">From</label>
            <Input
              type="date"
              value={filters.dateFrom || ''}
              onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value || undefined }))}
              className="w-40"
            />
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">To</label>
            <Input
              type="date"
              value={filters.dateTo || ''}
              onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value || undefined }))}
              className="w-40"
            />
          </div>
          <Button
            onClick={() => setFilters({ search: '', paid: undefined, dateFrom: undefined, dateTo: undefined })}
          >
            Clear
          </Button>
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
    </div>
  );
};

export default ReviewRegister;
