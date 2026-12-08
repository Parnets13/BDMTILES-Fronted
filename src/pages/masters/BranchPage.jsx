import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Button, Card, Col, Form, Input, InputNumber, Modal, Popconfirm, Row, Select,
  Space, Statistic, Table, Tag, Tooltip, message, Divider, Checkbox,
} from 'antd';
import {
  BankOutlined, DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined,
  ReloadOutlined, SearchOutlined,
} from '@ant-design/icons';
import RecordDetailModal from '../../components/RecordDetailModal.jsx';
import GoogleAddressInput from '../../components/GoogleAddressInput.jsx';
import masterService from '../../services/masterService.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { gstinFormRule, normalizeGstinInput } from '../../utils/gstin.js';
import { validateBranchSelected } from '../../utils/branchValidation.js';

const { Option } = Select;

const STATES = [
  ['29', 'Karnataka'], ['27', 'Maharashtra'], ['24', 'Gujarat'], ['33', 'Tamil Nadu'],
  ['36', 'Telangana'], ['32', 'Kerala'], ['37', 'Andhra Pradesh'], ['07', 'Delhi'],
  ['09', 'Uttar Pradesh'], ['08', 'Rajasthan'], ['23', 'Madhya Pradesh'], ['19', 'West Bengal'],
];

const initialValues = {
  status: 'active',
  companies: [],
  fiscalYearStartMonth: 4,
  timezone: 'Asia/Kolkata',
  reorderFallbackLevel: 10,
  minStockFallbackLevel: 5,
  minimumReorderQuantity: 10,
  googleReviewIncentive: {
    enabled: false,
    amount: 50,
    currency: 'INR',
    description: 'Incentive for collecting Google reviews',
  },
};

const BranchPage = () => {
  const { refreshUser, activeBranch } = useAuth();
  const [form] = Form.useForm();
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(undefined);
  const [editing, setEditing] = useState(null);
  const [viewRecord, setViewRecord] = useState(null);
  const [open, setOpen] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [companyOptions, setCompanyOptions] = useState([]);

  // Companies that can be linked to a branch. Loaded once — the list is short and
  // a branch form should not refetch it every time it opens. Inactive companies are
  // included so an existing link never shows up as a bare id.
  useEffect(() => {
    let cancelled = false;
    masterService.getCompanies({ limit: 200 })
      .then((response) => {
        if (cancelled) return;
        setCompanyOptions((response.data || []).map((company) => ({
          value: company._id,
          // The tag shows the legal name; the dropdown renders both names plus the
          // GSTIN, because one legal entity can hold several registrations.
          label: `${company.legalName} (${company.gstin})`,
          searchText: `${company.legalName} ${company.tradeName || ''} ${company.gstin}`,
          legalName: company.legalName,
          tradeName: company.tradeName,
          gstin: company.gstin,
          pan: company.pan,
          inactive: company.status === 'inactive',
        })));
      })
      .catch(() => { if (!cancelled) setCompanyOptions([]); });
    return () => { cancelled = true; };
  }, []);

  const load = useCallback(async (page = 1, pageSize = 20) => {
    setLoading(true);
    try {
      const response = await masterService.getBranches({ page, limit: pageSize, search, status });
      if (response.success) {
        setBranches(response.data || []);
        setPagination({
          current: response.pagination?.currentPage || page,
          pageSize,
          total: response.pagination?.totalItems || 0,
        });
      }
    } catch (error) {
      message.error(error.message || 'Failed to load branches');
    } finally {
      setLoading(false);
    }
  }, [search, status]);

  useEffect(() => { load(1, pagination.pageSize); }, [load]);

  const showCreate = () => {
    // Validate branch selection before opening modal
    if (!validateBranchSelected(activeBranch, 'create branches')) {
      return;
    }

    setEditing(null);
    form.setFieldsValue(initialValues);
    setOpen(true);
  };

  const showEdit = async (record) => {
    // Validate branch selection before opening modal
    if (!validateBranchSelected(activeBranch, 'edit branches')) {
      return;
    }

    setEditing(record);
    try {
      const response = await masterService.getBranch(record._id);
      const branch = response.data || record;
      form.setFieldsValue({
        ...initialValues,
        ...branch,
        // The API returns populated company documents; the multi-select needs ids.
        companies: (branch.companies || []).map((company) => company?._id || company).filter(Boolean),
        fiscalYearStartMonth: branch.settings?.fiscalYearStartMonth || 4,
        timezone: branch.settings?.timezone || 'Asia/Kolkata',
        invoiceTerms: branch.settings?.invoiceTerms || '',
        reorderFallbackLevel: branch.settings?.inventory?.reorderFallbackLevel ?? 10,
        minStockFallbackLevel: branch.settings?.inventory?.minStockFallbackLevel ?? 5,
        minimumReorderQuantity: branch.settings?.inventory?.minimumReorderQuantity ?? 10,
      });
      setOpen(true);
    } catch (error) {
      message.error(error.message || 'Failed to load branch');
    }
  };

  const save = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const {
        fiscalYearStartMonth, timezone, invoiceTerms,
        reorderFallbackLevel, minStockFallbackLevel, minimumReorderQuantity,
        ...branch
      } = values;
      const payload = {
        branch: undefined,
        ...branch,
        settings: {
          fiscalYearStartMonth,
          timezone,
          invoiceTerms,
          inventory: { reorderFallbackLevel, minStockFallbackLevel, minimumReorderQuantity },
        },
      };
      const response = editing
        ? await masterService.updateBranch(editing._id, payload)
        : await masterService.createBranch(payload);
      if (response.success) {
        message.success(editing ? 'Branch updated' : 'Branch created');
        setOpen(false);
        form.resetFields();
        await refreshUser();
        await load(editing ? pagination.current : 1, pagination.pageSize);
      }
    } catch (error) {
      if (!error.errorFields) message.error(error.message || 'Failed to save branch');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id) => {
    try {
      const response = await masterService.deleteBranch(id);
      if (response.success) {
        message.success('Branch deleted');
        await refreshUser();
        load(1, pagination.pageSize);
      }
    } catch (error) {
      message.error(error.message || 'Failed to delete branch');
    }
  };

  const columns = [
    {
      title: 'Branch',
      render: (_, record) => (
        <div>
          <div className="font-semibold text-gray-800">{record.name}</div>
          <div className="text-xs font-mono text-gray-500">{record.branchCode}</div>
        </div>
      ),
    },
    { title: 'Legal Name', dataIndex: 'legalName', render: (value) => value || '—' },
    { title: 'Location', render: (_, record) => [record.city, record.state].filter(Boolean).join(', ') || '—' },
    { title: 'GSTIN', dataIndex: 'gstin', render: (value) => value || '—' },
    {
      title: 'Companies',
      width: 110,
      render: (_, record) => {
        const list = record.companies || [];
        if (!list.length) return <span className="text-gray-400">—</span>;
        return (
          <Tooltip title={list.map((company) => company?.legalName).filter(Boolean).join(', ')}>
            <Tag color="blue">{list.length}</Tag>
          </Tooltip>
        );
      },
    },
    {
      title: 'Status', dataIndex: 'status', width: 100,
      render: (value) => <Tag color={value === 'active' ? 'green' : 'default'}>{value?.toUpperCase()}</Tag>,
    },
    {
      title: 'Actions', width: 140,
      render: (_, record) => (
        <Space>
          <Button type="text" icon={<EyeOutlined />} className="text-blue-600" onClick={() => setViewRecord(record)} />
          <Button type="text" icon={<EditOutlined />} onClick={() => showEdit(record)} />
          <Popconfirm title="Delete this branch?" description="Referenced branches must be deactivated instead." onConfirm={() => remove(record._id)}>
            <Button type="text" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <div className="flex justify-between items-center mb-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-orange-50 flex items-center justify-center">
            <BankOutlined className="text-[#FF5F03] text-xl" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Branch Master</h1>
            <p className="text-sm text-gray-500">Business identities, GST details, fiscal settings, and numbering</p>
          </div>
        </div>
        <Button type="primary" icon={<PlusOutlined />} size="large" onClick={showCreate}>Add Branch</Button>
      </div>

      <Row gutter={16} className="mb-5">
        <Col span={8}><Card size="small"><Statistic title="Total Branches" value={pagination.total} /></Card></Col>
        <Col span={8}><Card size="small"><Statistic title="Active on this page" value={branches.filter((item) => item.status === 'active').length} valueStyle={{ color: '#16a34a' }} /></Card></Col>
        <Col span={8}><Card size="small"><Statistic title="Inactive on this page" value={branches.filter((item) => item.status === 'inactive').length} /></Card></Col>
      </Row>

      <div className="bg-white rounded-lg border border-gray-200">
        <div className="p-4 border-b flex flex-wrap gap-3">
          <Input className="w-72" prefix={<SearchOutlined />} placeholder="Search name, code, GSTIN, city" value={search} onChange={(event) => setSearch(event.target.value)} allowClear />
          <Select className="w-40" placeholder="All statuses" value={status} onChange={setStatus} allowClear options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
          <Button icon={<ReloadOutlined />} onClick={() => load(1, pagination.pageSize)}>Refresh</Button>
        </div>
        <Table
          rowKey="_id"
          columns={columns}
          dataSource={branches}
          loading={loading}
          pagination={{ ...pagination, showSizeChanger: true, showTotal: (total) => `${total} branches` }}
          onChange={(next) => load(next.current, next.pageSize)}
        />
      </div>

      <RecordDetailModal
        open={Boolean(viewRecord)}
        onClose={() => setViewRecord(null)}
        title={`Branch — ${viewRecord?.name || ''}`}
        subtitle={viewRecord?.branchCode}
        sections={viewRecord ? [
          {
            title: 'Identification',
            fields: [
              { label: 'Branch Code', value: viewRecord.branchCode, type: 'code' },
              { label: 'Name', value: viewRecord.name },
              { label: 'Status', value: viewRecord.status, type: 'tag', tagColor: viewRecord.status === 'active' ? 'green' : 'default', alwaysShow: true },
              { label: 'Legal Name', value: viewRecord.legalName, span: 3 },
            ],
          },
          {
            title: 'Statutory',
            fields: [
              { label: 'GSTIN', value: viewRecord.gstin, type: 'code' },
              { label: 'PAN', value: viewRecord.pan, type: 'code' },
              { label: 'State Code', value: viewRecord.stateCode },
            ],
          },
          {
            title: 'Companies',
            fields: [
              {
                label: 'Linked companies',
                span: 3,
                type: 'list',
                value: (viewRecord.companies || [])
                  .map((company) => (company?.tradeName
                    ? `${company.legalName} (${company.tradeName})`
                    : company?.legalName))
                  .filter(Boolean),
              },
            ],
          },
          {
            title: 'Address & Contact',
            fields: [
              { label: 'Address', value: viewRecord.address, span: 3 },
              { label: 'City', value: viewRecord.city },
              { label: 'State', value: viewRecord.state },
              { label: 'PIN Code', value: viewRecord.pinCode },
              { label: 'Phone', value: viewRecord.phone },
              { label: 'Email', value: viewRecord.email },
            ],
          },
          {
            title: 'Defaults',
            fields: [
              {
                label: 'Default Warehouse',
                value: viewRecord.defaultWarehouse?.name || viewRecord.defaultWarehouse?.warehouseCode,
                span: 3,
              },
            ],
          },
        ] : []}
      />

      <Modal title={editing ? 'Edit Branch' : 'Add Branch'} open={open} onCancel={() => setOpen(false)} onOk={save} confirmLoading={saving} width={900} destroyOnHidden>
        <Form form={form} layout="vertical" initialValues={initialValues} className="mt-4">

          {/* ── Company selection first — GST & PAN autofill from a single-company selection ── */}
          <Form.Item
            name="companies"
            label="Companies"
            tooltip="Companies registered under this branch. More than one can trade from the same branch."
            extra="Selecting a single company auto-fills GSTIN and PAN. You can override them below."
          >
            <Select
              mode="multiple"
              allowClear
              showSearch
              optionFilterProp="searchText"
              placeholder="Select one or more companies…"
              maxTagCount="responsive"
              options={companyOptions}
              onChange={(selectedIds) => {
                if (selectedIds.length === 1) {
                  const company = companyOptions.find((opt) => opt.value === selectedIds[0]);
                  if (company) {
                    form.setFieldsValue({
                      gstin: company.gstin || '',
                      pan: company.pan || '',
                    });
                  }
                }
              }}
              optionRender={(option) => (
                <div className="leading-tight">
                  <div className="text-sm text-gray-800">{option.data.legalName}</div>
                  <div className="text-xs text-gray-500">
                    {option.data.tradeName ? `Trade name: ${option.data.tradeName} · ` : ''}
                    {option.data.gstin}
                    {option.data.inactive ? ' · inactive' : ''}
                  </div>
                </div>
              )}
            />
          </Form.Item>

          <Row gutter={16}>
            <Col span={8}><Form.Item name="branchCode" label="Branch Code" rules={[{ required: true }]}><Input placeholder="BLR" /></Form.Item></Col>
            <Col span={16}><Form.Item name="name" label="Branch Name" rules={[{ required: true }]}><Input placeholder="Bengaluru Branch" /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={16}><Form.Item name="legalName" label="Legal / Seller Name"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="status" label="Status"><Select options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="gstin"
                label="GSTIN"
                normalize={normalizeGstinInput}
                rules={[gstinFormRule()]}
                tooltip="Auto-filled from the selected company when only one is chosen. Editable."
              >
                <Input placeholder="e.g. 29ABCDE1234F1Z5" maxLength={15} className="font-mono uppercase" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="pan"
                label="PAN"
                tooltip="Auto-filled from the selected company when only one is chosen. Editable."
              >
                <Input maxLength={10} className="font-mono uppercase" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="address" label="Address">
            <GoogleAddressInput
              placeholder="Start typing address for suggestions..."
              onPlaceSelected={(place) => {
                // Auto-fill city, state, pinCode if available
                if (place.city) form.setFieldsValue({ city: place.city });
                if (place.state) form.setFieldsValue({ state: place.state });
                if (place.pinCode) form.setFieldsValue({ pinCode: place.pinCode });
                // The picked address already carries coordinates, so the delivery
                // radius below has a centre without anyone typing a latitude.
                if (place.coordinates) {
                  form.setFieldsValue({
                    location: { latitude: place.coordinates.lat, longitude: place.coordinates.lng },
                  });
                }
              }}
            />
          </Form.Item>
          <Row gutter={16}>
            <Col span={8}><Form.Item name="city" label="City"><Input /></Form.Item></Col>
            <Col span={10}><Form.Item name="state" label="State"><Select showSearch allowClear options={STATES.map(([code, name]) => ({ value: name, label: name }))} onChange={(value) => form.setFieldValue('stateCode', STATES.find(([, name]) => name === value)?.[0] || '')} /></Form.Item></Col>
            <Col span={6}><Form.Item name="stateCode" label="State Code"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}><Form.Item name="pinCode" label="PIN Code"><Input maxLength={6} /></Form.Item></Col>
            <Col span={8}><Form.Item name="phone" label="Phone"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="email" label="Email" rules={[{ type: 'email' }]}><Input /></Form.Item></Col>
          </Row>
          
          {/* Delivery coverage — the centre and reach used by the storefront
              serviceability check. Optional: with no coordinates the branch keeps
              answering from the pincode list only. */}
          <Card size="small" className="mb-4" title={<span className="text-sm font-medium">Delivery Coverage</span>}>
            <Row gutter={16}>
              <Col span={8}>
                <Form.Item name={['location', 'latitude']} label="Latitude" tooltip="Filled automatically when you pick the address above.">
                  <InputNumber className="w-full" min={-90} max={90} step={0.000001} placeholder="12.971599" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name={['location', 'longitude']} label="Longitude">
                  <InputNumber className="w-full" min={-180} max={180} step={0.000001} placeholder="77.594566" />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item
                  name="deliveryRadiusKm"
                  label="Delivery Radius (km)"
                  tooltip="How far from this branch you deliver. 0 means the radius is not used."
                >
                  <InputNumber className="w-full" min={0} max={500} step={1} placeholder="25" />
                </Form.Item>
              </Col>
            </Row>
            <div className="text-[11px] text-slate-500">
              The storefront measures the distance from these coordinates when a customer shares their
              location, and falls back to the serviceable pincode list when they only type a pincode.
              Leaving the radius at 0 keeps the pincode list as the only rule for this branch.
            </div>
          </Card>

          {/* Google Review Link & Incentive Section */}
          <Card size="small" className="mb-4" title={<span className="text-sm font-medium flex items-center gap-2">⭐ Google Review & Incentive Setup</span>}>
            <Form.Item 
              name="googleReviewLink" 
              label="Google Review Link" 
              tooltip="Direct link for customers to leave a review for this branch"
              extra="Get this link from Google My Business. Example: https://g.page/r/YOUR_PLACE_ID/review"
            >
              <Input placeholder="https://g.page/r/YOUR_PLACE_ID/review" />
            </Form.Item>

            <Divider className="my-3" />

            <Form.Item 
              name={['googleReviewIncentive', 'enabled']} 
              valuePropName="checked"
              className="mb-2"
            >
              <Checkbox>
                <span className="font-medium">Enable Review Collection Incentive</span>
              </Checkbox>
            </Form.Item>

            <Form.Item noStyle shouldUpdate={(prev, curr) => prev.googleReviewIncentive?.enabled !== curr.googleReviewIncentive?.enabled}>
              {({ getFieldValue }) => 
                getFieldValue(['googleReviewIncentive', 'enabled']) ? (
                  <>
                    <Row gutter={16}>
                      <Col span={12}>
                        <Form.Item 
                          name={['googleReviewIncentive', 'amount']} 
                          label="Incentive Amount"
                          rules={[{ required: true, message: 'Enter amount' }]}
                        >
                          <InputNumber 
                            min={0} 
                            className="w-full" 
                            prefix="₹"
                            placeholder="e.g., 50"
                          />
                        </Form.Item>
                      </Col>
                      <Col span={12}>
                        <Form.Item 
                          name={['googleReviewIncentive', 'currency']} 
                          label="Currency"
                          initialValue="INR"
                        >
                          <Select>
                            <Option value="INR">INR (₹)</Option>
                            <Option value="USD">USD ($)</Option>
                            <Option value="EUR">EUR (€)</Option>
                          </Select>
                        </Form.Item>
                      </Col>
                    </Row>
                    <Form.Item 
                      name={['googleReviewIncentive', 'description']} 
                      label="Description"
                    >
                      <Input.TextArea 
                        rows={2} 
                        placeholder="e.g., Incentive for sales executives who collect verified Google reviews"
                      />
                    </Form.Item>
                    <Alert 
                      type="info" 
                      showIcon
                      message="How it works"
                      description="When a customer submits a Google review, the staff/SE who collected it will receive this incentive amount. Mark reviews as complete in Customer Master."
                      className="text-xs"
                    />
                  </>
                ) : null
              }
            </Form.Item>
          </Card>

          <Row gutter={16}>
            <Col xs={24} md={12}><Form.Item name="fiscalYearStartMonth" label="Fiscal Year Start"><Select options={[{ value: 4, label: 'April' }, { value: 1, label: 'January' }]} /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item name="timezone" label="Timezone"><Input /></Form.Item></Col>
          </Row>
          <div className="text-sm font-semibold text-gray-700 mb-2">Inventory alert defaults</div>
          <Row gutter={16}>
            <Col xs={24} md={8}><Form.Item name="minStockFallbackLevel" label="Minimum stock fallback" tooltip="Critical threshold used when a product minimum is not configured." rules={[{ required: true }]}><InputNumber min={0} className="w-full" /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="reorderFallbackLevel" label="Reorder fallback" tooltip="Low-stock threshold used when a product reorder level is not configured." rules={[{ required: true }]}><InputNumber min={1} className="w-full" /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="minimumReorderQuantity" label="Minimum reorder quantity" rules={[{ required: true }]}><InputNumber min={1} className="w-full" /></Form.Item></Col>
          </Row>
          <Alert type="info" showIcon className="mb-4" message="Effective reorder is always at least the effective minimum stock level." />
          <Form.Item name="invoiceTerms" label="Default Invoice Terms"><Input.TextArea rows={2} /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default BranchPage;
