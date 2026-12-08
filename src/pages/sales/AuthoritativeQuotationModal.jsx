import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Checkbox, Col, DatePicker, Input, InputNumber, Modal, Row, Select, Space, Switch, Table, Tag, Tooltip, message } from 'antd';
import {
  AppstoreAddOutlined, CheckCircleOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined,
  SafetyCertificateOutlined, ShopOutlined, WarningOutlined, PercentageOutlined, UserOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import api from '../../config/api.js';
import masterService from '../../services/masterService.js';
import salesService from '../../services/salesService.js';
import { ProductImage } from '../../components/ImageLightbox.jsx';
import QuotationProductBrowser from '../../components/sales/QuotationProductBrowser.jsx';
import GoogleAddressInput from '../../components/GoogleAddressInput.jsx';

const activeType = (item) => item?.isActive !== false && item?.status !== 'inactive';
const finiteNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};
const money = (value) => `₹${finiteNumber(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const validityPresets = () => [7, 15, 30, 45, 60, 90].map((days) => ({
  label: `${days} days from today`,
  value: dayjs().add(days, 'day').startOf('day'),
}));
const productIdOf = (item) => item.product?._id || item.product || item.productId || item._id;
const rowsOf = (response) => {
  if (Array.isArray(response?.data)) return response.data;
  return response?.data?.items || response?.data?.rows || response?.data?.products || [];
};
const summaryOf = (response) => {
  const data = response?.data || {};
  return data.summary || data.totals || response?.summary || data;
};

const AuthoritativeQuotationModal = ({ open, onClose, onSuccess, dealerOrderRequestId = null, quotation = null }) => {
  const [dealerTypes, setDealerTypes] = useState([]);
  const [dealerType, setDealerType] = useState(undefined);
  const [scope, setScope] = useState('dealer');
  const [dealers, setDealers] = useState([]);
  const [dealerSearch, setDealerSearch] = useState('');
  const [selectedDealer, setSelectedDealer] = useState(null);
  const [dealerLoading, setDealerLoading] = useState(false);
  const [customer, setCustomer] = useState({ name: '', phone: '', address: '' });
  const [aliasName, setAliasName] = useState('');
  const [browserOpen, setBrowserOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountPct, setDiscountPct] = useState(0);
  const [summary, setSummary] = useState({});
  const [pricing, setPricing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sourceDealerOrderRequest, setSourceDealerOrderRequest] = useState(null);
  const [sourceRequestNumber, setSourceRequestNumber] = useState('');
  const [prefillLoading, setPrefillLoading] = useState(false);
  const [prefillError, setPrefillError] = useState('');
  const [prefillNeedsPreview, setPrefillNeedsPreview] = useState(false);
  const [alreadyLinkedQuotation, setAlreadyLinkedQuotation] = useState(null);
  const [form, setForm] = useState({
    quotationDate: dayjs().format('YYYY-MM-DD'), validUntil: dayjs().add(30, 'day').format('YYYY-MM-DD'),
    freightCharges: 0, loadingCharges: 0, installationCharges: 0, otherCharges: 0,
    remarks: '', termsAndConditions: 'Prices are subject to change. GST extra as applicable.',
  });
  const pricingTimer = useRef(null);
  const previewRequest = useRef(0);
  const prefillRequest = useRef(0);
  const requestMode = Boolean(dealerOrderRequestId);
  // Editing an existing quotation reuses the whole create flow: the same
  // authoritative preview prices every line and the same payload is sent, so
  // there is exactly one pricing path and one set of approval rules.
  const editing = Boolean(quotation?._id);

  const selectedType = dealerTypes.find((type) => type._id === dealerType);
  const targetReady = scope === 'walk_in' ? Boolean(customer.name.trim()) : Boolean(selectedDealer?._id);
  const target = useMemo(() => {
    if (selectedDealer?._id) {
      // Check if selected is a customer (has _isCustomer flag) or a dealer
      if (selectedDealer._isCustomer) {
        // For customers, ONLY return walk_in scope and customerType
        return {
          scope: 'walk_in',
          customerType: selectedDealer._customerType || 'retail',
        };
      } else {
        // For dealers, return dealer scope with dealer ID and optional dealerType
        const dealerTarget = {
          scope: 'dealer',
          dealer: selectedDealer._id,
        };
        if (dealerType) dealerTarget.dealerType = dealerType;
        return dealerTarget;
      }
    } else if (scope === 'dealer' && dealerType) {
      // If no dealer selected yet but dealer type is selected
      return {
        scope: 'dealer',
        dealerType: dealerType,
      };
    }
    
    // Default: use current scope state
    return { scope };
  }, [scope, dealerType, selectedDealer]);
  const pricingLabel = scope === 'walk_in'
    ? `Walk-in retail · ${customer.name || 'customer name required'}`
    : selectedDealer
      ? `${selectedDealer.businessName} · ${selectedDealer.dealerType?.pricingTier || selectedType?.pricingTier || 'configured tier'}`
      : `${selectedType?.name || 'Dealer'} · select a registered customer`;

  useEffect(() => {
    if (!open) return;
    masterService.getDealerTypes({ limit: 200 }).then((response) => {
      if (response.success) {
        const types = (response.data || []).filter(activeType);
        setDealerTypes(types);
        setDealerType((current) => current || types[0]?._id);
      }
    }).catch((error) => message.error(error.message || 'Failed to load Dealer Types'));
  }, [open]);

  useEffect(() => {
    if (!open || !dealerOrderRequestId) return undefined;
    const requestId = ++prefillRequest.current;
    setPrefillLoading(true);
    setPrefillError('');
    setAlreadyLinkedQuotation(null);
    Promise.all([
      salesService.getDealerOrderRequestQuotationPrefill(dealerOrderRequestId),
      salesService.getDealerOrderRequest(dealerOrderRequestId),
    ]).then(([prefillResponse, detailResponse]) => {
      if (requestId !== prefillRequest.current) return;
      if (prefillResponse.alreadyLinked) {
        setAlreadyLinkedQuotation(prefillResponse.data?.quotation || {});
        setSourceRequestNumber(prefillResponse.data?.request?.requestNumber || detailResponse.data?.requestNumber || '');
        return;
      }
      if (!prefillResponse.success || !detailResponse.success) throw new Error('Could not load the approved request.');
      const prefill = prefillResponse.data?.quotation;
      const request = detailResponse.data;
      if (!prefill || !request?.dealer) throw new Error('The approved request returned incomplete quotation details.');
      const dealerSnapshot = request.dealerSnapshot || {};
      const nextDealer = {
        ...request.dealer,
        businessName: request.dealer.businessName || dealerSnapshot.businessName,
        dealerCode: request.dealer.dealerCode || dealerSnapshot.dealerCode,
        mobile: request.dealer.mobile || dealerSnapshot.mobile,
        address: dealerSnapshot.address || request.dealer.address || '',
      };
      const nextDealerType = nextDealer.dealerType?._id || nextDealer.dealerType;
      const snapshots = new Map((request.items || []).map(item => [String(productIdOf(item)), item]));
      const nextItems = (prefill.items || []).map((item, index) => {
        const snapshot = snapshots.get(String(productIdOf(item))) || {};
        return {
          key: `request-${dealerOrderRequestId}-${productIdOf(item)}-${index}`,
          product: productIdOf(item),
          productName: snapshot.productName || snapshot.productCode || 'Product',
          productCode: snapshot.productCode || '',
          productImage: snapshot.productImage || '',
          unit: snapshot.unit || 'Unit',
          quantity: Number(item.quantity),
          sqftPerBox: snapshot.sqftPerBox || null,
          sqft: snapshot.sqftPerBox ? Math.round(Number(item.quantity) * snapshot.sqftPerBox * 100) / 100 : null,
          stockAvailable: 0,
          manualRate: null,
          baseRate: 0,
          effectiveRate: 0,
          minimumSellingRate: 0,
          source: 'Resolving current server pricing…',
          pricingPending: true,
        };
      });
      setScope('dealer');
      setDealerType(nextDealerType);
      setDealers([nextDealer]);
      setSelectedDealer(nextDealer);
      setCustomer({ name: nextDealer.businessName || '', phone: nextDealer.mobile || '', address: nextDealer.address || '' });
      setItems(nextItems);
      setSummary({});
      setSourceDealerOrderRequest(prefill.sourceDealerOrderRequest || dealerOrderRequestId);
      setSourceRequestNumber(prefillResponse.data?.request?.requestNumber || request.requestNumber || '');
      setForm(current => ({ ...current, remarks: prefill.remarks || '' }));
      setPrefillNeedsPreview(true);
    }).catch((error) => {
      if (requestId === prefillRequest.current) setPrefillError(error.message || 'Could not load request prefill.');
    }).finally(() => {
      if (requestId === prefillRequest.current) setPrefillLoading(false);
    });
    return () => { prefillRequest.current += 1; };
  }, [open, dealerOrderRequestId]);

  useEffect(() => {
    if (!open || scope !== 'dealer') { setDealers([]); return undefined; }
    const timer = setTimeout(async () => {
      setDealerLoading(true);
      try {
        // Determine customer type filter based on dealer type name
        const selectedTypeName = (selectedType?.name || '').toLowerCase();
        const customerTypeMap = {
          'retail': 'retail',
          'builder': 'builder', 
          'architect': 'architect',
          'contractor': 'contractor',
        };
        
        let customerTypeFilter = null;
        for (const [keyword, custType] of Object.entries(customerTypeMap)) {
          if (selectedTypeName.includes(keyword)) {
            customerTypeFilter = custType;
            break;
          }
        }
        
        // Load both Dealers and Customers
        const [dealersResponse, customersResponse] = await Promise.all([
          masterService.getDealers({
            search: dealerSearch || '', page: 1, limit: 100, status: 'active',
          }).catch(() => ({ success: false, data: [] })),
          
          // Load customers with optional type filter
          api.get('/customers', {
            params: { 
              search: dealerSearch || '', 
              page: 1, 
              limit: 100, 
              status: 'active',
              customerType: customerTypeFilter || undefined,
            }
          }).catch(() => ({ success: false, data: [] })),
        ]);
        
        const dealersList = dealersResponse.success ? (dealersResponse.data || []) : [];
        const customersList = customersResponse.success ? (customersResponse.data || []) : [];
        
        // Convert customers to dealer-like format
        const formattedCustomers = customersList.map(customer => ({
          _id: customer._id,
          businessName: `${customer.name}${customer.customerType ? ` [${customer.customerType}]` : ''}`,
          dealerCode: customer.customerCode || '',
          mobile: customer.contactNumber,
          gstin: customer.gstin || '',
          address: customer.billingAddress || customer.deliveryAddress || '',
          city: customer.city || '',
          state: customer.state || '',
          dealerType: null,
          _isCustomer: true,
          _customerType: customer.customerType,
        }));
        
        // Combine lists
        let allParties = [...dealersList, ...formattedCustomers];
        
        // Filter by dealer type if selected
        if (dealerType) {
          allParties = allParties.filter(party => {
            if (party._isCustomer) {
              // Show customers only if their type matches or no specific filter
              return !customerTypeFilter || party._customerType === customerTypeFilter;
            }
            // Filter dealers by dealerType
            return (party.dealerType?._id || party.dealerType) === dealerType;
          });
        }
        
        setDealers(allParties);
      } catch (error) { message.error(error.message || 'Failed to load dealers and customers'); }
      finally { setDealerLoading(false); }
    }, dealerSearch ? 300 : 0);
    return () => clearTimeout(timer);
  }, [open, scope, dealerType, selectedType, dealerSearch]);

  const minimalItems = (source) => source.map((item) => ({
    product: productIdOf(item),
    unit: item.unit,
    quantity: Number(item.quantity || 1),
    sqft: item.sqft || undefined,
    // Pass discount percentage as a line-level field if enabled
    ...(discountEnabled && (item.discountPct ?? discountPct) > 0
      ? { discountPct: Number(item.discountPct ?? discountPct) }
      : {}),
    // manualRate removed — rate override replaced by discount%
  }));

  const mergePreview = (source, response) => {
    const resolvedRows = rowsOf(response);
    return source.map((item, index) => {
      const resolved = resolvedRows.find((row) => String(productIdOf(row)) === String(productIdOf(item))) || resolvedRows[index] || {};
      const pricingSnapshot = resolved.pricingSnapshot || {};
      return {
        ...item,
        baseRate: Number(resolved.baseRate ?? pricingSnapshot.baseRate ?? resolved.configuredRate ?? item.baseRate ?? 0),
        effectiveRate: Number(resolved.effectiveRate ?? pricingSnapshot.effectiveRate ?? resolved.finalRate ?? resolved.rate ?? item.effectiveRate ?? 0),
        minimumSellingRate: Number(resolved.minimumSellingRate ?? pricingSnapshot.minimumSellingRate ?? item.minimumSellingRate ?? 0),
        belowMinimum: Boolean(resolved.belowMinimum ?? pricingSnapshot.belowMinimum),
        // The server omits the cost fields entirely for a role without
        // `quotation.cost.view`; the flag lets the row drop the column rather
        // than render the fallback zero as a real base rate.
        costHidden: Boolean(resolved.costHidden ?? pricingSnapshot.costHidden),
        source: resolved.sourceName || resolved.source || pricingSnapshot.sourceName || pricingSnapshot.source || resolved.priceSource || item.source || 'Server pricing',
        lineSubtotal: Number(resolved.lineSubtotal ?? resolved.taxableAmount ?? resolved.subtotal ?? item.lineSubtotal ?? 0),
        taxAmount: Number(resolved.taxAmount ?? resolved.gstAmount ?? item.taxAmount ?? 0),
        lineTotal: Number(resolved.lineTotal ?? resolved.totalAmount ?? resolved.total ?? item.lineTotal ?? 0),
        pricingMessage: resolved.message || resolved.validationMessage || '',
        pricingPending: false,
      };
    });
  };

  const previewAll = useCallback(async (source, showError = true, markPending = true) => {
    if (!source.length) { setSummary({}); return source; }
    const requestId = ++previewRequest.current;
    setPricing(true);
    if (markPending) {
      setItems((current) => current.map((item) => ({ ...item, pricingPending: true })));
    }
    try {
      // Build pricing request - use target.scope (not scope state) to check if walk_in
      const isWalkIn = target.scope === 'walk_in';
      
      const pricingRequest = {
        ...target,
        customerName: isWalkIn ? (customer.name || selectedDealer?.businessName || undefined) : undefined,
        customerPhone: isWalkIn ? (customer.phone || selectedDealer?.mobile || undefined) : undefined,
        customerAddress: isWalkIn ? (customer.address || selectedDealer?.address || undefined) : undefined,
        quotationDate: form.quotationDate,
        freightCharges: Number(form.freightCharges || 0),
        loadingCharges: Number(form.loadingCharges || 0),
        installationCharges: Number(form.installationCharges || 0),
        otherCharges: Number(form.otherCharges || 0),
        items: minimalItems(source),
      };
      
      console.log('[Price Preview] Request:', {
        target,
        isWalkIn,
        selectedDealer: selectedDealer ? {
          _id: selectedDealer._id,
          _isCustomer: selectedDealer._isCustomer,
          _customerType: selectedDealer._customerType,
          businessName: selectedDealer.businessName
        } : null,
        pricingRequest
      });
      
      const response = await salesService.previewQuotationPricing(pricingRequest);
      if (!response.success) throw new Error(response.message || 'Pricing preview failed');
      const merged = mergePreview(source, response);
      if (requestId !== previewRequest.current) return source;
      setItems(merged);
      setSummary(summaryOf(response));
      return merged;
    } catch (error) {
      if (requestId === previewRequest.current) {
        setItems((current) => current.map((item) => ({ ...item, pricingPending: false })));
        if (showError) message.error(error.message || 'Could not resolve authoritative prices');
      }
      throw error;
    } finally { if (requestId === previewRequest.current) setPricing(false); }
  }, [target, selectedDealer, customer.name, customer.phone, customer.address, form.quotationDate, form.freightCharges, form.loadingCharges, form.installationCharges, form.otherCharges]);

  useEffect(() => {
    if (!prefillNeedsPreview || !targetReady || !items.length) return;
    setPrefillNeedsPreview(false);
    previewAll(items).catch(() => {});
  }, [prefillNeedsPreview, targetReady, items, previewAll]);

  const queuePreview = (nextItems) => {
    clearTimeout(pricingTimer.current);
    pricingTimer.current = setTimeout(() => previewAll(nextItems, true, false).catch(() => {}), 800);
  };
  useEffect(() => () => clearTimeout(pricingTimer.current), []);
  useEffect(() => {
    if (items.length) queuePreview(items);
  }, [form.quotationDate, form.freightCharges, form.loadingCharges, form.installationCharges, form.otherCharges, customer.name, customer.phone, customer.address]);

  // Load an existing quotation into the form. Keyed on open plus the quotation
  // id so it runs once per edit session and never overwrites live typing.
  useEffect(() => {
    if (!open || !quotation?._id) return;
    const source = quotation;
    const dealerRecord = source.dealer && typeof source.dealer === 'object' ? source.dealer : null;
    const dealerId = dealerRecord?._id || (typeof source.dealer === 'string' ? source.dealer : null);
    const dealerTypeId = source.dealerType && typeof source.dealerType === 'object'
      ? source.dealerType._id
      : source.dealerType;

    setScope(dealerId ? 'dealer' : 'walk_in');
    setSelectedDealer(
      dealerRecord
        ? { ...dealerRecord, _isCustomer: false }
        : dealerId ? { _id: dealerId, businessName: source.dealerName || '' } : null,
    );
    setDealerSearch(dealerRecord?.businessName || source.dealerName || '');
    if (dealerTypeId) setDealerType(dealerTypeId);
    setAliasName(source.aliasName || '');
    setCustomer({
      name: source.customerName || '',
      phone: source.customerPhone || '',
      address: source.customerAddress || '',
    });
    setForm({
      quotationDate: source.quotationDate ? dayjs(source.quotationDate).format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'),
      validUntil: source.validUntil ? dayjs(source.validUntil).format('YYYY-MM-DD') : dayjs().add(30, 'day').format('YYYY-MM-DD'),
      freightCharges: Number(source.freightCharges || 0),
      loadingCharges: Number(source.loadingCharges || 0),
      installationCharges: Number(source.installationCharges || 0),
      otherCharges: Number(source.otherCharges || 0),
      remarks: source.remarks || '',
      termsAndConditions: source.termsAndConditions || '',
    });
    setDiscountEnabled(false);
    setDiscountPct(0);
    setBrowserOpen(false);
    const mapped = (source.items || []).map((item, index) => {
      const product = item.product && typeof item.product === 'object' ? item.product : null;
      const snapshot = item.pricingSnapshot || {};
      return {
        key: `edit-${item._id || index}`,
        product: product?._id || item.product,
        productName: item.productName || product?.itemName || '',
        productCode: item.productCode || product?.productCode || '',
        productImage: item.productImage || product?.images?.[0] || '',
        unit: item.unit || product?.unit || 'Box',
        quantity: Number(item.quantity || 0),
        sqft: item.sqft ?? product?.sqftPerBox ?? null,
        sqftPerBox: product?.sqftPerBox ?? null,
        boxes: Number(item.boxes || 0),
        pieces: Number(item.pieces || 0),
        mrp: Number(item.mrp || 0),
        baseRate: Number(snapshot.baseRate || 0),
        effectiveRate: Number(item.rate ?? snapshot.effectiveRate ?? 0),
        minimumSellingRate: Number(snapshot.minimumSellingRate || 0),
        lineSubtotal: Number(item.taxableAmount || 0),
        taxAmount: Number(item.gstAmount || 0),
        lineTotal: Number(item.totalAmount || 0),
        source: snapshot.sourceName || snapshot.source || 'Server pricing',
        pricingPending: false,
        outOfStock: Boolean(item.outOfStock),
        stockAtQuotation: item.stockAtQuotation ?? null,
      };
    });
    setItems(mapped);
    setSummary({});
    // Re-price immediately so the totals panel reflects current rules, but stay
    // quiet on failure — saving re-prices and will surface any real error.
    if (mapped.length) previewAll(mapped, false, false).catch(() => {});
  }, [open, quotation?._id]);

  const clearResolvedLines = () => {
    clearTimeout(pricingTimer.current);
    previewRequest.current += 1;
    setPricing(false);
    setBrowserOpen(false);
    setItems([]);
    setSummary({});
  };

  const changeTarget = (value) => {
    clearResolvedLines();
    if (value === 'walk_in') { setScope('walk_in'); setDealerType(undefined); }
    else { setScope('dealer'); setDealerType(value); }
    setSelectedDealer(null);
    setDealerSearch('');
    setAliasName('');
    setCustomer({ name: '', phone: '', address: '' });
  };

  const selectDealer = (dealerId) => {
    clearResolvedLines();
    const nextDealer = dealers.find((dealer) => dealer._id === dealerId) || null;
    setSelectedDealer(nextDealer);
    if (nextDealer) {
      setCustomer({
        name: nextDealer.businessName || '',
        phone: nextDealer.mobile || '',
        address: nextDealer.address || '',
      });
    }
  };

  const addProducts = (products) => {
    const existing = new Set(items.map((item) => String(productIdOf(item))));
    const additions = products.filter((product) => !existing.has(String(product._id))).map((product) => ({
      key: `${product._id}-${Date.now()}-${Math.random()}`,
      product: product._id,
      productName: product.itemName,
      productCode: product.productCode,
      productImage: product.images?.[0] || '',
      unit: product.unit || 'Unit',
      quantity: 1,
      sqft: product.sqftPerBox || null,   // pre-fill sqft = 1 box worth
      sqftPerBox: product.sqftPerBox || null,
      // outOfStock is determined at submit time based on stockAtQuotation vs quantity.
      // Set a sensible initial value: true if stock is 0.
      outOfStock: (product.stockAtQuotation ?? Number(product.stock?.availableQty ?? product.stockAvailable ?? 0)) <= 0,
      stockAtQuotation: product.stockAtQuotation ?? Number(product.stock?.availableQty ?? product.stockAvailable ?? 0),
      stockAvailable: Number(product.stock?.availableQty ?? product.stockAvailable ?? 0),
      stockUnit: product.stock?.displayUnit || product.unit || 'units',
      manualRate: null,
      mrp: Number(product.mrp || 0),
      baseRate: Number(product.baseRate || 0),
      effectiveRate: Number(product.effectiveRate || 0),
      minimumSellingRate: Number(product.minimumSellingRate || 0),
      source: product.sourceName || product.source || 'Resolving…',
      pricingPending: true,
    }));
    const nextItems = [...items, ...additions];
    setItems(nextItems);
    setBrowserOpen(false);
    if (additions.length) previewAll(nextItems).catch(() => {});
  };

  const updateItem = (key, changes) => {
    const nextItems = items.map((item) => item.key === key ? { ...item, ...changes } : item);
    setItems(nextItems);
    // Quantities change line totals and may affect slab pricing, so debounce a
    // fresh authoritative preview for every commercially relevant line edit.
    const priceAffecting = ['product', 'manualRate', 'quantity', 'sqft'].some(field => field in changes);
    if (priceAffecting) queuePreview(nextItems);
  };
  const removeItem = (key) => {
    const nextItems = items.filter((item) => item.key !== key);
    setItems(nextItems);
    if (nextItems.length) queuePreview(nextItems); else setSummary({});
  };

  const reset = () => {
    clearTimeout(pricingTimer.current);
    previewRequest.current += 1;
    prefillRequest.current += 1;
    setSourceDealerOrderRequest(null);
    setSourceRequestNumber('');
    setPrefillLoading(false);
    setPrefillError('');
    setPrefillNeedsPreview(false);
    setAlreadyLinkedQuotation(null);
    setScope('dealer');
    setDealerType(dealerTypes[0]?._id);
    setSelectedDealer(null);
    setDealerSearch('');
    setAliasName('');
    setCustomer({ name: '', phone: '', address: '' });
    setBrowserOpen(false);
    setItems([]);
    setSummary({});
    setDiscountEnabled(false);
    setDiscountPct(0);
    setForm({
      quotationDate: dayjs().format('YYYY-MM-DD'), validUntil: dayjs().add(30, 'day').format('YYYY-MM-DD'),
      freightCharges: 0, loadingCharges: 0, installationCharges: 0, otherCharges: 0,
      remarks: '', termsAndConditions: 'Prices are subject to change. GST extra as applicable.',
    });
  };

  const handleClose = () => { reset(); onClose(); };
  const handleSubmit = async () => {
    const quotationDate = dayjs(form.quotationDate);
    const validUntil = dayjs(form.validUntil);
    if (!quotationDate.isValid() || !validUntil.isValid()) { message.error('Enter valid quotation and validity dates'); return; }
    if (validUntil.startOf('day').isBefore(quotationDate.startOf('day'))) { message.error('Valid until cannot be before quotation date'); return; }
    if (scope === 'dealer' && !selectedDealer) { message.error('Select a registered dealer'); return; }
    if (scope === 'walk_in' && !customer.name.trim()) { message.error('Enter the walk-in customer name'); return; }
    if (!aliasName.trim()) { message.error('Alias name is required'); return; }
    if (!items.length) { message.error('Add at least one product'); return; }
    setSubmitting(true);
    try {
      const pricedItems = await previewAll(items);
      const payload = {
        ...target,
        // Switching an existing dealer quotation to walk-in has to clear both
        // the dealer and the dealer type. Omitting them would leave the stored
        // values attached and the server would price the edit as a dealer sale.
        ...(scope === 'walk_in' ? { dealer: null, dealerType: null } : {}),
        ...(sourceDealerOrderRequest ? { sourceDealerOrderRequest } : {}),
        customerType: scope === 'walk_in' ? 'retail' : undefined,
        customerName: customer.name || undefined,
        customerPhone: customer.phone || undefined,
        customerAddress: customer.address || undefined,
        aliasName: aliasName.trim() || undefined,
        quotationDate: form.quotationDate,
        validUntil: form.validUntil,
        freightCharges: Number(form.freightCharges || 0),
        loadingCharges: Number(form.loadingCharges || 0),
        installationCharges: Number(form.installationCharges || 0),
        otherCharges: Number(form.otherCharges || 0),
        remarks: form.remarks || '',
        termsAndConditions: form.termsAndConditions || '',
        items: minimalItems(pricedItems),
      };
      const response = editing
        ? await salesService.updateQuotation(quotation._id, payload)
        : await salesService.createQuotation(payload);
      if (response.success) {
        message.success(`${response.data?.quotationNumber || 'Quotation'} ${editing ? 'updated' : 'created'}`);
        onSuccess?.();
        handleClose();
      }
    } catch (error) { message.error(error.message || `Failed to ${editing ? 'update' : 'create'} quotation`); }
    finally { setSubmitting(false); }
  };

  const columns = [
    {
      title: 'Product', width: 280, fixed: 'left',
      render: (_, item) => (
        <div className="flex items-center gap-3">
          {item.productImage
            ? <ProductImage src={item.productImage} size="md" />
            : <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-slate-100"><ShopOutlined className="text-slate-300" /></div>}
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-800">{item.productName}</div>
            <div className="text-[10px] text-slate-400">{item.productCode || 'No code'} · {item.unit}</div>
            <div className="text-[10px] text-emerald-600">Branch stock at selection: {Number(item.stockAvailable || 0).toLocaleString('en-IN')} {item.stockUnit || item.unit}</div>
            {item.outOfStock && (
              <div className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-700 border border-amber-300">
                ⏳ Pre-order · No stock at quotation
              </div>
            )}
          </div>
        </div>
      ),
    },
    {
      title: 'Quantity / UOM',
      width: 130,
      render: (_, item) => (
        <div>
          <div className="text-[9px] text-gray-500 font-medium mb-1">Quantity ({item.unit || 'Unit'})</div>
          <InputNumber
            min={0.01}
            step={1}
            value={item.quantity}
            disabled={requestMode}
            onChange={(value) => {
              const qty = value || 1;
              const sqft = /box/i.test(item.unit || '') && item.sqftPerBox
                ? Math.round(qty * item.sqftPerBox * 100) / 100
                : undefined;
              updateItem(item.key, { quantity: qty, ...(sqft !== undefined ? { sqft } : {}) });
            }}
            className="w-full"
          />
        </div>
      ),
    },
    {
      title: 'Price / MRP', width: 200,
      render: (_, item) => (
        <div>
          <div className="text-sm font-bold text-emerald-700">
            {item.pricingPending ? 'Resolving…' : money(item.effectiveRate)}
            <span className="ml-1 text-[10px] font-normal text-slate-400">/ {item.unit || 'unit'}</span>
          </div>
          {item.mrp > 0 && (
            <div className="text-[10px] text-slate-400">
              MRP: <span className="font-semibold text-slate-600">{money(item.mrp)}</span>
              {item.mrp > item.effectiveRate && (
                <span className="ml-1 rounded bg-green-100 px-1 py-0.5 text-[9px] font-bold text-green-700">
                  {Math.round(((item.mrp - item.effectiveRate) / item.mrp) * 100)}% below MRP
                </span>
              )}
            </div>
          )}
          {!item.costHidden && (
            <div className="max-w-44 truncate text-[10px] text-slate-400">
              Base {money(item.baseRate)} · {item.source}
            </div>
          )}
          {!item.costHidden && item.belowMinimum && (
            <Tag color="red" className="mt-1 text-[9px]"><WarningOutlined /> Below minimum · Approval needed</Tag>
          )}
        </div>
      ),
    },
    {
      title: <div className="text-emerald-700">Sq. ft</div>,
      width: 140,
      render: (_, item) => {
        const hasBox = /box/i.test(item.unit || '') && item.sqftPerBox;
        return (
          <div>
            <div className="text-[9px] text-emerald-600 font-medium mb-1">
              {hasBox ? `${item.sqftPerBox} sqft / box` : 'N/A for this unit'}
            </div>
            <InputNumber
              min={0.01}
              step={0.5}
              disabled={requestMode || !hasBox}
              value={
                hasBox
                  ? (item.sqft ?? Math.round(item.quantity * item.sqftPerBox * 100) / 100)
                  : undefined
              }
              onChange={(value) => {
                if (!hasBox) return;
                const sqft = value || 0;
                updateItem(item.key, { sqft, quantity: Math.ceil(sqft / item.sqftPerBox) });
              }}
              className="w-full"
              placeholder={hasBox ? 'enter sqft' : '—'}
              suffix={hasBox ? 'sqft' : undefined}
            />
          </div>
        );
      },
    },
    {
      title: (
        <div className="flex items-center gap-1.5">
          <span>Discount</span>
          <Checkbox
            checked={discountEnabled}
            onChange={(e) => setDiscountEnabled(e.target.checked)}
          />
        </div>
      ),      width: 160,
      render: (_, item) => (
        discountEnabled ? (
          <Space.Compact className="w-full">
            <InputNumber
              min={0} max={100} step={0.5}
              value={item.discountPct ?? discountPct}
              onChange={(value) => updateItem(item.key, { discountPct: value ?? 0 })}
              suffix="%"
              className="w-full"
              placeholder={String(discountPct || 0)}
            />
            {(item.discountPct ?? discountPct) > 0 && (
              <Tooltip title="Remove discount">
                <Button icon={<ReloadOutlined />} onClick={() => updateItem(item.key, { discountPct: 0 })} />
              </Tooltip>
            )}
          </Space.Compact>
        ) : (
          <span className="text-xs text-slate-400">Enable above</span>
        )
      ),
    },
    {
      title: 'Line total', width: 135,
      render: (_, item) => <div><strong>{money(item.lineTotal)}</strong>{item.taxAmount > 0 && <div className="text-[10px] text-slate-400">Tax {money(item.taxAmount)}</div>}</div>,
    },
    { title: '', width: 48, fixed: 'right', render: (_, item) => requestMode ? null : <Button type="text" danger icon={<DeleteOutlined />} onClick={() => removeItem(item.key)} /> },
  ];

  const total = summary.grandTotal ?? summary.total ?? items.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0);

  return (
    <>
      <Modal
        title={(
          <div className="flex items-center justify-between pr-8">
            <div>
              <div className="text-base font-semibold text-gray-800">
                {editing
                  ? `Edit Quotation ${quotation?.quotationNumber || ''}`
                  : requestMode ? `Create Quotation from ${sourceRequestNumber || 'Order Request'}` : 'Create Quotation'}
              </div>
              <div className="mt-0.5 text-xs font-normal text-gray-500">
                {editing
                  ? 'Every line is re-priced on save. If the new pricing falls below the minimum selling rate the quotation returns to approval.'
                  : requestMode
                    ? 'Dealer and requested quantities are locked to the approved request.'
                    : 'Prepare a customer quotation using live branch stock and configured pricing.'}
              </div>
            </div>
            {/* Created-by info — shows the logged-in user creating this quotation */}
            <div className="flex items-center gap-2 rounded-lg bg-gray-50 border border-gray-100 px-3 py-1.5 text-xs text-gray-600 mr-4">
              <UserOutlined className="text-gray-400" />
              <span>Creating as: <strong className="text-gray-800">{window.__bdmCurrentUser?.name || 'You'}</strong></span>
            </div>
          </div>
        )}
        open={open}
        onCancel={handleClose}
        width={1280}
        style={{ top: 12 }}
        styles={{ body: { padding: 0, height: 'calc(100vh - 120px)', overflow: 'hidden', display: 'flex', flexDirection: 'column' } }}
        destroyOnHidden
        footer={null}
      >
        {/* Two-column: scrollable left + sticky right */}
        <div style={{ display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0 }}>

          {/* ── LEFT — scrollable ── */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>

            {/* Alerts */}
            {prefillLoading && <Alert type="info" showIcon message="Loading approved dealer order request…" />}
            {prefillError && <Alert type="error" showIcon message="Could not prepare quotation" description={prefillError} />}
            {alreadyLinkedQuotation && <Alert type="success" showIcon message={`Quotation ${alreadyLinkedQuotation.quotationNumber || ''} already exists`} description={`This request was already linked. Status: ${alreadyLinkedQuotation.status || 'created'}. Close to view it.`} />}
            {requestMode && !prefillError && !alreadyLinkedQuotation && <Alert type="success" showIcon message={`Approved request ${sourceRequestNumber || ''}`} description="Dealer, products and quantities are locked. Rates are recalculated from current server rules." />}

            {/* Customer & pricing audience */}
            <Card size="small" title="Customer & pricing audience">
              <div className="mb-3">
                <div className="mb-1.5 text-xs text-gray-500">Customer type</div>
                <div className="flex flex-wrap gap-2">
                  {dealerTypes.map((type) => (
                    <Button key={type._id} disabled={requestMode}
                      type={scope === 'dealer' && dealerType === type._id ? 'primary' : 'default'}
                      onClick={() => changeTarget(type._id)}
                      className="flex flex-col items-center"
                      style={{ height: 'auto', padding: '4px 14px', lineHeight: 1.3 }}>
                      <span className="text-sm font-medium leading-tight">{type.name}</span>
                      <span className="text-[10px] opacity-50 leading-tight">{type.pricingTier}</span>
                    </Button>
                  ))}
                  <Button disabled={requestMode} type={scope === 'walk_in' ? 'primary' : 'default'} onClick={() => changeTarget('walk_in')}>Walk-in Retail</Button>
                </div>
              </div>
              {scope === 'dealer' ? (
                <>
                  <Row gutter={[12, 8]} align="middle">
                    <Col xs={24} lg={12}>
                      <label htmlFor="quotation-customer" className="mb-1 block text-xs text-gray-500">Registered customer</label>
                      <Select id="quotation-customer" aria-label="Registered customer"
                        showSearch filterOption={false} onSearch={setDealerSearch} loading={dealerLoading}
                        disabled={requestMode} value={selectedDealer?._id} onChange={selectDealer} className="w-full"
                        placeholder={`Search registered ${selectedType?.name || 'dealer'}`}
                        options={dealers.map((d) => ({ value: d._id, label: `${d.businessName} (${d.dealerCode || 'No code'})` }))}
                      />
                    </Col>
                    <Col xs={24} lg={12}>
                      {selectedDealer ? (
                        <div className="rounded-lg border border-green-100 bg-green-50 px-3 py-2">
                          <div className="text-sm font-semibold text-gray-800">{selectedDealer.businessName}</div>
                          <div className="text-xs text-gray-500">{selectedDealer.dealerCode || 'No code'} · {selectedDealer.dealerType?.name || selectedType?.name} · {selectedDealer.dealerType?.pricingTier || selectedType?.pricingTier}</div>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-500">Select a registered customer to enable product browsing.</div>
                      )}
                    </Col>
                  </Row>

                  {/* Alias Name — mandatory */}
                  <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-3">
                    <label htmlFor="quotation-alias" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                      Alias Name
                      <span className="text-red-500">*</span>
                      <span className="font-normal text-gray-400 text-[10px]">shown on the quotation document</span>
                    </label>
                    <Input
                      id="quotation-alias"
                      value={aliasName}
                      onChange={(e) => setAliasName(e.target.value)}
                      placeholder="e.g. site name, project ref or short customer label…"
                      size="middle"
                      status={aliasName.trim() ? '' : 'error'}
                      suffix={
                        aliasName.trim()
                          ? <span className="text-[11px] text-green-600 font-medium">✓ set</span>
                          : <span className="text-[11px] text-red-400 font-medium">required</span>
                      }
                    />
                  </div>
                </>
              ) : (
                <>
                  <Row gutter={[12, 8]}>
                    <Col xs={24} md={8}><label className="mb-1 block text-xs text-gray-500">Customer name *</label><Input value={customer.name} onChange={(e) => setCustomer((c) => ({ ...c, name: e.target.value }))} placeholder="Enter customer name" /></Col>
                    <Col xs={24} md={8}><label className="mb-1 block text-xs text-gray-500">Phone</label><Input value={customer.phone} onChange={(e) => setCustomer((c) => ({ ...c, phone: e.target.value }))} placeholder="Optional" /></Col>
                    <Col xs={24} md={8}>
                      <label className="mb-1 block text-xs text-gray-500">Address</label>
                      <GoogleAddressInput
                        value={customer.address}
                        onChange={(e) => setCustomer((c) => ({ ...c, address: e.target.value }))}
                        singleLine
                        onPlaceSelected={(place) => {
                          setCustomer((c) => ({ ...c, address: place.address }));
                        }}
                      />
                    </Col>
                  </Row>

                  {/* Alias Name — mandatory, same as dealer scope */}
                  <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-3">
                    <label htmlFor="quotation-alias-walkin" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                      Alias Name
                      <span className="text-red-500">*</span>
                      <span className="font-normal text-gray-400 text-[10px]">shown on the quotation document</span>
                    </label>
                    <Input
                      id="quotation-alias-walkin"
                      value={aliasName}
                      onChange={(e) => setAliasName(e.target.value)}
                      placeholder="e.g. site name, project ref or short customer label…"
                      status={aliasName.trim() ? '' : 'error'}
                      suffix={
                        aliasName.trim()
                          ? <span className="text-[11px] text-green-600 font-medium">✓ set</span>
                          : <span className="text-[11px] text-red-400 font-medium">required</span>
                      }
                    />
                  </div>
                </>
              )}
            </Card>

            {/* Quotation details — dates, charges, remarks */}
            <Card size="small" title="Quotation details">
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <label htmlFor="quotation-date" className="mb-1 block text-xs text-gray-500">Quotation date</label>
                  <DatePicker id="quotation-date"
                    value={form.quotationDate && dayjs(form.quotationDate).isValid() ? dayjs(form.quotationDate) : null}
                    format="DD MMM YYYY" allowClear={false} className="w-full"
                    onChange={(v) => { if (!v) return; const d = v.format('YYYY-MM-DD'); setForm((c) => ({ ...c, quotationDate: d, validUntil: dayjs(c.validUntil).isBefore(v, 'day') ? d : c.validUntil })); }}
                  />
                </div>
                <div>
                  <label htmlFor="quotation-valid-until" className="mb-1 block text-xs text-gray-500">Valid until <span className="font-normal text-gray-400">(inclusive)</span></label>
                  <DatePicker id="quotation-valid-until"
                    value={form.validUntil && dayjs(form.validUntil).isValid() ? dayjs(form.validUntil) : null}
                    format="DD MMM YYYY" allowClear={false} className="w-full"
                    presets={validityPresets()}
                    disabledDate={(d) => d.startOf('day').isBefore(dayjs(form.quotationDate).startOf('day'))}
                    onChange={(v) => v && setForm((c) => ({ ...c, validUntil: v.format('YYYY-MM-DD') }))}
                  />
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2 mb-3">
                {[
                  { id: 'q-freight', label: 'Freight', key: 'freightCharges' },
                  { id: 'q-loading', label: 'Loading', key: 'loadingCharges' },
                  { id: 'q-install', label: 'Installation', key: 'installationCharges' },
                  { id: 'q-other',   label: 'Other', key: 'otherCharges' },
                ].map(({ id, label, key }) => (
                  <div key={key}>
                    <label htmlFor={id} className="mb-1 block text-xs text-gray-500">{label}</label>
                    <InputNumber id={id} min={0} prefix="₹" size="small" className="w-full"
                      value={form[key]} onChange={(v) => setForm((c) => ({ ...c, [key]: v || 0 }))} />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="q-remarks" className="mb-1 block text-xs text-gray-500">Remarks</label>
                  <Input.TextArea id="q-remarks" rows={2} value={form.remarks}
                    onChange={(e) => setForm((c) => ({ ...c, remarks: e.target.value }))}
                    placeholder="Internal or customer remarks" />
                </div>
                <div>
                  <label htmlFor="q-terms" className="mb-1 block text-xs text-gray-500">Terms & conditions</label>
                  <Input.TextArea id="q-terms" rows={2} value={form.termsAndConditions}
                    onChange={(e) => setForm((c) => ({ ...c, termsAndConditions: e.target.value }))}
                    placeholder="Terms and conditions" />
                </div>
              </div>
            </Card>

            {/* Quotation items */}
            <Card size="small" styles={{ body: { padding: 0 } }} title="Quotation items" extra={(
              <Button type="primary" icon={<AppstoreAddOutlined />} disabled={!targetReady || requestMode} onClick={() => setBrowserOpen(true)}>
                {requestMode ? `Approved Products (${items.length})` : `Browse Products${items.length ? ` (${items.length})` : ''}`}
              </Button>
            )}>
              <div className="border-b border-gray-100 bg-gray-50 px-3 py-1.5 text-xs text-gray-500">
                {targetReady ? pricingLabel : 'Select the customer and pricing audience before adding products.'}
              </div>
              <Table rowKey="key" columns={columns} dataSource={items} pagination={false} loading={pricing}
                size="small" scroll={{ x: 1300 }}
                locale={{ emptyText: targetReady ? 'No items added. Use Browse Products to select from live branch inventory.' : 'Complete the customer section first.' }}
              />
            </Card>

            <Alert type="warning" showIcon
              message="Stock shown during selection is a branch-wide snapshot. A quotation does not reserve a warehouse, shade or batch." />

          </div>{/* end LEFT */}

          {/* ── RIGHT — sticky summary + actions ── */}
          <div style={{ width: 220, flexShrink: 0, borderLeft: '1px solid #f0f0f0', background: '#fff7ed', display: 'flex', flexDirection: 'column', padding: '16px 16px' }}>

            <div style={{ fontSize: 10, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>Summary</div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6b7280' }}>
                <span>Subtotal</span><span style={{ fontWeight: 600, color: '#111' }}>{money(summary.subtotal ?? summary.taxableAmount)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6b7280' }}>
                <span>Discount</span><span style={{ fontWeight: 600, color: '#111' }}>{money(summary.discountAmount ?? summary.totalDiscount)}</span>
              </div>              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6b7280' }}>
                <span>Tax (GST)</span><span style={{ fontWeight: 600, color: '#111' }}>{money(summary.taxAmount ?? summary.totalTax)}</span>
              </div>
              {(Number(form.freightCharges) + Number(form.loadingCharges) + Number(form.installationCharges) + Number(form.otherCharges)) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#9ca3af', fontSize: 11 }}>
                  <span>Extra charges</span>
                  <span>{money(Number(form.freightCharges) + Number(form.loadingCharges) + Number(form.installationCharges) + Number(form.otherCharges))}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #fed7aa', paddingTop: 12 }}>
                <span style={{ fontWeight: 700, color: '#111', fontSize: 13 }}>Grand total</span>
                <strong style={{ color: '#FF5F03', fontSize: 22, fontWeight: 800 }}>{money(total)}</strong>
              </div>
            </div>

            <p style={{ marginTop: 8, fontSize: 10, color: '#b0b7c3', lineHeight: 1.5 }}>
              Recalculated from the server before creation.
            </p>

            <div style={{ flex: 1 }} />

            {/* ── Global discount control ── */}
            <div className="rounded-lg border border-orange-100 bg-orange-50 p-3 mb-2">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-gray-700 flex items-center gap-1">
                  <PercentageOutlined /> Apply discount to all lines
                </span>
                <Checkbox
                  checked={discountEnabled}
                  onChange={(e) => setDiscountEnabled(e.target.checked)}
                >
                  Enable
                </Checkbox>
              </div>
              {discountEnabled && (
                <div className="flex items-center gap-2">
                  <InputNumber
                    min={0} max={100} step={0.5}
                    value={discountPct}
                    onChange={(value) => {
                      const pct = value ?? 0;
                      setDiscountPct(pct);
                      // Apply to all lines that haven't been individually set
                      setItems((current) =>
                        current.map((item) => ({ ...item, discountPct: pct }))
                      );
                      queuePreview(items);
                    }}
                    suffix="%"
                    className="w-24"
                    placeholder="0"
                  />
                  <span className="text-xs text-gray-500">applied to all products</span>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Button type="primary" icon={<PlusOutlined />} size="large" block
                onClick={handleSubmit} loading={submitting}
                disabled={prefillLoading || Boolean(prefillError) || Boolean(alreadyLinkedQuotation)}
                style={{ background: '#FF5F03', borderColor: '#FF5F03' }}>
                Create Quotation
              </Button>
              <Button block onClick={handleClose}>Cancel</Button>
            </div>

          </div>{/* end RIGHT */}

        </div>{/* end two-column */}
      </Modal>

      <QuotationProductBrowser
        open={browserOpen}
        onClose={() => setBrowserOpen(false)}
        onDone={addProducts}
        target={target}
        pricingLabel={pricingLabel}
        pricingDate={form.quotationDate}
        alreadySelected={items.map((item) => productIdOf(item))}
      />
    </>
  );
};

export default AuthoritativeQuotationModal;
