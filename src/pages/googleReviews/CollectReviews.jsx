import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Button, Card, Empty, Input, Modal, Space, Table, Tag, Tooltip, message,
} from 'antd';
import {
  CopyOutlined, LinkOutlined, ReloadOutlined, SearchOutlined, StarFilled,
} from '@ant-design/icons';
import googleReviewService from '../../services/googleReviewService.js';

/**
 * Collect Reviews.
 *
 * The list is deliberately the customers who have NOT left a review yet, rather
 * than the whole customer master with a status column. The person using this
 * screen is standing in front of the customer; what they need is "who can I still
 * ask", not a search through everyone.
 */
const CollectReviews = () => {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [incentive, setIncentive] = useState(null);
  const [search, setSearch] = useState('');

  // The confirmation dialog. `record` holds the customer being asked about.
  const [record, setRecord] = useState(null);
  const [reviewUrl, setReviewUrl] = useState('');
  const [saving, setSaving] = useState(false);

  // Search runs on the button, not on every keystroke — this list is short enough
  // that a per-character request would only add noise.
  const load = useCallback(async (term = '') => {
    setLoading(true);
    try {
      const res = await googleReviewService.getEligible({ search: term || undefined, limit: 200 });
      setRows(res.data || []);
      setTotal(res.total || 0);
      setIncentive(res.incentive || null);
    } catch (err) {
      message.error(err.message || 'Could not load customers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(''); }, [load]);

  const openRecord = (customer) => {
    setRecord(customer);
    // Pre-fill with the branch link so the common case is one click.
    setReviewUrl(customer.googleReviewLink || incentive?.link || '');
  };

  const submit = async () => {
    if (!record) return;
    setSaving(true);
    try {
      const res = await googleReviewService.collect(record._id, { reviewUrl: reviewUrl.trim() });
      message.success(res.message || 'Review recorded.');
      setRecord(null);
      setReviewUrl('');
      void load(search);
    } catch (err) {
      message.error(err.message || 'Could not record the review.');
    } finally {
      setSaving(false);
    }
  };

  const copyLink = async (link) => {
    try {
      await navigator.clipboard.writeText(link);
      message.success('Review link copied.');
    } catch {
      message.error('Could not copy — select the link and copy it manually.');
    }
  };

  const columns = [
    { title: 'Customer', dataIndex: 'name', render: (v, r) => (
      <div>
        <div className="font-medium text-gray-800">{v || '—'}</div>
        <div className="text-[11px] text-gray-400">{r.customerCode || '—'}</div>
      </div>
    ) },
    { title: 'Phone', dataIndex: 'contactNumber', width: 130, render: (v) => v || '—' },
    { title: 'Type', dataIndex: 'customerType', width: 110, render: (v) => (v ? <Tag>{v}</Tag> : '—') },
    { title: 'Sales Executive', dataIndex: ['assignedSalesExecutive', 'name'], width: 160, render: (v) => v || '—' },
    { title: 'City', dataIndex: 'city', width: 130, render: (v) => v || '—' },
    {
      title: 'Action',
      key: 'action',
      width: 190,
      render: (_, r) => (
        <Space size={4}>
          {/* A review is recorded against one branch, so the server refuses the
              write in the all-branches view. Disabled rather than left to fail. */}
          <Tooltip title={incentive?.needsBranch ? 'Select a branch first' : ''}>
            <Button
              type="primary"
              size="small"
              icon={<StarFilled />}
              disabled={Boolean(incentive?.needsBranch)}
              onClick={() => openRecord(r)}
            >
              Record Review
            </Button>
          </Tooltip>
          {(r.googleReviewLink || incentive?.link) && (
            <Tooltip title="Open the branch review page">
              <Button
                size="small"
                icon={<LinkOutlined />}
                href={r.googleReviewLink || incentive?.link}
                target="_blank"
                rel="noreferrer"
              />
            </Tooltip>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div>
      <div className="flex justify-between items-start mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Collect Google Reviews</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Record a review against a customer so the incentive can be tracked and paid
          </p>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => load(search)} loading={loading}>Refresh</Button>
      </div>

      {/* The rate and the link, stated up front — an executive should know what the
          review is worth before asking for it, not after recording it. */}
      <Card size="small" className="mb-4">
        {incentive?.needsBranch ? (
          <Alert
            type="info"
            showIcon
            message="Select a branch to see the review incentive"
            description="The review link and the amount per review belong to one branch. Pick a branch in the header to record reviews against it."
          />
        ) : incentive?.enabled ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs text-gray-500">Incentive per review</div>
              <div className="text-xl font-bold text-emerald-700">
                ₹{Number(incentive.amount || 0).toLocaleString('en-IN')}
              </div>
              {incentive.description && (
                <div className="text-[11px] text-gray-400">{incentive.description}</div>
              )}
            </div>
            {incentive.link && (
              <Space>
                <span className="text-[11px] text-gray-400 max-w-md truncate">{incentive.link}</span>
                <Button size="small" icon={<CopyOutlined />} onClick={() => copyLink(incentive.link)}>
                  Copy link
                </Button>
              </Space>
            )}
          </div>
        ) : (
          <Alert
            type="warning"
            showIcon
            message="No review incentive is configured for this branch"
            description="Reviews can still be recorded, but no amount will be owed. Set the amount under Master Management → Branch → Google Review & Incentive Setup."
          />
        )}
      </Card>

      <Card size="small">
        <div className="flex flex-wrap gap-3 items-end mb-3">
          <div>
            <label className="text-xs text-gray-500 block mb-1">Search</label>
            <Input
              allowClear
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onPressEnter={() => load(search)}
              placeholder="Name, code or phone"
              prefix={<SearchOutlined className="text-gray-400" />}
              className="w-64"
            />
          </div>
          <Button type="primary" onClick={() => load(search)} loading={loading}>Search</Button>
          <span className="text-xs text-gray-400 ml-auto">{total} customer(s) without a review</span>
        </div>

        <Table
          rowKey="_id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={rows}
          pagination={{ pageSize: 15, showSizeChanger: false }}
          locale={{ emptyText: <Empty description="Every customer in your list already has a review recorded" /> }}
        />
      </Card>

      <Modal
        open={Boolean(record)}
        title="Record a Google review"
        onCancel={() => { setRecord(null); setReviewUrl(''); }}
        onOk={submit}
        okText="Record Review"
        confirmLoading={saving}
        destroyOnClose
      >
        <div className="space-y-3">
          <div className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
            <div className="font-semibold text-gray-800">{record?.name}</div>
            <div className="text-[11px] text-gray-500">
              {record?.customerCode || '—'} · {record?.contactNumber || 'no phone'}
            </div>
          </div>
          <div>
            <label className="text-xs text-gray-500 block mb-1">Review link (optional)</label>
            <Input
              value={reviewUrl}
              onChange={(e) => setReviewUrl(e.target.value)}
              placeholder="https://g.page/r/…/review"
            />
            <div className="text-[11px] text-gray-400 mt-1">
              Stored with the record so the entry says which page the review was meant to go to.
            </div>
          </div>
          {incentive?.enabled && (
            <Alert
              type="info"
              showIcon
              message={`₹${Number(incentive.amount || 0).toLocaleString('en-IN')} will be recorded as pending for this review.`}
            />
          )}
        </div>
      </Modal>
    </div>
  );
};

export default CollectReviews;
