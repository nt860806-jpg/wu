import React, { useState } from 'react';
import { 
  Search, 
  Package, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  Truck, 
  CreditCard, 
  MapPin, 
  Copy, 
  Check, 
  ArrowRight,
  ShieldCheck,
  Send,
  CircleHelp
} from 'lucide-react';
import { Order, OrderStatus, ShippingBatch } from '../types';
import { PageHeader } from '../components/PageHeader';
import { BRAND_CONFIG } from '../data/mockData';
import { getCampaignSecondPaymentAmount, getCampaignStatusKey, getOrderCampaignStatus, getShippingMethodLabel, groupOrderItemsByCampaign } from '../utils/orderUtils';
import { formatTaipeiDateTime } from '../utils/dateUtils';
import { getProductThumbnailUrl } from '../utils/productImages';
import { getBonusCardChoice } from '../utils/bonusCards';

interface OrderStatusPageProps {
  orders: Order[];
  batches: ShippingBatch[];
  initialSearchQuery?: string;
  onUpdateOrderBankCode: (orderId: string, bankLastFive: string) => void;
}

export const OrderStatusPage: React.FC<OrderStatusPageProps> = ({
  orders,
  batches,
  initialSearchQuery = '',
  onUpdateOrderBankCode,
}) => {
  const [searchInput, setSearchInput] = useState(initialSearchQuery);
  const [searchedOrder, setSearchedOrder] = useState<Order | null>(
    orders.find(o => o.id === initialSearchQuery || o.phone === initialSearchQuery) || orders[0] || null
  );
  const [bankInput, setBankInput] = useState('');
  const [submittingBank, setSubmittingBank] = useState(false);
  const [copiedOrderId, setCopiedOrderId] = useState(false);

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = searchInput.trim().toLowerCase();
    if (!query) return;

    const found = orders.find(
      o => o.id.toLowerCase() === query || o.phone.replace(/[^0-9]/g, '') === query.replace(/[^0-9]/g, '')
    );
    setSearchedOrder(found || null);
  };

  const handleQuickPickOrder = (orderId: string) => {
    setSearchInput(orderId);
    const found = orders.find(o => o.id === orderId);
    if (found) setSearchedOrder(found);
  };

  const handleBankSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchedOrder || !/^[0-9]{5}$/.test(bankInput.trim())) return;
    onUpdateOrderBankCode(searchedOrder.id, bankInput.trim());
    setSubmittingBank(true);
    setTimeout(() => {
      setSubmittingBank(false);
      setBankInput('');
    }, 1500);
  };

  const copyOrderId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedOrderId(true);
    setTimeout(() => setCopiedOrderId(false), 2000);
  };

  const searchedOrderGroups = searchedOrder ? groupOrderItemsByCampaign(searchedOrder.items, searchedOrder.campaign) : [];
  const bonusCardChoice = searchedOrder ? getBonusCardChoice(searchedOrder) : null;
  const hasBonusCardInfo = Boolean(searchedOrder && (
    searchedOrder.bonusCardGroupEntitlementSnapshots
    ||
    searchedOrder.bonusCardGroupChoices
    ||
    searchedOrder.bonusCardEntitledQuantity !== undefined
    || searchedOrder.bonusCardMode
    || searchedOrder.bonusCardPreference
    || searchedOrder.bonusCardMemberOrder?.length
    || searchedOrder.bonusCardNotes
    || searchedOrder.pobPreference
  ));
  const getGroupArrivalFreight = (order: Order, artist: string, campaign: string) => {
    const savedFreight = order.campaignArrivalFreight?.[getCampaignStatusKey(artist, campaign)];
    if (savedFreight) return savedFreight.map(batch => ({ label: batch.shipmentLabel, date: batch.shipmentDate, amount: batch.amount }));
    const batchesById = new Map<string, { label: string; date?: string; amount: number }>();
    order.items.forEach(item => (item.shipmentProgress || []).forEach(progress => {
      if (item.artist !== artist) return;
      if (progress.campaign !== campaign || (!progress.freightAmount && !(progress.shipmentFreightTotal && progress.quantity > 0))) return;
      const current = batchesById.get(progress.shipmentId) || { label: progress.shipmentLabel, date: progress.createdAt, amount: 0 };
      current.amount += progress.freightAmount || 0;
      batchesById.set(progress.shipmentId, current);
    }));
    return Array.from(batchesById.values());
  };
  const getGroupArrivalFreightNote = (order: Order, artist: string, campaign: string, batches: { label: string; date?: string; amount: number }[]) => {
    return [...batches].sort((left, right) => (left.date || '').localeCompare(right.date || '') || left.label.localeCompare(right.label)).map(batch => {
      const date = batch.date ? new Date(batch.date) : null;
      const embeddedDate = batch.label.match(/\d{4}[/-]\d{1,2}[/-]\d{1,2}/)?.[0].replace(/-/g, '/');
      const shortDate = date && !Number.isNaN(date.getTime())
        ? new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Taipei' }).format(date).replace(/-/g, '/')
        : embeddedDate || batch.label.match(/\d{1,2}\/\d{1,2}/)?.[0] || batch.label;
      return `${shortDate}：運費 NT$ ${Math.round(batch.amount).toLocaleString()}`;
    }).join(' + ');
  };

  // Helper for order status badge
  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'cancelled':
        return { text: '訂單已取消', color: 'bg-rose-50 text-rose-800 border-rose-200' };
      case 'order_created':
      case 'pending_payment':
        return { text: '1. 訂單成立 (等待轉帳)', color: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'payment_verifying':
      case 'paid_verifying':
        return { text: '2. 核對完成', color: 'bg-blue-50 text-blue-800 border-blue-200' };
      case 'procuring':
        return { text: '2. 核對完成', color: 'bg-blue-50 text-blue-800 border-blue-200' };
      case 'ordered':
      case 'purchased_official':
        return { text: '3. 已下單 (韓國官網訂單已成立)', color: 'bg-cyan-50 text-cyan-800 border-cyan-200' };
      case 'shipped_kr':
        return { text: '4. 已出貨 (韓國官方倉庫已發貨)', color: 'bg-sky-50 text-sky-800 border-sky-200' };
      case 'warehouse':
        return { text: '5. 集運倉 (已抵達韓國集貨倉裝箱)', color: 'bg-teal-50 text-teal-800 border-teal-200' };
      case 'flight_transit':
      case 'international_transit':
        return { text: '6. 國際航班在途中 (飛機航向台灣)', color: 'bg-purple-50 text-purple-800 border-purple-200' };
      case 'taiwan_customs_sorting':
      case 'domestic_sorting':
        return { text: '7. 抵台品檢理貨 (海關放行・加厚包裝)', color: 'bg-rose-50 text-rose-800 border-rose-200' };
      case 'taiwan_sorting_completed':
        return { text: '8. 理貨完畢', color: 'bg-orange-100 text-orange-900 border-orange-300 font-bold' };
      case 'domestic_shipping':
      case 'shipped':
        return { text: '9. 配送中', color: 'bg-emerald-100 text-emerald-900 border-emerald-300 font-bold' };
      case 'shipment_completed':
        return { text: '10. 出貨完畢 (團務已完成出貨)', color: 'bg-slate-100 text-slate-800 border-slate-300 font-bold' };
      case 'completed':
        return { text: '已順利取件 (團務圓滿完成)', color: 'bg-slate-100 text-slate-800 border-slate-300' };
      default:
        return { text: '進行中', color: 'bg-slate-100 text-slate-700 border-slate-200' };
    }
  };

  const stepsList: { key: string; label: string; desc: string }[] = [
    { key: 'order_created', label: '訂單成立', desc: '下單完成' },
    { key: 'payment_verifying', label: '核對完成', desc: '款項已完成核對' },
    { key: 'ordered', label: '已下單', desc: '官網已訂購' },
    { key: 'shipped_kr', label: '已出貨', desc: '韓方庫存發出' },
    { key: 'warehouse', label: '集運倉', desc: '集運打包' },
    { key: 'flight_transit', label: '國際航班在途中', desc: '航行往台灣' },
    { key: 'taiwan_customs_sorting', label: '抵台品檢理貨', desc: '清關防撞包裝' },
    { key: 'taiwan_sorting_completed', label: '理貨完畢', desc: '台灣端已完成分貨檢查' },
    { key: 'domestic_shipping', label: '配送中', desc: '依訂單方式寄出' },
    { key: 'shipment_completed', label: '出貨完畢', desc: '團務出貨完成' },
  ];

  const getStepActiveIndex = (status: OrderStatus) => {
    switch (status) {
      case 'order_created':
      case 'pending_payment':
        return 0;
      case 'payment_verifying':
      case 'paid_verifying':
        return 1;
      case 'procuring':
        return 1;
      case 'ordered':
      case 'purchased_official':
        return 3;
      case 'shipped_kr':
        return 4;
      case 'warehouse':
        return 5;
      case 'flight_transit':
      case 'international_transit':
        return 6;
      case 'taiwan_customs_sorting':
      case 'domestic_sorting':
        return 7;
      case 'taiwan_sorting_completed':
        return 8;
      case 'domestic_shipping':
      case 'shipped':
      case 'completed':
        return 9;
      case 'shipment_completed':
        return 10;
      default:
        return 1;
    }
  };

  return (
    <div className="space-y-10">
      {/* 每一頁都要有頁面標題與描述 */}
      <PageHeader
        title="會員中心與即時對帳進度查詢"
        description="輸入您的團務訂單編號或訂購人手機號碼，即時查驗款項入帳狀況、提交銀行轉帳後五碼，並可查看二補金額、國際包裹清關及超商物流配送編號。"
        tag="會員中心專區"
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Search Box Card */}
        <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <form onSubmit={handleSearch} className="space-y-3">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
              查詢您的團務訂單
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="輸入訂單編號 (例: TW-2026-8801) 或 手機號碼 (例: 0912345678)"
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500 bg-slate-50/50"
                />
              </div>
              <button
                type="submit"
                className="px-6 py-3 bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-xs shrink-0"
              >
                立即查詢進度
              </button>
            </div>
          </form>

          {/* Demo quick selector */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="text-slate-400">示範快速查詢：</span>
            {orders.slice(0, 3).map(o => (
              <button
                key={o.id}
                type="button"
                onClick={() => handleQuickPickOrder(o.id)}
                className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono text-[11px] transition-colors"
              >
                {o.id} ({o.customerName})
              </button>
            ))}
          </div>
        </div>

        {/* ORDER DETAILS CONTAINER */}
        {searchedOrder ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden divide-y divide-slate-100 space-y-0">
            {/* Header Banner */}
            <div className="p-6 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">訂單編號：</span>
                  <span className="text-base sm:text-lg font-black font-mono text-slate-900">
                    {searchedOrder.id}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyOrderId(searchedOrder.id)}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded hover:bg-slate-200/50"
                    title="複製訂單編號"
                  >
                    {copiedOrderId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  下單時間：{formatTaipeiDateTime(searchedOrder.createdAt)} · 歸屬批次：<strong className="text-rose-600">{searchedOrder.batchCode}</strong>
                </p>
              </div>

              {/* Each theme in a combined order has its own status */}
              <div className="flex flex-wrap justify-end gap-2">
                {searchedOrderGroups.map(group => {
                  const badge = getStatusBadge(getOrderCampaignStatus(searchedOrder, group.artist, group.campaign, batches));
                  return <span key={`${group.artist}-${group.campaign}`} className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border ${badge.color}`}>
                    <span className="w-2 h-2 rounded-full bg-current" />
                    {group.artist}・{group.campaign}：{badge.text}
                  </span>;
                })}
              </div>
            </div>

            {searchedOrder.orderStatus === 'cancelled' ? (
              <div className="p-6 bg-rose-50 border-y border-rose-100">
                <h4 className="font-bold text-rose-900">這筆訂單已取消</h4>
                <p className="text-xs text-rose-800 mt-1">{searchedOrder.cancellationReason || '商品未能購得。請登入會員中心選擇轉為購物金，或自行聯繫官方帳號辦理退款。'}</p>
                {searchedOrder.cancellationStatus === 'wallet_credited' && <p className="text-xs font-bold text-emerald-800 mt-2">已轉入購物金 NT$ {(searchedOrder.walletCreditAmount || 0).toLocaleString()}。</p>}
                {searchedOrder.cancellationStatus === 'awaiting_choice' && searchedOrder.refundEligibleAtCancellation && <p className="text-xs font-bold text-blue-800 mt-2">可選退款金額：NT$ {(searchedOrder.refundAmount ?? searchedOrder.totalAmount ?? 0).toLocaleString()}；請至會員中心選擇處理方式。</p>}
                {searchedOrder.cancellationStatus === 'refund_contact_requested' && <p className="text-xs font-bold text-blue-800 mt-2">已記錄退款需求 NT$ {(searchedOrder.refundAmount ?? searchedOrder.totalAmount ?? 0).toLocaleString()}，請聯繫官方帳號處理。</p>}
                {searchedOrder.cancellationStatus === 'refund_completed' && <p className="text-xs font-bold text-emerald-800 mt-2">已完成退款 NT$ {(searchedOrder.refundAmount ?? searchedOrder.totalAmount ?? 0).toLocaleString()}。</p>}
              </div>
            ) : <>
            {/* Stepper Timeline */}
            <div className="p-6 sm:p-8 space-y-6">
              {searchedOrderGroups.map(group => {
                const campaignStatus = getOrderCampaignStatus(searchedOrder, group.artist, group.campaign, batches);
                const currentActiveIdx = getStepActiveIndex(campaignStatus);
                const badge = getStatusBadge(campaignStatus);
                return <section key={`${group.artist}-${group.campaign}`} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-slate-700">{group.artist}・{group.campaign} 團務進度</h4>
                    <span className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${badge.color}`}>{badge.text}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <div className="min-w-[780px] flex items-center justify-between relative py-2">
                      <div className="absolute top-7 left-8 right-8 h-0.5 bg-slate-200 -z-0" />
                      {stepsList.map((st, idx) => {
                        const isDone = idx < currentActiveIdx;
                        const isCurrent = idx === currentActiveIdx;
                        return <div key={st.key} className="relative z-10 flex flex-col items-center text-center max-w-[84px]">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs transition-all ${isDone ? 'bg-rose-600 text-white shadow-xs' : isCurrent ? 'bg-rose-500 text-white ring-4 ring-rose-100 font-black' : 'bg-white border-2 border-slate-300 text-slate-400'}`}>
                            {isDone ? <Check className="w-4 h-4" /> : idx + 1}
                          </div>
                          <span className={`text-[11px] font-bold mt-2 ${isCurrent ? 'text-rose-600 font-extrabold' : isDone ? 'text-slate-900' : 'text-slate-400'}`}>{st.label}</span>
                          <span className="text-[10px] text-slate-400 leading-tight mt-0.5">{st.desc}</span>
                        </div>;
                      })}
                    </div>
                  </div>
                </section>;
              })}
            </div>

            {/* Bank Last Five Verification Box (if pending or verifying) */}
            <div className="p-6 bg-rose-50/50">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-rose-600" />
                    核對完成狀態：
                    {searchedOrder.bankLastFive ? (
                      <span className="text-rose-700 font-mono font-bold">
                        已登記後五碼【{searchedOrder.bankLastFive}】
                      </span>
                    ) : (
                      <span className="text-amber-700 font-medium">尚未填寫匯款後五碼</span>
                    )}
                  </h4>
                  <p className="text-xs text-slate-500 mt-1">
                    匯款完成後請直接在此提交帳號末 5 碼，團長將於 1-2 天內核帳。商品抵台後將依訂單選擇的寄送方式安排配送。
                  </p>
                </div>

                {/* Inline form to submit/update last 5 */}
                <form onSubmit={handleBankSubmit} className="flex items-center gap-2 w-full sm:w-auto">
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    pattern="[0-9]{5}"
                    maxLength={5}
                    placeholder="輸入 5 位數字"
                    value={bankInput}
                    onChange={e => setBankInput(e.target.value.replace(/\D/g, '').slice(0, 5))}
                    className="w-28 px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-mono focus:outline-rose-500"
                  />
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    {submittingBank ? <Check className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                    <span>{submittingBank ? '已更新！' : '提交核帳'}</span>
                  </button>
                </form>
              </div>
            </div>
            </>}

            {/* Items Ordered List */}
            <div className="p-6 space-y-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                本筆訂單明細 (共 {searchedOrder.items.length} 項)
              </h4>
              <div className="space-y-4">
                {searchedOrderGroups.map(group => {
                  const badge = getStatusBadge(getOrderCampaignStatus(searchedOrder, group.artist, group.campaign, batches));
                  return (
                  <section key={`${group.artist}-${group.campaign}`} className="rounded-xl border border-slate-200 overflow-hidden">
                    <h5 className="px-3 py-2 bg-slate-50 text-xs font-bold text-slate-700 flex flex-wrap items-center justify-between gap-2">
                      <span>{group.artist}・{group.campaign}</span>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] ${badge.color}`}>{badge.text}</span>
                    </h5>
                    <div className="divide-y divide-slate-100 px-3">
                      {group.items.map((item, idx) => (
                        <div key={`${item.title}-${idx}`} className="py-3 flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <img
                              src={getProductThumbnailUrl(item.imageUrl)}
                              alt={item.title}
                              className="w-12 h-12 rounded-lg object-cover bg-slate-100 border border-slate-200 shrink-0"
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              decoding="async"
                            />
                            <div>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                {item.artist}
                              </span>
                              <h5 className="text-xs sm:text-sm font-semibold text-slate-900 mt-0.5">
                                {item.title}
                              </h5>
                              <div className="flex flex-wrap items-center gap-2 mt-1">
                                {item.selectedMember && (
                                  <span className="text-[11px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                                    成員款式：<strong className="text-slate-800">{item.selectedMember}</strong>
                                  </span>
                                )}
                                {(item.shipmentProgress || []).map(progress => (
                                  <span key={progress.shipmentId} className="inline-flex flex-col gap-0.5 text-[11px] text-violet-800 bg-violet-50 px-2 py-0.5 rounded border border-violet-200">
                                    <span>{getStatusBadge(progress.statusCode).text.replace(/^\d+\.\s*/, '')}：{progress.quantity} 件</span>
                                    {(progress.freightAmount || progress.shipmentFreightTotal) ? <span className="text-amber-800">{progress.shipmentLabel}運費：NT$ {(progress.freightAmount || 0).toLocaleString()}</span> : null}
                                  </span>
                                ))}
                                {item.deliveryStatus && <span className="text-[11px] text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">{getStatusBadge(item.deliveryStatus).text.replace(/^\d+\.\s*/, '')}</span>}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs text-slate-500">數量：{item.quantity}</div>
                            <div className="text-xs sm:text-sm font-bold text-slate-900 font-mono">
                              NT$ {(item.price * item.quantity).toLocaleString()}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );})}
              </div>
            </div>

            {hasBonusCardInfo && bonusCardChoice && (
              <div className="px-6 sm:px-8 pb-5">
                <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-1.5 text-xs sm:text-sm">
                  <h4 className="font-bold text-amber-900">官方特典／滿額小卡</h4>
                  {searchedOrder.bonusCardGroupChoices ? (Object.entries(searchedOrder.bonusCardGroupChoices) as [string, NonNullable<Order['bonusCardGroupChoices']>[string]][]).map(([groupId, choice]) => <div key={groupId} className="space-y-0.5"><p className="text-slate-700">特典組：<strong className="text-amber-900">{choice.groupName || '特典組'}</strong>・符合 <strong className="text-amber-900">{choice.entitledQuantity} 張</strong></p><p className="text-slate-700">選擇模式：<strong className="text-amber-900">{choice.mode === 'all_members' ? '全成員（全本命）' : choice.mode === 'sealed' ? '不代拆（可排志願）' : '排志願序'}</strong></p><p className="text-slate-700">滿額卡志願順序：<strong className="text-amber-900">{choice.memberOrder?.length ? choice.memberOrder.join(' ＞ ') : '尚未填寫'}</strong></p>{choice.receivedMembers?.length ? <p className="text-slate-700">實際配卡：<strong className="text-emerald-800">{choice.receivedMembers.join(' ＞ ')}</strong>{choice.unassignedQuantity ? `・尚缺 ${choice.unassignedQuantity} 張` : ''}</p> : null}{choice.notes && <p className="text-slate-700">特典備註：<strong className="text-amber-900">{choice.notes}</strong></p>}</div>) : <>
                  {searchedOrder.bonusCardEntitledQuantity !== undefined && (
                    <p className="text-slate-700">符合滿額張數：<strong className="text-amber-900">{searchedOrder.bonusCardEntitledQuantity} 張</strong></p>
                  )}
                  <p className="text-slate-700">選擇模式：<strong className="text-amber-900">{bonusCardChoice.mode === 'all_members' ? '全成員（全本命）' : bonusCardChoice.mode === 'sealed' ? '不代拆（可排志願）' : '排志願序'}</strong></p>
                  <p className="text-slate-700">滿額卡志願順序：<strong className="text-amber-900">{bonusCardChoice.memberOrder.length ? bonusCardChoice.memberOrder.join(' ＞ ') : '尚未填寫'}</strong></p>
                  {bonusCardChoice.notes && <p className="text-slate-700">特典備註：<strong className="text-amber-900">{bonusCardChoice.notes}</strong></p>}
                  </>}
                  {(Object.entries(searchedOrder.bonusCardGroupEntitlementSnapshots || {}) as [string, NonNullable<Order['bonusCardGroupEntitlementSnapshots']>[string]][]).filter(([groupId]) => !searchedOrder.bonusCardGroupChoices?.[groupId]).map(([groupId, snapshot]) => <p key={groupId} className="text-slate-700">特典組：<strong className="text-amber-900">{snapshot.groupName || '特典組'}</strong>・符合 <strong className="text-amber-900">{snapshot.newlyEntitledQuantity} 張</strong>・{snapshot.fulfillmentMode === 'fixed' ? '固定贈送' : '隨機贈送'}</p>)}
                  {searchedOrder.notes && <p className="text-slate-700">訂單備註：<strong className="text-slate-900 whitespace-pre-wrap">{searchedOrder.notes}</strong></p>}
                </section>
              </div>
            )}

            {searchedOrder.cancelledItems?.length ? (
              <div className="px-6 sm:px-8 pb-5">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2">
                  <h4 className="text-xs font-bold text-amber-900">已取消品項・購物金處理</h4>
                  {searchedOrder.cancelledItems.map((cancelled, index) => (
                    <div key={cancelled.requestId || index} className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/70 pt-2 text-xs">
                      <span className="text-slate-700">{cancelled.item.title}{cancelled.item.selectedMember ? `・${cancelled.item.selectedMember}` : ''} × {cancelled.item.quantity}</span>
                      {cancelled.resolutionStatus === 'awaiting_choice' ? <strong className="text-amber-900">等待會員選擇處理方式（可轉購物金 NT$ {(cancelled.itemAmount || cancelled.item.price * cancelled.item.quantity).toLocaleString()}）</strong>
                        : cancelled.resolutionStatus === 'refund_contact_requested' ? <strong className="text-blue-800">會員已選擇聯繫官方退款 NT$ {(cancelled.refundAmount || 0).toLocaleString()}</strong>
                          : cancelled.resolutionStatus === 'refund_completed' ? <strong className="text-emerald-800">已完成退款 NT$ {(cancelled.refundAmount || 0).toLocaleString()}</strong>
                            : cancelled.resolutionStatus === 'cancelled_unpaid' ? <strong className="text-slate-600">未付款取消{cancelled.walletCreditAmount > 0 ? `・已退購物金 NT$ ${cancelled.walletCreditAmount.toLocaleString()}` : ''}</strong>
                              : <strong className="text-emerald-800">轉入購物金 NT$ {cancelled.walletCreditAmount.toLocaleString()}</strong>}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Recipient & Logistics Summary */}
            <div className="p-6 bg-slate-50/50 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs text-slate-600">
              <div className="space-y-1.5">
                <div className="font-bold text-slate-900 flex items-center gap-1 mb-2">
                  <MapPin className="w-3.5 h-3.5 text-rose-500" />
                  <span>訂購人與配送方式：</span>
                </div>
                <p>訂購姓名：<strong className="text-slate-900">{searchedOrder.customerName}</strong></p>
                {searchedOrder.socialNickname && (
                  <p>社群暱稱：<strong className="text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">{searchedOrder.socialNickname}</strong></p>
                )}
                <p>手機號碼：<strong className="text-slate-900 font-mono">{searchedOrder.phone}</strong></p>
                <p>寄送方式：<strong className="text-emerald-700 font-medium">{getShippingMethodLabel(searchedOrder.shippingMethod, searchedOrder.shippingMethodOther)}</strong></p>
              </div>

              <div className="space-y-1.5">
                <div className="font-bold text-slate-900 flex items-center gap-1 mb-2">
                  <CreditCard className="w-3.5 h-3.5 text-rose-500" />
                  <span>金額與二補說明：</span>
                </div>
                <div className="flex justify-between">
                  <span>商品金額（折抵前）：</span>
                  <span className="font-mono">NT$ {searchedOrder.subtotal.toLocaleString()}</span>
                </div>
                {(searchedOrder.shippingDeductionAmount || 0) > 0 && <div className="flex justify-between text-amber-800">
                  <span>含運定價扣除（留作二補賣貨便運費）：</span>
                  <span className="font-mono">- NT$ {(searchedOrder.shippingDeductionAmount || 0).toLocaleString()}</span>
                </div>}
                {(searchedOrder.shippingEnhancementFee || 0) > 0 && <div className="flex justify-between text-indigo-800">
                  <span>加強出貨（{searchedOrder.shippingEnhancementLevel === 'small' ? '小' : searchedOrder.shippingEnhancementLevel === 'medium' ? '中' : '大'}）：</span>
                  <span className="font-mono">+ NT$ {(searchedOrder.shippingEnhancementFee || 0).toLocaleString()}</span>
                </div>}
                <div className="flex justify-between text-emerald-800">
                  <span>購物金折抵：</span>
                  <span className="font-mono">- NT$ {(searchedOrder.walletCreditApplied || 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-200">
                  <span>實際應付金額：</span>
                  <span className="font-mono text-rose-600">NT$ {searchedOrder.totalAmount.toLocaleString()}</span>
                </div>
                {searchedOrderGroups.map(group => {
                  const baseAmount = getCampaignSecondPaymentAmount(searchedOrder, group.artist, group.campaign);
                  const arrivalFreight = getGroupArrivalFreight(searchedOrder, group.artist, group.campaign);
                  const arrivalFreightTotal = arrivalFreight.reduce((sum, batch) => sum + batch.amount, 0);
                  const amount = baseAmount + arrivalFreightTotal;
                  return amount > 0 ? <div key={`${group.artist}-${group.campaign}`} className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-900">
                    <div className="flex justify-between items-center gap-2 font-bold"><span className="inline-flex items-center gap-1">{arrivalFreightTotal > 0 ? '二補運費總計' : `${group.campaign} 二補 (賣貨便)`}：{arrivalFreightTotal > 0 && <details className="group relative inline-flex"><summary className="list-none cursor-pointer"><CircleHelp size={13} aria-label="二補運費說明" className="text-amber-700" /></summary><span className="absolute left-0 top-5 z-20 w-56 rounded-lg border border-amber-200 bg-white p-2 text-[11px] font-normal leading-relaxed text-slate-700 shadow-lg">因本訂單商品分拆不同批次到貨，二補運費為各批次累加之總和。</span></details>}</span><span className="font-mono text-sm text-amber-700">NT$ {amount.toLocaleString()}</span></div>
                    {arrivalFreightTotal > 0 && <div className="mt-1 text-[11px] font-medium text-amber-800">明細：{getGroupArrivalFreightNote(searchedOrder, group.artist, group.campaign, arrivalFreight)}</div>}
                  </div> : null;
                })}
                <div className="p-2.5 bg-slate-100 rounded-lg text-[11px] text-slate-600 space-y-1 mt-2">
                  <p className="font-semibold text-slate-800">📌 跟團須知：</p>
                  <p>• 先匯總金額，二補開賣貨便收取國際與國內物流費。</p>
                  <p>• 退款如有海外手續費需扣除後退款。</p>
                  <p>• 匯款後 1-2 天內完成對帳，不提供自取服務。</p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 space-y-3">
            <AlertCircle className="w-10 h-10 text-slate-300 mx-auto" />
            <h4 className="text-base font-semibold text-slate-800">查無此訂單</h4>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              請檢查您輸入的訂單編號或手機號碼是否正確。若仍有疑問，請隨時點擊客服洽詢。
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
