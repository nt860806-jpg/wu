import React, { useEffect, useState } from 'react';
import { 
  MessageSquare, 
  Mail, 
  MapPin, 
  Clock, 
  Send, 
  Check, 
  HelpCircle, 
  ChevronDown, 
  ExternalLink,
  ShieldCheck,
  Instagram,
  Sparkles,
  Copy
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { BRAND_CONFIG, THREADS_PROFILE_URL } from '../data/mockData';
import { ActivePage, Product, UserProfile } from '../types';
import { isProductAvailable, supabase } from '../lib/supabase';
import { formatTaipeiDateTime } from '../utils/dateUtils';

interface MemberInquiry {
  id: number;
  category: string;
  order_id: string | null;
  message: string;
  status: 'new' | 'resolved';
  created_at: string;
  admin_reply: string | null;
  replied_at: string | null;
}

interface ContactPageProps {
  onNavigate: (page: ActivePage) => void;
  products: Product[];
  currentUser: UserProfile;
  onInquiryNotificationsRead: () => void;
}

export const ContactPage: React.FC<ContactPageProps> = ({
  onNavigate,
  products,
  currentUser,
  onInquiryNotificationsRead,
}) => {
  const [category, setCategory] = useState('匯款對帳與後五碼核對');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [inquiryAccessCode, setInquiryAccessCode] = useState('');
  const [memberInquiries, setMemberInquiries] = useState<MemberInquiry[]>([]);
  const [isLoadingMemberInquiries, setIsLoadingMemberInquiries] = useState(false);
  const [memberInquiryError, setMemberInquiryError] = useState('');

  const [expandedFaq, setExpandedFaq] = useState<number | null>(0);

  useEffect(() => {
    if (!currentUser.isLoggedIn) {
      setMemberInquiries([]);
      return;
    }
    let active = true;
    const loadMyInquiries = async (showLoading = false) => {
      if (showLoading) setIsLoadingMemberInquiries(true);
      const { data, error } = await supabase.rpc('list_my_contact_inquiries');
      if (!active) return;
      if (showLoading) setIsLoadingMemberInquiries(false);
      if (error) {
        setMemberInquiryError('諮詢紀錄載入失敗，請重新整理頁面再試。');
        return;
      }
      setMemberInquiryError('');
      setMemberInquiries((data || []) as MemberInquiry[]);
      onInquiryNotificationsRead();
    };
    void loadMyInquiries(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadMyInquiries();
    }, 120_000);
    const reloadOnFocus = () => void loadMyInquiries();
    window.addEventListener('focus', reloadOnFocus);
    const reloadWhenVisible = () => {
      if (document.visibilityState === 'visible') void loadMyInquiries();
    };
    document.addEventListener('visibilitychange', reloadWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', reloadOnFocus);
      document.removeEventListener('visibilitychange', reloadWhenVisible);
    };
  }, [currentUser.email, currentUser.isLoggedIn]);

  const activeGroupOptions = Array.from(new Map<string, { value: string; artist: string; campaign: string }>(
    products
      .filter(isProductAvailable)
      .map(product => {
        const value = `${product.artist}・${product.campaign}`;
        return [value, { value, artist: product.artist, campaign: product.campaign }] as const;
      })
  ).values());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || !message.trim()) return;

    setIsSubmitting(true);
    setSubmitError('');
    const { data, error } = await supabase.rpc('submit_contact_inquiry', {
      p_category: category,
      p_name: name.trim(),
      p_phone: phone.trim(),
      p_order_id: selectedGroup ? `團次：${selectedGroup}` : '',
      p_message: message.trim(),
    });
    setIsSubmitting(false);
    if (error) {
      setSubmitError('送出失敗，請稍後再試，或直接透過 LINE 聯絡團長。');
      return;
    }

    const createdInquiry = Array.isArray(data) ? data[0] : data;
    if (!createdInquiry?.access_token) {
      setSubmitError('諮詢已送出，但查詢碼建立失敗。請保留姓名與電話，並透過 LINE 聯絡團長。');
      return;
    }

    setSubmitted(true);
    setInquiryAccessCode(createdInquiry.access_token);
    setName('');
    setPhone('');
    setSelectedGroup('');
    setMessage('');
    if (currentUser.isLoggedIn) {
      const { data: inquiryData, error: inquiryError } = await supabase.rpc('list_my_contact_inquiries');
      if (inquiryError) {
        setMemberInquiryError('諮詢已送出，但紀錄讀取失敗；請重新整理頁面再試。');
      } else {
        setMemberInquiryError('');
        setMemberInquiries((inquiryData || []) as MemberInquiry[]);
        onInquiryNotificationsRead();
      }
    }
  };

  return (
    <div className="space-y-12">
      {/* 每一頁都要有頁面標題與描述 */}
      <PageHeader
        title="聯絡團長客服與常見問題解答 (FAQ)"
        description="有任何關於匯款對帳、更改超商取貨門市、拆封包裝疑問或專屬周邊代購需求？歡迎透過 LINE 官方帳號、Threads 社群或客服表單隨時與我們聯繫。"
        tag="團務客服中心"
        actionText={currentUser.isLoggedIn ? '查看我的全部訂單' : '查詢單筆訂單'}
        onActionClick={() => onNavigate(currentUser.isLoggedIn ? 'login' : 'order-status')}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        {/* COMMUNICATION CHANNELS GRID */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs text-slate-400">最即時一對一諮詢</span>
              <h4 className="text-base font-bold text-slate-900">LINE 官方帳號</h4>
              <p className="text-sm font-mono text-emerald-700 font-bold mt-1">
                @278mcove
              </p>
            </div>
            <a
              href="https://line.me/R/ti/p/@278mcove"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-slate-700 hover:text-emerald-700 font-semibold"
            >
              <span>點擊加入 LINE 諮詢</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold">
              <span className="font-mono text-sm">@</span>
            </div>
            <div>
              <span className="text-xs text-slate-400">官方公告與即時動態</span>
              <h4 className="text-base font-bold text-slate-900">Threads 社群</h4>
              <p className="text-sm font-mono text-slate-900 font-bold mt-1">
                {BRAND_CONFIG.contact.threads}
              </p>
            </div>
            <a
              href={THREADS_PROFILE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-slate-700 hover:text-slate-900 font-semibold"
            >
              <span>前往追蹤 Threads</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-800 flex items-center justify-center font-bold">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs text-slate-400">在線服務與理貨時段</span>
              <h4 className="text-base font-bold text-slate-900">客服服務時間</h4>
              <p className="text-xs text-slate-800 font-bold mt-1">
                週一至週日 11:00 - 21:00
              </p>
            </div>
            <span className="text-[11px] text-slate-500 block">
              對帳速度：匯款後 1-2 天內完成對帳
            </span>
          </div>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200/80">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900">我的團務諮詢紀錄</h3>
              <p className="text-xs text-slate-500 mt-0.5">您的諮詢與團長回覆會顯示在這裡。</p>
            </div>
          </div>

          {!currentUser.isLoggedIn ? (
            <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">登入會員後，這裡會顯示您提交的諮詢紀錄與回覆。</p>
          ) : isLoadingMemberInquiries ? (
            <p className="rounded-2xl border border-slate-200 p-6 text-center text-sm text-slate-500">正在載入諮詢紀錄…</p>
          ) : memberInquiryError ? (
            <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-700">{memberInquiryError}</p>
          ) : memberInquiries.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">目前沒有諮詢紀錄。</p>
          ) : (
            <div className="space-y-3">
              {memberInquiries.map(inquiry => (
                <details key={inquiry.id} className="group rounded-2xl border border-slate-200 bg-white">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-rose-50 px-2 py-1 text-xs font-bold text-rose-700">{inquiry.category}</span>
                      <span className={`rounded-full px-2 py-1 text-[11px] font-bold ${inquiry.admin_reply ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{inquiry.admin_reply ? '團長已回覆' : '等待回覆'}</span>
                    </div>
                    <span className="flex items-center gap-2 text-xs text-slate-500">
                      {formatTaipeiDateTime(inquiry.created_at)}
                      <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                    </span>
                  </summary>
                  <div className="space-y-3 border-t border-slate-100 p-4 sm:p-5">
                    {inquiry.order_id && <p className="text-xs text-slate-500">關聯團次：{inquiry.order_id.replace(/^團次：/, '')}</p>}
                    <p className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm leading-relaxed text-slate-700">{inquiry.message}</p>
                    {inquiry.admin_reply && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                        <p className="text-xs font-bold text-emerald-800">團長回覆{inquiry.replied_at ? `・${formatTaipeiDateTime(inquiry.replied_at)}` : ''}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{inquiry.admin_reply}</p>
                      </div>
                    )}
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>

        {/* CONTACT FORM & FAQ SPLIT SECTION */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* LEFT CONTACT FORM (6 cols) */}
          <div className="lg:col-span-6 bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                線上團務諮詢表單
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                若有訂單個別問題，請盡可能附上您的訂單編號以利快速為您調閱
              </p>
            </div>

            {submitted && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs">
                <p className="flex items-center gap-2 font-semibold"><Check className="w-4 h-4" />諮詢訊息已送出，請保存查詢碼；登入會員後可在會員中心查看團長回覆。</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="rounded-lg border border-emerald-200 bg-white px-2 py-1 font-mono">{inquiryAccessCode}</code>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(inquiryAccessCode)} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 font-bold hover:bg-emerald-100"><Copy className="h-3 w-3" />複製查詢碼</button>
                </div>
              </div>
            )}
            {submitError && <p role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">{submitError}</p>}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  問題分類 <span className="text-rose-500">*</span>
                </label>
                <select
                  value={category}
                  onChange={e => setCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-rose-500 font-medium"
                >
                  <option value="匯款對帳與後五碼核對">匯款對帳與後五碼核對</option>
                  <option value="更換超商取件門市">更換超商取件門市 (發貨前)</option>
                  <option value="包裝防撞與瑕疵退換回報">包裝防撞與瑕疵退換回報</option>
                  <option value="特殊周邊代購代尋許願">特殊周邊代購代尋許願</option>
                  <option value="其他團務合作事宜">其他團務合作事宜</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    您的稱呼 / 姓名 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="例：林佩儀"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    手機號碼 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="例：0912345678"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  關聯團次 (選填)
                </label>
                <select
                  value={selectedGroup}
                  onChange={e => setSelectedGroup(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-rose-500 font-medium"
                >
                  <option value="">請選擇目前開放的團次（選填）</option>
                  {activeGroupOptions.map(group => (
                    <option key={group.value} value={group.value}>{group.artist}・{group.campaign}</option>
                  ))}
                </select>
                {activeGroupOptions.length === 0 && <p className="mt-1 text-[11px] text-slate-500">目前沒有開放中的團次，仍可直接描述問題。</p>}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  留言內容詳細說明 <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder="請詳述您的問題或需求，若為更換門市請直接附上欲更改的門市名稱與 6 碼店號。"
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-rose-200 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>{isSubmitting ? '送出中…' : '發送線上諮詢表單'}</span>
              </button>
            </form>
          </div>

          {/* RIGHT FAQ ACCORDION (6 cols) */}
          <div className="lg:col-span-6 space-y-4">
            <div>
              <span className="text-xs font-bold text-rose-600 uppercase tracking-wider bg-rose-50 px-3 py-1 rounded-full border border-rose-200/60">
                FAQ KNOWLEDGE BASE
              </span>
              <h3 className="text-xl font-bold text-slate-900 mt-2">
                跟團常見問與答 (新手 ONCE 必讀)
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                整理了大家最常詢問的二補、退款與拆卡機制
              </p>
            </div>

            <div className="space-y-3 pt-1">
              {BRAND_CONFIG.faqs.map((faq, idx) => {
                const isOpen = expandedFaq === idx;
                return (
                  <div
                    key={idx}
                    className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs transition-all"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedFaq(isOpen ? null : idx)}
                      className="w-full p-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                    >
                      <span className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2">
                        <HelpCircle className="w-4 h-4 text-rose-500 shrink-0" />
                        <span>{faq.q}</span>
                      </span>
                      <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180 text-rose-600' : ''}`} />
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-4 pt-1 text-xs text-slate-600 leading-relaxed border-t border-slate-100 bg-slate-50/50">
                        {faq.a.includes('\n') ? (() => {
                          const lines = faq.a.split('\n').map(line => line.trim()).filter(Boolean);
                          const bulletLines = lines.filter(line => line.startsWith('•'));
                          const noteLines = lines.filter(line => !line.startsWith('•'));
                          return (
                            <>
                              <ul className="list-disc space-y-1.5 pl-5">
                                {bulletLines.map((line, lineIndex) => <li key={lineIndex}>{line.replace(/^•\s*/, '')}</li>)}
                              </ul>
                              {noteLines.map((line, lineIndex) => <p key={lineIndex} className="mt-3 font-bold text-slate-800">{line}</p>)}
                            </>
                          );
                        })() : faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Logistics & Delivery Policy Card */}
            <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-950 text-white space-y-2.5 mt-6 border border-slate-800">
              <div className="flex items-center gap-2 text-rose-400 font-bold text-xs">
                <ShieldCheck className="w-4 h-4" />
                <span>跟團配送重要守則 (不提供自取)</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                本站<strong>不提供工作室自取或面交服務</strong>。下單時可選擇 <strong>交貨便、賣貨便或宅配</strong>，商品抵台品檢後依所選方式寄送。
              </p>
              <div className="text-[11px] text-slate-400 space-y-1 pt-1 border-t border-slate-800">
                <p>• <strong>需要二補</strong>：抵台後收取二補國際運費及寄送費，依訂單選擇的寄送方式安排配送。</p>
                <p>• <strong>退款原則</strong>：若遇官方缺貨退款，如有海外跨國手續費需扣除後退款。</p>
                <p>• <strong>對帳時效</strong>：匯款並填妥末五碼後，團長於 1-2 天內完成對帳更新。</p>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
