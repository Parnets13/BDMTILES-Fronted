import { useCallback, useEffect, useState } from 'react';
import {
  Alert, App as AntdApp, Button, Card, Col, Form, Input, Modal, Popconfirm, Row, Select, Space,
  Statistic, Switch, Table, Tag, Tooltip,
} from 'antd';
import {
  BankOutlined, DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined,
  ReloadOutlined, SearchOutlined, StarFilled,
} from '@ant-design/icons';
import RecordDetailModal from '../../components/RecordDetailModal.jsx';
import GoogleAddressInput from '../../components/GoogleAddressInput.jsx';
import masterService from '../../services/masterService.js';
import { GST_STATES, derivePan, gstinFormRule, gstStateName, isValidGstin, normalizeGstin, normalizeGstinInput } from '../../utils/gstin.js';
import { useAuth } from '../../context/AuthContext.jsx';

const initialValues = { status: 'active', isDefault: false };

const CompanyPage = () => {
  // Context-aware message so toasts follow the active theme instead of the
  // static API (which cannot read ConfigProvider context).
  const { message } = AntdApp.useApp();
  // Company scope from the header — used to filter the list only, not the add form.
  const { activeCompanyIds, isAllCompanies } = useAuth();
  const [form] = Form.useForm();
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(undefined);
  const [editing, setEditing] = useState(null);
  const [viewRecord, setViewRecord] = useState(null);
  const [open, setOpen] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  // companyId -> branch codes it serves. This is what makes the scope real: the
  // header narrows by these branches, so an unlinked registration shows no data.
  const [branchLinks, setBranchLinks] = useState({});

  useEffect(() => {
    let cancelled = false;
    masterService.getBranches({ limit: 200 })
      .then((response) => {
        if (cancelled) return;
        const map = {};
        (response.data || []).forEach((branch) => {
          (branch.companies || []).forEach((company) => {
            const id = String(company?._id || company);
            if (!map[id]) map[id] = [];
            map[id].push(branch.branchCode || branch.name);
          });
        });
        setBranchLinks(map);
      })
      .catch(() => { if (!cancelled) setBranchLinks({}); });
    return () => { cancelled = true; };
  }, []);

  // PAN and state are typed by hand — no derived previews, no auto-fill, and no
  // validation banners. The GST number is only format-checked on save.

  const load = useCallback(async (page = 1, pageSize = 20) => {
    setLoading(true);
    try {
      const response = await masterService.getCompanies({ page, limit: pageSize, search, status });
      if (response.success) {
        setCompanies(response.data || []);
        setPagination({
          current: response.pagination?.currentPage || page,
          pageSize,
          total: response.pagination?.totalItems || 0,
        });
      }
    } catch (error) {
      message.error(error.message || 'Failed to load companies');
    } finally {
      setLoading(false);
    }
  }, [search, status]);

  useEffect(() => { load(1, pagination.pageSize); }, [load]);

  // Apply header company scope to the list — filter by selected company ids when
  // a specific company is chosen in the header. The add/edit form is unaffected.
  const filteredCompanies = isAllCompanies
    ? companies
    : companies.filter((company) => activeCompanyIds.includes(String(company._id)));

  const showCreate = () => {
    setEditing(null);
    form.setFieldsValue(initialValues);
    setOpen(true);
  };

  const showEdit = async (record) => {
    setEditing(record);
    try {
      const response = await masterService.getCompany(record._id);
      form.setFieldsValue({ ...initialValues, ...(response.data || record) });
      setOpen(true);
    } catch (error) {
      message.error(error.message || 'Failed to load company');
    }
  };

  const closeModal = () => {
    setOpen(false);
    form.resetFields();
    setEditing(null);
  };

  const save = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const payload = { ...values, gstin: normalizeGstin(values.gstin) };
      const response = editing
        ? await masterService.updateCompany(editing._id, payload)
        : await masterService.createCompany(payload);
      if (response.success) {
        message.success(editing ? 'Company updated' : 'Company created');
        closeModal();
        await load(editing ? pagination.current : 1, pagination.pageSize);
      }
    } catch (error) {
      if (!error.errorFields) message.error(error.message || 'Failed to save company');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id) => {
    try {
      const response = await masterService.deleteCompany(id);
      if (response.success) {
        message.success('Company moved to Recycle Bin');
        load(1, pagination.pageSize);
      }
    } catch (error) {
      message.error(error.message || 'Failed to delete company');
    }
  };

  const columns = [
    {
      title: 'Company',
      render: (_, record) => (
        <div>
          <div className="font-semibold text-gray-800 flex items-center gap-2">
            {record.legalName}
            {record.isDefault && (
              <Tag color="gold" icon={<StarFilled />} className="!mr-0">Primary</Tag>
            )}
          </div>
          <div className="text-xs text-gray-500">
            {record.tradeName ? `Trades as ${record.tradeName}` : 'No trade name'}
          </div>
        </div>
      ),
    },
    {
      title: 'GST Number',
      width: 210,
      render: (_, record) => (
        <div>
          <div className="font-mono text-sm text-gray-800">{record.gstin}</div>
          <div className="text-xs text-gray-500">PAN {record.pan || '—'}</div>
        </div>
      ),
    },
    {
      title: 'State',
      width: 160,
      // Plain value, exactly as entered — no state code, no derived comparison.
      render: (_, record) => record.state || '—',
    },
    {
      title: 'Branches',
      width: 150,
      // A GST registration is only usable as a scope once a branch is linked to it;
      // these are the branches whose data the header will show for this GST number.
      render: (_, record) => {
        const linked = branchLinks[String(record._id)] || [];
        if (!linked.length) {
          return <Tooltip title="Link a branch in Branch Master to use this company as a scope"><Tag color="orange">Not linked</Tag></Tooltip>;
        }
        return (
          <Tooltip title={linked.join(', ')}>
            <Tag color="blue">{linked.length} branch{linked.length > 1 ? 'es' : ''}</Tag>
          </Tooltip>
        );
      },
    },
    {
      title: 'Status',
      dataIndex: 'status',
      width: 100,
      render: (value) => <Tag color={value === 'active' ? 'green' : 'default'}>{value?.toUpperCase()}</Tag>,
    },
    {
      title: 'Actions',
      width: 140,
      render: (_, record) => (
        <Space>
          <Button type="text" icon={<EyeOutlined />} className="text-blue-600" onClick={() => setViewRecord(record)} />
          <Button type="text" icon={<EditOutlined />} onClick={() => showEdit(record)} />
          {record.isDefault ? (
            <Tooltip title="Primary company — mark another company primary before deleting">
              <Button type="text" danger disabled icon={<DeleteOutlined />} />
            </Tooltip>
          ) : (
            <Popconfirm
              title="Delete this company?"
              description="It will move to the Recycle Bin and can be restored."
              onConfirm={() => remove(record._id)}
            >
              <Button type="text" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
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
            <h1 className="text-2xl font-bold text-gray-800">Company Master</h1>
            <p className="text-sm text-gray-500">Legal entities, trade names and GST registrations</p>
          </div>
        </div>
        <Button type="primary" icon={<PlusOutlined />} size="large" onClick={showCreate}>Add Company</Button>
      </div>

      <Row gutter={16} className="mb-5">
        <Col span={8}><Card size="small"><Statistic title="Total Companies" value={pagination.total} /></Card></Col>
        <Col span={8}><Card size="small"><Statistic title="Active on this page" value={filteredCompanies.filter((item) => item.status === 'active').length} valueStyle={{ color: '#16a34a' }} /></Card></Col>
        <Col span={8}>
          <Card size="small">
            <Statistic
              title="Primary company"
              value={filteredCompanies.find((item) => item.isDefault)?.tradeName || filteredCompanies.find((item) => item.isDefault)?.legalName || 'Not set'}
              valueStyle={{ fontSize: 18 }}
            />
          </Card>
        </Col>
      </Row>

      <div className="bg-white rounded-lg border border-gray-200">
        <div className="p-4 border-b flex flex-wrap gap-3">
          <Input
            className="w-80"
            prefix={<SearchOutlined />}
            placeholder="Search legal name, trade name, GSTIN, PAN, city"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            allowClear
          />
          <Select
            className="w-40"
            placeholder="All statuses"
            value={status}
            onChange={setStatus}
            allowClear
            options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load(1, pagination.pageSize)}>Refresh</Button>
        </div>
        <Table
          rowKey="_id"
          columns={columns}
          dataSource={filteredCompanies}
          loading={loading}
          pagination={{ ...pagination, showSizeChanger: true, showTotal: (total) => `${total} companies` }}
          onChange={(next) => load(next.current, next.pageSize)}
        />
      </div>

      <RecordDetailModal
        open={Boolean(viewRecord)}
        onClose={() => setViewRecord(null)}
        title={`Company — ${viewRecord?.tradeName || viewRecord?.legalName || ''}`}
        subtitle={viewRecord?.gstin}
        sections={viewRecord ? [
          {
            title: 'Legal identity',
            fields: [
              { label: 'Legal Name', value: viewRecord.legalName, span: 3 },
              { label: 'Trade Name', value: viewRecord.tradeName, span: 2 },
              { label: 'Status', value: viewRecord.status, type: 'tag', tagColor: viewRecord.status === 'active' ? 'green' : 'default', alwaysShow: true },
              { label: 'Primary', value: viewRecord.isDefault, type: 'boolean' },
            ],
          },
          {
            title: 'GST registration',
            fields: [
              { label: 'GSTIN', value: viewRecord.gstin, type: 'code' },
              { label: 'PAN', value: viewRecord.pan, type: 'code' },
              { label: 'State', value: viewRecord.state },
              { label: 'State Code', value: viewRecord.stateCode },
            ],
          },
          {
            title: 'Address & contact',
            fields: [
              { label: 'Address', value: viewRecord.address, span: 3 },
              { label: 'City', value: viewRecord.city },
              { label: 'PIN Code', value: viewRecord.pinCode },
              { label: 'Phone', value: viewRecord.phone },
              { label: 'Email', value: viewRecord.email },
            ],
          },
        ] : []}
      />

      <Modal
        title={
          <div className="flex items-center gap-2">
            <BankOutlined className="text-[#FF5F03]" />
            <span>{editing ? 'Edit Company' : 'Add Company'}</span>
          </div>
        }
        open={open}
        onCancel={closeModal}
        onOk={save}
        okText={editing ? 'Update' : 'Create'}
        confirmLoading={saving}
        width={800}
        centered
        destroyOnHidden
        className="company-modal"
        styles={{ body: { maxHeight: '68vh', overflowY: 'auto', paddingRight: 8 } }}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={initialValues}
          className="mt-3 [&_.ant-form-item]:mb-4"
        >
          {/* ── Primary Company ───────────────────────────────────────── */}
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <StarFilled className="text-amber-500" />
                  <span className="text-sm font-semibold text-amber-800">Primary Company</span>
                </div>
                <p className="text-xs text-amber-700 leading-relaxed">
                  The primary company appears as the default seller on all documents (invoices, POs, letters).
                  Enabling this will demote any other company that is currently primary.
                </p>
              </div>
              <Form.Item name="isDefault" valuePropName="checked" className="!mb-0 shrink-0">
                <Switch checkedChildren="Yes — Primary" unCheckedChildren="No" />
              </Form.Item>
            </div>
          </div>

          {/* ── Legal identity ───────────────────────────────────────── */}
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Legal Identity</div>
          <Row gutter={16}>
            <Col xs={24} md={14}>
              <Form.Item
                name="legalName"
                label="Company Legal Name"
                tooltip="Name as registered with the Registrar / printed on GST certificate"
                rules={[{ required: true, message: 'Legal name is required' }, { max: 200 }]}
              >
                <Input placeholder="e.g. BDM Tiles Private Limited" />
              </Form.Item>
            </Col>
            <Col xs={24} md={10}>
              <Form.Item
                name="tradeName"
                label="Trade Name"
                tooltip="Brand name the business is known by. Leave blank if it matches the legal name."
                rules={[{ max: 200 }]}
              >
                <Input placeholder="e.g. BDM Tiles" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col xs={12} md={8}>
              <Form.Item name="status" label="Status">
                <Select options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
              </Form.Item>
            </Col>
          </Row>

          {/* ── GST registration ─────────────────────────────────────── */}
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3 mt-1">GST Registration</div>
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item
                name="gstin"
                label="GST Number"
                normalize={normalizeGstinInput}
                rules={[{ required: true, message: 'GST number is required' }, gstinFormRule({ required: true })]}
                tooltip="15-character GST registration number. PAN, state and state code are auto-filled when a valid number is entered."
              >
                <Input
                  placeholder="e.g. 29ABCDE1234F1Z5"
                  maxLength={15}
                  className="font-mono uppercase"
                  onChange={(e) => {
                    const val = normalizeGstin(e.target.value);
                    if (isValidGstin(val)) {
                      const stateCode = val.slice(0, 2);
                      const stateName = gstStateName(stateCode);
                      const pan = derivePan(val);
                      form.setFieldsValue({
                        stateCode,
                        ...(stateName ? { state: stateName } : {}),
                        ...(pan ? { pan } : {}),
                      });
                    }
                  }}
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item
                name="pan"
                label="PAN"
                normalize={(value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)}
                tooltip="Auto-filled from the GST number. Editable."
              >
                <Input placeholder="e.g. ABCDE1234F" maxLength={10} className="font-mono uppercase" />
              </Form.Item>
            </Col>
            <Col xs={12} md={6}>
              <Form.Item
                name="stateCode"
                label="State Code"
                tooltip="2-digit GST state code — auto-filled from the GST number and state."
              >
                <Input placeholder="e.g. 29" maxLength={2} className="font-mono" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item name="state" label="State">
                <Select
                  showSearch
                  allowClear
                  placeholder="Select state"
                  optionFilterProp="label"
                  options={GST_STATES.map((s) => ({ value: s.name, label: `${s.name} (${s.code})` }))}
                  onChange={(stateName) => {
                    const found = GST_STATES.find((s) => s.name === stateName);
                    if (found) form.setFieldsValue({ stateCode: found.code });
                    else form.setFieldsValue({ stateCode: '' });
                  }}
                />
              </Form.Item>
            </Col>
          </Row>

          {/* ── Address & contact ────────────────────────────────────── */}
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3 mt-1">Address & Contact</div>
          <Form.Item name="address" label="Registered Address">
            <GoogleAddressInput
              placeholder="Start typing address for suggestions..."
              onPlaceSelected={(place) => {
                if (place.city) form.setFieldsValue({ city: place.city });
                if (place.pinCode) form.setFieldsValue({ pinCode: place.pinCode });
                if (place.state) {
                  const found = GST_STATES.find((s) => s.name === place.state);
                  form.setFieldsValue({
                    state: place.state,
                    ...(found ? { stateCode: found.code } : {}),
                  });
                }
              }}
            />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={12} md={8}><Form.Item name="city" label="City"><Input /></Form.Item></Col>
            <Col xs={12} md={4}><Form.Item name="pinCode" label="PIN Code" rules={[{ pattern: /^[0-9]{0,6}$/, message: 'Must be 6 digits' }]}><Input maxLength={6} /></Form.Item></Col>
            <Col xs={12} md={6}><Form.Item name="phone" label="Phone"><Input maxLength={15} /></Form.Item></Col>
            <Col xs={12} md={6}><Form.Item name="email" label="Email" rules={[{ type: 'email', message: 'Enter a valid email' }]}><Input /></Form.Item></Col>
          </Row>
        </Form>
      </Modal>
    </div>
  );
};

export default CompanyPage;
