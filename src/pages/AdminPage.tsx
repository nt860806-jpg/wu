import React, { useState, useEffect, useRef } from 'react';
import {
  Package,
  DollarSign,
  Clock,
  CheckCircle2,
  Search,
  Plus,
  FileSpreadsheet,
  TrendingUp,
  ShieldCheck,
  Truck,
  ChevronRight,
  ChevronDown,
  Edit,
  Filter,
  Check,
  X,
  UserCheck,
  UserPlus,
  Layers,
  Sparkles,
  ShoppingBag,
  CreditCard,
  CheckSquare,
  Square,
  RefreshCw,
  Tag,
  ShieldAlert,
  Lock,
  Trash2,
  Users,
  Wallet,
  XCircle,
  MessageSquare,
  Copy,
  Link2,
  Image,
  Gift,
  Ticket
} from 'lucide-react';
import { Order, OrderItem, ShippingBatch, ActivePage, OrderStatus, AdminMember, UserProfile, Product, WalletTransaction, OfficialOrderBatchEntry } from '../types';
import { PageHeader } from '../components/PageHeader';
import { cleanPobDisplay, getCampaignSecondPaymentAmount, getOrderGroupShipmentProgress, getCampaignStatusKey, getOrderCampaignOrderedProgress, getOrderCampaignSubtotal, getOrderCampaignStatus, groupOrderItemsByCampaign, getShippingMethodLabel, isPaymentConfirmedByOrderStatus, withCampaignStatus, withCampaignSecondPaymentAmount, isOrderInPaymentVerification, isOrderAwaitingPayment } from '../utils/orderUtils';
import { deleteImageFromR2, prepareImageThumbnail, prepareImageUpload, uploadImageToR2 } from '../utils/imageUpload';
import { getTaipeiDate, isProductAvailable, supabase } from '../lib/supabase';
import { canManageArtistGroups, useArtistGroups } from '../hooks/useArtistGroups';
import { getProductListingKey, getProductThumbnailUrl } from '../utils/productImages';
import { getBonusCardChoice, getBonusCardGroupNameLabel, getBonusCardGroups } from '../utils/bonusCards';
import { formatTaipeiDateTime } from '../utils/dateUtils';
import { SmartAllocationPanel } from '../components/SmartAllocationPanel';
import { sortMembersForArtist } from '../utils/memberOrdering';
import { ArtistMemberModulesPanel } from '../components/ArtistMemberModulesPanel';

interface AdminPageProps {
  products: Product[];
  orders: Order[];
  walletTransactions: WalletTransaction[];
  batches: ShippingBatch[];
  onNavigate: (page: ActivePage) => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus, trackingNumber?: string) => void;
  onUpdateOrderDetails?: (orderId: string, updates: Partial<Order>) => Promise<boolean> | boolean;
  onShareSellerShippingLinks?: (orderIds: string[], url?: string) => Promise<{ updated: number; failed: number }>;
  onCancelOrder: (orderId: string, refundAmount?: number) => Promise<boolean>;
  onCancelOrderItem?: (orderId: string, itemIndex: number, item: OrderItem, requestId: string) => Promise<{ order: Order; walletCreditAmount: number } | null>;
  onMarkCancelledItemRefundCompleted?: (orderId: string, requestId: string, refundAmount: number) => Promise<boolean>;
  onRefreshCancellationData: () => Promise<void>;
  onMarkRefundCompleted: (orderId: string, refundAmount: number) => void;
  onBatchUpdateOrders?: (orderIds: string[], updates: Partial<Order>) => void;
  onAdvanceBatchStatus: (batchId: string) => void;
  onMarkBatchShippingComplete: (batchId: string, complete: boolean) => void;
  onDeleteBatch?: (batchId: string) => void;
  onUpdateBatchStatus?: (batchId: string, newStatus: OrderStatus) => void;
  onOpenShare: () => void;
  onEditProductGroup: (products: Product[]) => void;
  onUpdateProduct: (product: Product) => Promise<boolean>;
  onArchiveProducts: (productIds: string[]) => void;
  onReopenProducts: (productIds: string[]) => void;
  onDeleteOfflineProducts: (productIds: string[]) => void;
  currentUser?: UserProfile;
  onSwitchUserRole?: () => void;
  adminInquiryUnreadCount: number;
  adminInquiryTotalCount: number;
  onInquiryNotificationsRead: () => void;
}

// Standardized logistics statuses (identical with customer-facing order status)
export const ORDER_STATUS_FLOW_STEPS: {
  status: OrderStatus;
  stepNum: number;
  label: string;
  desc: string;
  badgeColor: string;
}[] = [
  { status: 'order_created', stepNum: 1, label: '1. 訂單成立', desc: '官方團務開放，訂單成立待轉帳', badgeColor: 'bg-amber-50 text-amber-800 border-amber-200' },
  { status: 'payment_verifying', stepNum: 2, label: '2. 核對完成', desc: '款項已完成核對', badgeColor: 'bg-blue-50 text-blue-800 border-blue-200' },
  { status: 'ordered', stepNum: 3, label: '3. 已下單', desc: '首爾官方網站正式下單成功', badgeColor: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { status: 'shipped_kr', stepNum: 4, label: '4. 已出貨', desc: '韓國官方倉庫發貨配送中', badgeColor: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
  { status: 'warehouse', stepNum: 5, label: '5. 集運倉', desc: '抵達韓國集運倉庫裝箱秤重', badgeColor: 'bg-teal-50 text-teal-800 border-teal-200' },
  { status: 'flight_transit', stepNum: 6, label: '6. 國際航班在途中', desc: '國際空運航班飛行在空中', badgeColor: 'bg-sky-50 text-sky-800 border-sky-200' },
  { status: 'taiwan_customs_sorting', stepNum: 7, label: '7. 抵台品檢理貨', desc: '海關清關完成，品檢加厚防撞包裝', badgeColor: 'bg-amber-100 text-amber-900 border-amber-300 font-bold' },
  { status: 'taiwan_sorting_completed', stepNum: 8, label: '8. 理貨完畢', desc: '台灣端商品分貨與檢查完成', badgeColor: 'bg-orange-100 text-orange-900 border-orange-300 font-bold' },
  { status: 'domestic_shipping', stepNum: 9, label: '9. 配送中', desc: '依訂單選擇的寄送方式安排寄出', badgeColor: 'bg-emerald-100 text-emerald-900 border-emerald-300 font-bold' },
  { status: 'shipment_completed', stepNum: 10, label: '10. 出貨完畢', desc: '本團訂單已全部出貨，團務移至歷史區', badgeColor: 'bg-slate-100 text-slate-800 border-slate-300 font-bold' },
];

interface MemberProfile {
  user_id: string;
  email: string;
  full_name: string;
  phone: string;
  social_nickname: string;
  created_at: string;
  membership_status: 'active' | 'blacklisted' | 'cancelled';
  email_verified: boolean;
  cumulative_spend: number;
}

interface ContactInquiry {
  id: number;
  category: string;
  name: string;
  phone: string;
  order_id: string | null;
  message: string;
  status: 'new' | 'resolved';
  created_at: string;
  admin_reply: string | null;
  replied_at: string | null;
  access_token: string;
}

interface HomepageAd {
  id: string;
  image_url: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
}

interface RafflePrize {
  id: string;
  name: string;
  quantity: number;
}

interface RaffleWinner {
  prize_name: string;
  member_id: string;
  member_name: string;
  member_email: string;
  social_nickname?: string;
  qualification_confirmed?: boolean;
}

interface RaffleRecord {
  id: string;
  title: string;
  prizes: RafflePrize[];
  eligible_user_ids: string[];
  require_purchase: boolean;
  minimum_spend: number;
  winners: RaffleWinner[];
  disqualified_user_ids?: string[];
  status: 'draft' | 'review' | 'drawn' | 'cancelled';
  created_at: string;
  drawn_at: string | null;
}

const getOriginalOrderAmount = (order: Order): number => Math.max(
  0,
  (order.subtotal ?? order.totalAmount + (order.walletCreditApplied || 0)) + (order.shippingFee || 0),
);

const getAdminBonusCardChoiceLabel = (order: Order) => {
  const choice = getBonusCardChoice(order);
  return `志願：${choice.memberOrder.length ? choice.memberOrder.join(' ＞ ') : '尚未填寫'}${choice.mode === 'all_members' ? '・全成員（全本命）' : choice.mode === 'sealed' ? '・不代拆（可排志願）' : ''}${choice.notes ? `・備註：${choice.notes}` : ''}`;
};

const getAdminBonusCardSummary = (order: Order) =>
  `官方特典／滿額卡：累計應得 ${order.bonusCardEntitledQuantity ?? 0} 張，${getAdminBonusCardChoiceLabel(order)}`;

const getAdminBonusCardGroupChoiceSummary = (choice: NonNullable<Order['bonusCardGroupChoices']>[string]) =>
  `${choice.groupName || '特典組'}｜本單 +${choice.entitledQuantity}｜${choice.receivedMembers?.length ? `配卡 ${choice.receivedMembers.join('、')}` : `志願 ${choice.memberOrder?.join('>') || '尚未填寫'}`}${choice.mode === 'all_members' ? '｜全成員' : choice.mode === 'sealed' ? '｜不代拆' : ''}`;

const getAdminBonusCardGroupSnapshotSummary = (snapshot: NonNullable<Order['bonusCardGroupEntitlementSnapshots']>[string]) =>
  `${snapshot.groupName || '特典組'}｜本單 +${snapshot.newlyEntitledQuantity}｜志願 尚未填寫`;

const R2_IMAGE_MIGRATION_STORAGE_KEY = 'twice-r2-existing-image-migration-v1';

const normalizeOrderItemTitle = (title: string) =>
  title.trim().replace(/^\s*\d+\s*[.、．:：-]\s*/, '').trim().toLocaleLowerCase();

const getOfficialOrderVariantLabel = (selectedMember?: string) => selectedMember?.trim() || '通版';
const getOfficialOrderVariantKey = (productId: string, selectedMember?: string) =>
  JSON.stringify([productId, getOfficialOrderVariantLabel(selectedMember)]);

const ORDER_ITEM_MEMBER_ORDER = ['娜璉', '定延', 'Momo', 'Sana', '志效', 'Mina', '多賢', '彩瑛', '子瑜'];

const getOrderItemNumber = (title: string): number | undefined => {
  const match = title.match(/^\s*(\d+)(?:\s*[.、．:：-]\s*|\s+)/);
  return match ? Number(match[1]) : undefined;
};

const getOrderItemMemberRank = (member: string | undefined): number => {
  const normalizedMember = (member || '').trim().toLocaleLowerCase();
  if (!normalizedMember) return ORDER_ITEM_MEMBER_ORDER.length;
  const rank = ORDER_ITEM_MEMBER_ORDER.findIndex(name => name.toLocaleLowerCase() === normalizedMember);
  return rank < 0 ? ORDER_ITEM_MEMBER_ORDER.length : rank;
};

const compareOrderItemDisplay = (
  left: { title: string; selectedMember?: string; originalIndex: number },
  right: { title: string; selectedMember?: string; originalIndex: number },
) => {
  const leftNumber = getOrderItemNumber(left.title);
  const rightNumber = getOrderItemNumber(right.title);
  if (leftNumber !== undefined && rightNumber !== undefined && leftNumber !== rightNumber) return leftNumber - rightNumber;
  if (leftNumber !== undefined && rightNumber === undefined) return -1;
  if (leftNumber === undefined && rightNumber !== undefined) return 1;
  if (leftNumber === undefined) return left.originalIndex - right.originalIndex;
  const memberDifference = getOrderItemMemberRank(left.selectedMember) - getOrderItemMemberRank(right.selectedMember);
  return memberDifference || left.originalIndex - right.originalIndex;
};

const findCurrentProductForOrderItem = (
  item: OrderItem,
  orderCampaign: string | undefined,
  products: Product[],
  productsById: Map<string, Product>,
) => {
  const directMatch = productsById.get(item.productId);
  if (directMatch) return directMatch;
  const titleKey = normalizeOrderItemTitle(item.title);
  const artistKey = (item.artist || '').trim().toLocaleLowerCase();
  const campaignKey = (item.campaign || orderCampaign || '').trim().toLocaleLowerCase();
  if (!titleKey || !artistKey || !campaignKey) return undefined;
  const matches = products.filter(product =>
    product.artist.trim().toLocaleLowerCase() === artistKey &&
    product.campaign.trim().toLocaleLowerCase() === campaignKey &&
    normalizeOrderItemTitle(product.title) === titleKey
  );
  return matches.length === 1 ? matches[0] : undefined;
};

const getRandomItemPreferenceLabel = (item: OrderItem, product?: Product) => {
  if (!product?.is_random_item) return '';
  if (item.randomOpenChoice === 'sealed') return '【不代拆・原封寄出】';
  if (item.randomOpenChoice === 'open') {
    const preference = item.randomPreferenceOrder?.length ? `志願：${item.randomPreferenceOrder.join(' > ')}` : '尚未設定志願';
    return `【代拆】${preference}${item.randomTryFullSet ? '（盡力湊整套）' : ''}`;
  }
  return '【未記錄代拆方式】';
};

export const AdminPage: React.FC<AdminPageProps> = ({
  orders,
  walletTransactions,
  batches,
  products,
  onNavigate,
  onUpdateOrderStatus,
  onUpdateOrderDetails,
  onShareSellerShippingLinks,
  onCancelOrder,
  onCancelOrderItem,
  onMarkCancelledItemRefundCompleted,
  onRefreshCancellationData,
  onMarkRefundCompleted,
  onBatchUpdateOrders,
  onAdvanceBatchStatus,
  onMarkBatchShippingComplete,
  onDeleteBatch,
  onUpdateBatchStatus,
  onOpenShare,
  onEditProductGroup,
  onUpdateProduct,
  onArchiveProducts,
  onReopenProducts,
  onDeleteOfflineProducts,
  currentUser,
  onSwitchUserRole,
  adminInquiryUnreadCount,
  adminInquiryTotalCount,
  onInquiryNotificationsRead,
}) => {
  // Requirement 1: 所有修改功能只有管理員有權限
  const isAdmin = currentUser?.role === 'admin';
  const { groups: artistGroups, activeGroups: activeArtistGroups, loadError: artistGroupsError } = useArtistGroups();

  // Main view tab
  const [activeTab, setActiveTab] = useState<'orders' | 'batches' | 'admins' | 'products' | 'artists' | 'memberModules' | 'cancellations' | 'members' | 'inquiries' | 'homepageAds' | 'raffles'>('orders');
  const [productView, setProductView] = useState<'available' | 'offline'>('available');
  const [showCompletedBatches, setShowCompletedBatches] = useState(false);
  const [memberNicknamesByEmail, setMemberNicknamesByEmail] = useState<Record<string, string>>({});
  const [members, setMembers] = useState<MemberProfile[]>([]);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [editingMember, setEditingMember] = useState<MemberProfile | null>(null);
  const [memberEditName, setMemberEditName] = useState('');
  const [memberEditPhone, setMemberEditPhone] = useState('');
  const [memberNotice, setMemberNotice] = useState('');
  const [memberError, setMemberError] = useState('');
  const [isSavingMember, setIsSavingMember] = useState(false);
  const [deletingMemberId, setDeletingMemberId] = useState('');
  const [walletTopUpMemberId, setWalletTopUpMemberId] = useState('');
  const [walletTopUpMemberSearch, setWalletTopUpMemberSearch] = useState('');
  const [showWalletTopUpMemberOptions, setShowWalletTopUpMemberOptions] = useState(false);
  const [walletTopUpAmount, setWalletTopUpAmount] = useState('');
  const [walletTopUpNote, setWalletTopUpNote] = useState('');
  const [walletAdjustmentType, setWalletAdjustmentType] = useState<'top_up' | 'refund'>('top_up');
  const [walletTopUpRequestId, setWalletTopUpRequestId] = useState<string | null>(null);
  const [isSavingWalletTopUp, setIsSavingWalletTopUp] = useState(false);
  const [walletTopUpNotice, setWalletTopUpNotice] = useState('');
  const [walletTopUpError, setWalletTopUpError] = useState('');
  const [contactInquiries, setContactInquiries] = useState<ContactInquiry[]>([]);
  const [inquiryReplyDrafts, setInquiryReplyDrafts] = useState<Record<number, string>>({});
  const [savingInquiryReplyId, setSavingInquiryReplyId] = useState<number | null>(null);
  const [isLoadingInquiries, setIsLoadingInquiries] = useState(false);
  const [inquiryError, setInquiryError] = useState('');
  const [homepageAds, setHomepageAds] = useState<HomepageAd[]>([]);
  const [homepageAdError, setHomepageAdError] = useState('');
  const [isUploadingHomepageAds, setIsUploadingHomepageAds] = useState(false);
  const [isMigratingImagesToR2, setIsMigratingImagesToR2] = useState(false);
  const [imageMigrationStatus, setImageMigrationStatus] = useState('');
  const imageMigrationAttempted = useRef(false);
  const orderTitleRepairSignature = useRef('');
  const [raffles, setRaffles] = useState<RaffleRecord[]>([]);
  const [raffleTitle, setRaffleTitle] = useState('');
  const [rafflePrizes, setRafflePrizes] = useState<RafflePrize[]>([{ id: crypto.randomUUID(), name: '', quantity: 1 }]);
  const [raffleEligibleMemberIds, setRaffleEligibleMemberIds] = useState<string[]>([]);
  const [raffleRequirePurchase, setRaffleRequirePurchase] = useState(true);
  const [raffleMinimumSpend, setRaffleMinimumSpend] = useState(0);
  const [raffleMemberSearch, setRaffleMemberSearch] = useState('');
  const [raffleError, setRaffleError] = useState('');
  const [raffleNotice, setRaffleNotice] = useState('');
  const [isSavingRaffle, setIsSavingRaffle] = useState(false);
  const [drawingRaffleId, setDrawingRaffleId] = useState<string | null>(null);
  const [editingRaffleId, setEditingRaffleId] = useState<string | null>(null);

  const loadHomepageAds = async () => {
    const { data, error } = await supabase.from('homepage_ads').select('*').order('sort_order').order('created_at');
    if (error) {
      setHomepageAdError('首頁廣告讀取失敗，請確認資料表已完成設定後重試。');
      return;
    }
    setHomepageAds((data || []) as HomepageAd[]);
    setHomepageAdError('');
  };

  useEffect(() => {
    if (!isAdmin || activeTab !== 'homepageAds') return;
    void loadHomepageAds();
  }, [isAdmin, activeTab]);

  const loadRaffles = async () => {
    const { data, error } = await supabase.from('raffles').select('*').order('created_at', { ascending: false });
    if (error) {
      setRaffleError('抽獎清單讀取失敗，請確認抽獎資料表已完成設定。');
      return;
    }
    setRaffles((data || []) as RaffleRecord[]);
    setRaffleError('');
  };

  useEffect(() => {
    if (!isAdmin || activeTab !== 'raffles') return;
    void loadRaffles();
  }, [isAdmin, activeTab]);

  const resetRaffleForm = () => {
    setEditingRaffleId(null);
    setRaffleTitle('');
    setRafflePrizes([{ id: crypto.randomUUID(), name: '', quantity: 1 }]);
    setRaffleEligibleMemberIds([]);
    setRaffleRequirePurchase(true);
    setRaffleMinimumSpend(0);
    setRaffleMemberSearch('');
    setRaffleError('');
  };

  const saveRaffle = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isAdmin) return;
    setRaffleError('');
    setRaffleNotice('');
    const prizes = rafflePrizes.map(prize => ({ ...prize, name: prize.name.trim(), quantity: Math.max(1, Math.floor(Number(prize.quantity) || 1)) }));
    if (!raffleTitle.trim()) return setRaffleError('請輸入抽獎活動名稱。');
    if (prizes.some(prize => !prize.name)) return setRaffleError('請填寫每一個獎品名稱。');
    if (!raffleEligibleMemberIds.length) return setRaffleError('請至少選擇一位有抽獎資格的會員。');
    if (prizes.reduce((sum, prize) => sum + prize.quantity, 0) > raffleEligibleMemberIds.length) return setRaffleError('獎品名額不能多於符合資格的會員人數。');
    setIsSavingRaffle(true);
    const values = { title: raffleTitle.trim(), prizes, eligible_user_ids: raffleEligibleMemberIds, require_purchase: raffleRequirePurchase, minimum_spend: raffleRequirePurchase ? Math.max(0, raffleMinimumSpend) : 0 };
    const result = editingRaffleId
      ? await supabase.from('raffles').update(values).eq('id', editingRaffleId).eq('status', 'draft')
      : await supabase.from('raffles').insert(values);
    setIsSavingRaffle(false);
    if (result.error) {
      setRaffleError(`抽獎設定儲存失敗：${result.error.message}`);
      return;
    }
    setRaffleNotice(editingRaffleId ? '抽獎設定已更新。' : '抽獎活動已建立。');
    resetRaffleForm();
    await loadRaffles();
  };

  const editRaffle = (raffle: RaffleRecord) => {
    setEditingRaffleId(raffle.id);
    setRaffleTitle(raffle.title);
    setRafflePrizes(raffle.prizes.map(prize => ({ ...prize, id: prize.id || crypto.randomUUID() })));
    setRaffleEligibleMemberIds(raffle.eligible_user_ids);
    setRaffleRequirePurchase(raffle.require_purchase);
    setRaffleMinimumSpend(Math.max(0, Number(raffle.minimum_spend) || 0));
    setRaffleError('');
    setRaffleNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const drawRaffle = async (raffle: RaffleRecord) => {
    if (!window.confirm(`確定要抽出「${raffle.title}」的候選中獎名單嗎？名單會先進入待審核，審核發布前不會通知會員。`)) return;
    setRaffleError('');
    setRaffleNotice('');
    setDrawingRaffleId(raffle.id);
    const { data, error } = await supabase.rpc('draw_member_raffle', { p_raffle_id: raffle.id });
    setDrawingRaffleId(null);
    if (error) {
      setRaffleError(`開獎失敗：${error.message}`);
      return;
    }
    const result = Array.isArray(data) ? data[0] : data;
    setRaffleNotice(`「${raffle.title}」已抽出候選名單，請審核資格後發布。`);
    setRaffles(current => current.map(item => item.id === raffle.id ? { ...item, status: 'review', winners: result?.winners || [], drawn_at: result?.drawn_at || new Date().toISOString() } : item));
    await loadRaffles();
  };

  const redrawRaffleWinner = async (raffle: RaffleRecord, winnerIndex: number) => {
    const winner = raffle.winners[winnerIndex];
    if (!winner || !window.confirm(`確認「${winner.social_nickname || winner.member_name || '這位中獎者'}」不符合資格，並重抽「${winner.prize_name}」這個名額？`)) return;
    setRaffleError('');
    setRaffleNotice('');
    setDrawingRaffleId(raffle.id);
    const { data, error } = await supabase.rpc('redraw_member_raffle_winner', { p_raffle_id: raffle.id, p_winner_index: winnerIndex });
    setDrawingRaffleId(null);
    if (error) {
      setRaffleError(`重抽失敗：${error.message}`);
      return;
    }
    setRaffleNotice(`「${raffle.title}」的名額已重抽，請繼續審核。`);
    await loadRaffles();
  };

  const setRaffleWinnerQualified = async (raffle: RaffleRecord, winnerIndex: number, qualified: boolean) => {
    setRaffleError('');
    setRaffleNotice('');
    setDrawingRaffleId(raffle.id);
    const { error } = await supabase.rpc('set_member_raffle_winner_qualification', {
      p_raffle_id: raffle.id,
      p_winner_index: winnerIndex,
      p_qualified: qualified,
    });
    setDrawingRaffleId(null);
    if (error) {
      setRaffleError(`更新資格確認失敗：${error.message}`);
      return;
    }
    await loadRaffles();
  };

  const cancelRaffleReview = async (raffle: RaffleRecord) => {
    if (!window.confirm(`確定取消「${raffle.title}」這次抽獎嗎？候選名單將不會發布，也不會通知會員。`)) return;
    setRaffleError('');
    setRaffleNotice('');
    setDrawingRaffleId(raffle.id);
    const { error } = await supabase.rpc('cancel_member_raffle_review', { p_raffle_id: raffle.id });
    setDrawingRaffleId(null);
    if (error) {
      setRaffleError(`取消抽獎失敗：${error.message}`);
      return;
    }
    setRaffleNotice(`「${raffle.title}」抽獎已取消，未發布也未通知會員。`);
    await loadRaffles();
  };

  const publishRaffle = async (raffle: RaffleRecord) => {
    if (!raffle.winners.length || raffle.winners.some(winner => winner.qualification_confirmed !== true)) {
      setRaffleError('請先逐一標記所有中獎者「資格符合」，才能發布。');
      return;
    }
    if (!window.confirm(`確認「${raffle.title}」所有中獎者都符合資格，並發布結果、通知中獎會員嗎？發布後不能再重抽。`)) return;
    setRaffleError('');
    setRaffleNotice('');
    setDrawingRaffleId(raffle.id);
    const { error } = await supabase.rpc('publish_member_raffle', { p_raffle_id: raffle.id });
    setDrawingRaffleId(null);
    if (error) {
      setRaffleError(`發布失敗：${error.message}`);
      return;
    }
    setRaffleNotice(`「${raffle.title}」結果已發布並通知中獎會員。`);
    await loadRaffles();
  };

  const uploadHomepageAdFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []) as File[];
    event.target.value = '';
    if (!files.length) return;
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    if (files.some(file => !allowedTypes.has(file.type) || file.size > 10 * 1024 * 1024)) {
      setHomepageAdError('請選擇 JPG、PNG、WebP 或 GIF 圖片，每張不可超過 10 MB。');
      return;
    }
    setIsUploadingHomepageAds(true);
    setHomepageAdError('');
    try {
      const records: { image_url: string; sort_order: number; is_active: boolean }[] = [];
      let nextOrder = Math.max(-1, ...homepageAds.map(ad => ad.sort_order)) + 1;
      for (const file of files) {
        const { blob, extension, contentType } = await prepareImageUpload(file, 1400);
        const thumbnail = await prepareImageThumbnail(file);
        const id = crypto.randomUUID();
        const path = thumbnail ? `homepage-ads/full/${id}.${extension}` : `homepage-ads/${id}.${extension}`;
        const publicUrl = await uploadImageToR2(blob, path, contentType);
        if (thumbnail) {
          try {
            await uploadImageToR2(thumbnail, `homepage-ads/thumbs/${id}.webp`, 'image/webp');
          } catch (thumbnailError) {
            await deleteImageFromR2(publicUrl).catch(() => undefined);
            throw thumbnailError;
          }
        }
        records.push({ image_url: publicUrl, sort_order: nextOrder++, is_active: true });
      }
      const { error } = await supabase.from('homepage_ads').insert(records);
      if (error) throw error;
      await loadHomepageAds();
    } catch (error) {
      console.error('Homepage ad upload failed', error);
      setHomepageAdError('照片上傳或儲存失敗，請稍後重試。');
    } finally {
      setIsUploadingHomepageAds(false);
    }
  };

  const migrateExistingImagesToR2 = async () => {
    if (!isAdmin || isMigratingImagesToR2) return;
    setIsMigratingImagesToR2(true);
    setImageMigrationStatus('正在盤點商品、首頁廣告與歷史訂單圖片…');
    try {
      const readAllPages = async <T,>(readPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => {
        const rows: T[] = [];
        for (let from = 0; ; from += 500) {
          const { data, error } = await readPage(from, from + 499);
          if (error) throw error;
          rows.push(...(data || []));
          if (!data || data.length < 500) return rows;
        }
      };
      const [productsToUpdate, adResult, ordersToUpdateResult, avatarResult] = await Promise.all([
        readAllPages<{ id: string; data: Record<string, unknown> }>((from, to) => supabase.from('products').select('id,data').order('id').range(from, to)),
        supabase.from('homepage_ads').select('id,image_url'),
        readAllPages<{ id: string; data: Record<string, unknown> }>((from, to) => supabase.from('orders').select('id,data').order('created_at', { ascending: false }).range(from, to)),
        supabase.rpc('list_member_avatar_images'),
      ]);
      const queryError = adResult.error || avatarResult.error;
      if (queryError) throw queryError;
      const adsToUpdate = (adResult.data || []) as { id: string; image_url: string }[];
      const ordersToUpdate = ordersToUpdateResult;
      const avatarsToUpdate = (avatarResult.data || []) as { user_id: string; avatar_url: string }[];
      const supabasePrefix = 'https://tiyiunqlakedwusawmag.supabase.co/storage/v1/object/public/product-images/';
      const urls = new Set<string>();
      const collect = (value: unknown) => {
        if (typeof value === 'string') {
          if (value.startsWith(supabasePrefix)) urls.add(value);
        } else if (Array.isArray(value)) value.forEach(collect);
        else if (value && typeof value === 'object') Object.values(value).forEach(collect);
      };
      productsToUpdate.forEach(row => collect(row.data));
      adsToUpdate.forEach(row => collect(row.image_url));
      ordersToUpdate.forEach(row => collect(row.data));
      avatarsToUpdate.forEach(row => collect(row.avatar_url));
      const mapping = new Map<string, string>();
      const imageUrls = Array.from(urls);
      let completed = 0;
      setImageMigrationStatus(`找到 ${imageUrls.length} 張既有圖片，準備搬移到 R2…`);
      const migrateOne = async (url: string) => {
        const parsed = new URL(url);
        const path = decodeURIComponent(parsed.pathname.slice('/storage/v1/object/public/product-images/'.length));
        const extension = path.split('/').pop()?.split('.').pop()?.toLowerCase() || 'jpg';
        const safeExtension = ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(extension) ? extension : 'jpg';
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        const response = await fetch(url);
        if (!response.ok) throw new Error(`有圖片無法從舊圖庫讀取（HTTP ${response.status}），已停止更新資料。`);
        const blob = await response.blob();
        if (!blob.size || blob.size > 10 * 1024 * 1024) throw new Error('有圖片超過 10 MB 或檔案為空，已停止更新資料。');
        const contentType = blob.type.startsWith('image/') ? blob.type : `image/${safeExtension === 'jpg' ? 'jpeg' : safeExtension}`;
        const file = new File([blob], `migrated.${safeExtension}`, { type: contentType });
        const { blob: optimized, extension: outputExtension, contentType: outputType } = await prepareImageUpload(file, 1800);
        const isGif = contentType === 'image/gif';
        const fullUrl = await uploadImageToR2(optimized, isGif ? `migrated/${hash}.${outputExtension}` : `migrated/full/${hash}.${outputExtension}`, outputType);
        if (!isGif) {
          const thumbnail = await prepareImageThumbnail(file);
          if (thumbnail) await uploadImageToR2(thumbnail, `migrated/thumbs/${hash}.webp`, 'image/webp');
        }
        mapping.set(url, fullUrl);
        completed += 1;
        setImageMigrationStatus(`圖片搬移中：${completed} / ${imageUrls.length}`);
      };
      let nextIndex = 0;
      const workers = Array.from({ length: Math.min(4, imageUrls.length) }, async () => {
        while (nextIndex < imageUrls.length) {
          const index = nextIndex++;
          await migrateOne(imageUrls[index]);
        }
      });
      await Promise.all(workers);
      const replace = (value: unknown): unknown => {
        if (typeof value === 'string') return mapping.get(value) || value;
        if (Array.isArray(value)) return value.map(replace);
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, replace(child)]));
        return value;
      };
      setImageMigrationStatus('圖片已上傳，正在同步商品與訂單圖片連結…');
      const updates = await Promise.all([
        ...productsToUpdate.filter(row => JSON.stringify(replace(row.data)) !== JSON.stringify(row.data)).map(row => supabase.from('products').update({ data: replace(row.data) }).eq('id', row.id)),
        ...ordersToUpdate.filter(row => JSON.stringify(replace(row.data)) !== JSON.stringify(row.data)).map(row => supabase.from('orders').update({ data: replace(row.data), updated_at: new Date().toISOString() }).eq('id', row.id)),
        ...adsToUpdate.filter(row => mapping.has(row.image_url)).map(row => supabase.from('homepage_ads').update({ image_url: mapping.get(row.image_url) }).eq('id', row.id)),
        ...avatarsToUpdate.filter(row => mapping.has(row.avatar_url)).map(row => supabase.rpc('update_member_avatar_image_url', { p_user_id: row.user_id, p_avatar_url: mapping.get(row.avatar_url) })),
      ]);
      const updateError = updates.find(result => result.error)?.error;
      if (updateError) throw updateError;
      await loadHomepageAds();
      setImageMigrationStatus(`完成：${imageUrls.length} 張既有圖片已改用 R2，商品、首頁廣告、歷史訂單及會員頭像已同步。原圖暫時保留在 Supabase。`);
      try {
        localStorage.setItem(R2_IMAGE_MIGRATION_STORAGE_KEY, 'complete');
      } catch {
        // Migration is still complete if browser storage is unavailable.
      }
    } catch (error) {
      console.error('Existing image migration to R2 failed', error);
      setImageMigrationStatus(error instanceof Error ? `搬移未完成：${error.message}` : '搬移未完成，請稍後重試；原有圖片連結仍保留。');
    } finally {
      setIsMigratingImagesToR2(false);
    }
  };

  useEffect(() => {
    if (!isAdmin || imageMigrationAttempted.current) return;
    imageMigrationAttempted.current = true;
    try {
      if (localStorage.getItem(R2_IMAGE_MIGRATION_STORAGE_KEY) === 'complete') {
        setImageMigrationStatus('既有圖片已完成搬移；之後新增的商品、廣告與會員頭像會自動存到 R2。');
        return;
      }
    } catch {
      // Continue with the migration if browser storage is unavailable.
    }
    void migrateExistingImagesToR2();
  }, [isAdmin]);

  const toggleHomepageAd = async (ad: HomepageAd) => {
    const { error } = await supabase.from('homepage_ads').update({ is_active: !ad.is_active }).eq('id', ad.id);
    if (error) {
      setHomepageAdError('更新首頁廣告狀態失敗，請稍後重試。');
      return;
    }
    setHomepageAds(current => current.map(item => item.id === ad.id ? { ...item, is_active: !ad.is_active } : item));
    setHomepageAdError('');
  };

  const deleteHomepageAd = async (ad: HomepageAd) => {
    if (!window.confirm('確定永久刪除這張首頁廣告照片？刪除後無法恢復。')) return;
    setHomepageAdError('');
    const { error } = await supabase.from('homepage_ads').delete().eq('id', ad.id);
    if (error) {
      setHomepageAdError('刪除首頁廣告失敗，請確認資料庫權限已更新後重試。');
      return;
    }
    setHomepageAds(current => current.filter(item => item.id !== ad.id));
    if (await deleteImageFromR2(ad.image_url).catch(() => false)) {
      const fullMarkerIndex = ad.image_url.indexOf('/full/');
      if (fullMarkerIndex >= 0) {
        const id = ad.image_url.slice(fullMarkerIndex + '/full/'.length).split(/[?#]/, 1)[0].replace(/\.[^.]+$/, '');
        if (id && !id.includes('/')) {
          const thumbnailUrl = `${ad.image_url.slice(0, fullMarkerIndex)}/thumbs/${id}.webp`;
          await deleteImageFromR2(thumbnailUrl).catch(error => console.error('Homepage ad thumbnail cleanup failed', error));
        }
      }
      return;
    }
    const storageMarker = '/storage/v1/object/public/product-images/';
    const markerIndex = ad.image_url.indexOf(storageMarker);
    if (markerIndex >= 0) {
      const imagePath = decodeURIComponent(ad.image_url.slice(markerIndex + storageMarker.length));
      if (imagePath.startsWith('homepage-ads/')) {
        const paths = [imagePath];
        const fullMarkerIndex = imagePath.indexOf('/full/');
        if (fullMarkerIndex >= 0) {
          const id = imagePath.slice(fullMarkerIndex + '/full/'.length).replace(/\.[^.]+$/, '');
          if (id && !id.includes('/')) paths.push(`${imagePath.slice(0, fullMarkerIndex)}/thumbs/${id}.webp`);
        }
        const { error: storageError } = await supabase.storage.from('product-images').remove(paths);
        if (storageError) console.error('Homepage ad image cleanup failed', storageError);
      }
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    let isActive = true;
    void supabase.rpc('list_member_profiles').then(({ data, error }) => {
      if (!isActive) return;
      if (error) {
        setMemberError('會員清單讀取失敗，請稍後重試。');
        return;
      }
      setMembers((data || []) as MemberProfile[]);
      setMemberError('');
    });
    return () => { isActive = false; };
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || activeTab !== 'members') return;
    let isActive = true;
    const refreshMembers = async () => {
      const { data, error } = await supabase.rpc('list_member_profiles');
      if (!isActive) return;
      if (error) {
        setMemberError('會員清單同步失敗，請稍後重試。');
        return;
      }
      setMembers((data || []) as MemberProfile[]);
      setMemberError('');
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshMembers();
    };
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshMembers();
    }, 120_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      isActive = false;
      window.clearInterval(refreshTimer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [isAdmin, activeTab]);

  useEffect(() => {
    if (!isAdmin || activeTab !== 'inquiries') return;
    let isActive = true;
    const loadInquiries = async (showLoading = false) => {
      if (showLoading) setIsLoadingInquiries(true);
      const { error: readError } = showLoading
        ? await supabase.rpc('mark_contact_inquiries_read_by_admin')
        : { error: null };
      const { data, error } = await supabase.rpc('list_contact_inquiries');
      if (!isActive) return;
      if (showLoading) setIsLoadingInquiries(false);
      if (readError || error) {
        setInquiryError('諮詢紀錄讀取失敗，請稍後重試。');
        return;
      }
      setContactInquiries((data || []) as ContactInquiry[]);
      setInquiryError('');
      onInquiryNotificationsRead();
    };
    void loadInquiries(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadInquiries();
    }, 120_000);
    const reloadOnFocus = () => void loadInquiries();
    window.addEventListener('focus', reloadOnFocus);
    const reloadWhenVisible = () => {
      if (document.visibilityState === 'visible') void loadInquiries();
    };
    document.addEventListener('visibilitychange', reloadWhenVisible);
    return () => {
      isActive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', reloadOnFocus);
      document.removeEventListener('visibilitychange', reloadWhenVisible);
    };
  }, [isAdmin, activeTab]);

  const updateInquiryStatus = async (inquiry: ContactInquiry) => {
    const status = inquiry.status === 'resolved' ? 'new' : 'resolved';
    const { error } = await supabase.rpc('update_contact_inquiry_status', {
      p_inquiry_id: inquiry.id,
      p_status: status,
    });
    if (error) {
      setInquiryError('更新諮詢處理狀態失敗，請稍後重試。');
      return;
    }
    setContactInquiries(current => current.map(item => item.id === inquiry.id ? { ...item, status } : item));
    setInquiryError('');
  };

  const sendInquiryReply = async (inquiry: ContactInquiry) => {
    const reply = (inquiryReplyDrafts[inquiry.id] ?? inquiry.admin_reply ?? '').trim();
    if (!reply) {
      setInquiryError('請先輸入回覆內容。');
      return;
    }
    setSavingInquiryReplyId(inquiry.id);
    const { error } = await supabase.rpc('update_contact_inquiry_reply', {
      p_inquiry_id: inquiry.id,
      p_reply: reply,
    });
    setSavingInquiryReplyId(null);
    if (error) {
      setInquiryError('回覆儲存失敗，請稍後重試。');
      return;
    }
    setContactInquiries(current => current.map(item => item.id === inquiry.id
      ? { ...item, admin_reply: reply, replied_at: new Date().toISOString(), status: 'resolved' }
      : item));
    setInquiryError('');
  };

  const startEditingMember = (member: MemberProfile) => {
    setEditingMember(member);
    setMemberEditName(member.full_name || '');
    setMemberEditPhone(member.phone || '');
    setMemberNotice('');
    setMemberError('');
  };

  const saveMemberProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingMember || !isAdmin) return;
    setIsSavingMember(true);
    setMemberNotice('');
    setMemberError('');
    const { error } = await supabase.rpc('update_member_profile', {
      p_user_id: editingMember.user_id,
      p_full_name: memberEditName.trim(),
      p_phone: memberEditPhone.trim(),
    });
    setIsSavingMember(false);
    if (error) {
      setMemberError(`會員資料儲存失敗：${error.message}`);
      return;
    }
    setMembers(current => current.map(member => member.user_id === editingMember.user_id
      ? { ...member, full_name: memberEditName.trim(), phone: memberEditPhone.trim() }
      : member));
    setMemberNotice('會員姓名與電話已更新；暱稱由會員自行管理。');
    setEditingMember(null);
  };

  const deleteMemberAccount = async (member: MemberProfile) => {
    if (!isAdmin || deletingMemberId) return;
    const displayName = member.social_nickname || member.full_name || member.email;
    const confirmed = window.confirm(
      `確定永久刪除會員「${displayName}」？\n登入帳號與會員資料會刪除，該會員將無法再登入。歷史訂單與購物金紀錄會保留。\n\n信箱：${member.email}`,
    );
    if (!confirmed) return;

    setDeletingMemberId(member.user_id);
    setMemberError('');
    setMemberNotice('');
    const { error } = await supabase.rpc('delete_member_account', {
      p_user_id: member.user_id,
    });
    setDeletingMemberId('');
    if (error) {
      setMemberError(`會員刪除失敗：${error.message}`);
      return;
    }
    setMembers(current => current.filter(item => item.user_id !== member.user_id));
    setMemberNotice(`已永久刪除會員「${displayName}」（${member.email}）；歷史訂單與購物金紀錄已保留。`);
  };

  const setMemberStatus = async (member: MemberProfile, status: MemberProfile['membership_status']) => {
    const labels = { active: '恢復會員', blacklisted: '加入黑名單', cancelled: '取消會員' };
    const details = {
      active: '將恢復此會員的下單權限。',
      blacklisted: '加入黑名單後，此會員將無法下單。',
      cancelled: '取消會員後，此會員將無法下單；帳號與歷史訂單會保留，可再恢復。',
    };
    if (!window.confirm(`確定要${labels[status]}「${member.social_nickname || member.email}」嗎？\n${details[status]}`)) return;
    setMemberError('');
    const { error } = await supabase.rpc('set_member_access_status', {
      p_user_id: member.user_id,
      p_status: status,
    });
    if (error) {
      setMemberError(`會員狀態更新失敗：${error.message}`);
      return;
    }
    setMembers(current => current.map(item => item.user_id === member.user_id ? { ...item, membership_status: status } : item));
    setMemberNotice(`已${labels[status]}：${member.social_nickname || member.email}`);
  };

  const submitWalletTopUp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin || isSavingWalletTopUp) return;
    const member = members.find(item => item.user_id === walletTopUpMemberId);
    const amount = Number(walletTopUpAmount);
    const note = walletTopUpNote.trim();
    if (!member) {
      setWalletTopUpError('請先選擇會員。');
      return;
    }
    if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) {
      setWalletTopUpError('請輸入 1 至 1,000,000 的整數金額。');
      return;
    }
    if (!note || note.length > 100) {
      setWalletTopUpError('請填寫異動原因（最多 100 字）。');
      return;
    }
    const currentBalance = walletTransactions
      .filter(transaction => transaction.ownerEmail.trim().toLowerCase() === member.email.trim().toLowerCase())
      .reduce((balance, transaction) => balance + transaction.amount, 0);
    const isDebit = walletAdjustmentType === 'refund';
    if (walletAdjustmentType === 'refund' && amount > Math.max(0, currentBalance)) {
      setWalletTopUpError(`退款金額不可超過可退款餘額 NT$ ${Math.max(0, currentBalance).toLocaleString()}。`);
      return;
    }
    const displayName = member.social_nickname || member.full_name || member.email;
    const adjustmentLabels = { top_up: '儲值', refund: '購物金退款' };
    const adjustmentLabel = adjustmentLabels[walletAdjustmentType];
    const signedAmount = `${isDebit ? '-' : '+'}NT$ ${amount.toLocaleString()}`;
    if (!window.confirm(`確認為「${displayName}」${adjustmentLabel} ${signedAmount}？\n原因：${note}${walletAdjustmentType === 'refund' ? `\n可退款餘額：NT$ ${Math.max(0, currentBalance).toLocaleString()}` : ''}\n\n此操作會立即更新會員購物金並留下異動紀錄。`)) return;

    const requestId = walletTopUpRequestId || crypto.randomUUID();
    setWalletTopUpRequestId(requestId);
    setWalletTopUpError('');
    setWalletTopUpNotice('');
    setIsSavingWalletTopUp(true);
    const { error } = await supabase.rpc('admin_adjust_wallet', {
      p_request_id: requestId,
      p_user_id: member.user_id,
      p_amount: amount,
      p_note: note,
      p_operation_type: walletAdjustmentType,
    });
    setIsSavingWalletTopUp(false);
    if (error) {
      setWalletTopUpError(`${adjustmentLabel}未完成：${error.message}`);
      return;
    }
    setWalletTopUpNotice(`已為「${displayName}」${adjustmentLabel} ${signedAmount}。會員中心餘額與異動明細已同步更新。`);
    setWalletTopUpMemberId('');
    setWalletTopUpMemberSearch('');
    setWalletTopUpAmount('');
    setWalletTopUpNote('');
    setWalletTopUpRequestId(null);
    await onRefreshCancellationData();
  };

  useEffect(() => {
    if (!isAdmin || !['orders', 'cancellations', 'members'].includes(activeTab)) return;
    let isActive = true;
    const loadCurrentMemberNicknames = async () => {
      const { data, error } = await supabase.rpc('get_member_social_nicknames');
      if (!isActive || error || !Array.isArray(data)) return;
      const nicknames: Record<string, string> = {};
      data.forEach((row: { member_email?: string; social_nickname?: string }) => {
        if (row.member_email && row.social_nickname) {
          nicknames[row.member_email.toLowerCase()] = row.social_nickname;
        }
      });
      setMemberNicknamesByEmail(nicknames);
    };
    void loadCurrentMemberNicknames();
    const refreshTimer = activeTab === 'orders' || activeTab === 'cancellations'
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible') void loadCurrentMemberNicknames();
        }, 120_000)
      : undefined;
    return () => {
      isActive = false;
      if (refreshTimer !== undefined) window.clearInterval(refreshTimer);
    };
  }, [isAdmin, activeTab]);

  useEffect(() => {
    if (!isAdmin || activeTab !== 'cancellations') return;
    let isActive = true;
    let isRefreshing = false;
    const refresh = async () => {
      if (!isActive || isRefreshing || document.visibilityState !== 'visible') return;
      isRefreshing = true;
      try {
        await onRefreshCancellationData();
      } finally {
        isRefreshing = false;
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    void refresh();
    const refreshTimer = window.setInterval(() => void refresh(), 10_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      isActive = false;
      window.clearInterval(refreshTimer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [isAdmin, activeTab, onRefreshCancellationData]);

  const getOrderNickname = (order: Order) => {
    const email = order.email?.trim().toLowerCase();
    return (email && memberNicknamesByEmail[email]) || order.socialNickname || '未填寫';
  };
  const getOrderContactEmail = (order: Order) => order.contactEmail?.trim() || order.email || '未提供信箱';
  const getCampaignArrivalFreight = (order: Order, artist: string, campaign: string) => {
    const savedFreight = order.campaignArrivalFreight?.[getCampaignStatusKey(artist, campaign)];
    const byShipment = new Map<string, { label: string; date?: string; amount: number }>();
    order.items.forEach(item => {
      if (item.artist !== artist || (item.campaign || order.campaign || 'Official_Campaign') !== campaign) return;
      (item.shipmentProgress || []).forEach(progress => {
        const amount = progress.skuShippingRate !== undefined
          ? Math.round(Math.max(0, progress.quantity || 0) * progress.skuShippingRate)
          : progress.freightAmount;
        if (amount === undefined) return;
        const current = byShipment.get(progress.shipmentId) || { label: progress.shipmentLabel, date: progress.createdAt, amount: 0 };
        current.amount += amount;
        byShipment.set(progress.shipmentId, current);
      });
    });
    const itemFreight = Array.from(byShipment.values());
    const saved = savedFreight?.map(batch => ({ label: batch.shipmentLabel, date: batch.shipmentDate, amount: batch.amount })) || [];
    const itemTotal = itemFreight.reduce((sum, batch) => sum + batch.amount, 0);
    const savedTotal = saved.reduce((sum, batch) => sum + batch.amount, 0);
    return itemTotal > 0 || savedTotal === 0 ? itemFreight : saved;
  };
  const getCampaignArrivalFreightTotal = (order: Order, artist: string, campaign: string) =>
    getCampaignArrivalFreight(order, artist, campaign).reduce((sum, batch) => sum + batch.amount, 0);
  const getCampaignArrivalFreightNote = (order: Order, artist: string, campaign: string) => {
    return getCampaignArrivalFreight(order, artist, campaign)
      .sort((left, right) => (left.date || '').localeCompare(right.date || '') || left.label.localeCompare(right.label))
      .map(batch => {
        const date = batch.date ? new Date(batch.date) : null;
        const embeddedDate = batch.label.match(/\d{4}[/-]\d{1,2}[/-]\d{1,2}/)?.[0].replace(/-/g, '/');
        const shortDate = date && !Number.isNaN(date.getTime())
          ? new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Taipei' }).format(date).replace(/-/g, '/')
          : embeddedDate || batch.label.match(/\d{1,2}\/\d{1,2}/)?.[0] || batch.label;
        return `${shortDate}：運費 NT$ ${Math.round(batch.amount).toLocaleString()}`;
      }).join(' + ');
  };

  // Filters for orders - 嚴格遵守兩層架構 (Requirement 5)
  // 第一層（根目錄/團體）：Artist
  const [selectedArtist, setSelectedArtist] = useState<string>('all');
  // 第二層（分類主題/批號）：Campaign
  const [selectedCampaign, setSelectedCampaign] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderSortMode, setOrderSortMode] = useState<'time' | 'nameAsc' | 'nameDesc'>('time');
  const [expandedOrderDetails, setExpandedOrderDetails] = useState<Record<string, boolean>>({});
  const [partialOrderedCountDrafts, setPartialOrderedCountDrafts] = useState<Record<string, string>>({});
  const [secondPaymentAmountDrafts, setSecondPaymentAmountDrafts] = useState<Record<string, string>>({});
  const [partialShipmentCountDrafts, setPartialShipmentCountDrafts] = useState<Record<string, string>>({});
  const [partialShipmentSkuRateDrafts, setPartialShipmentSkuRateDrafts] = useState<Record<string, string>>({});
  const [partialShipmentQuantityDrafts, setPartialShipmentQuantityDrafts] = useState<Record<string, string>>({});
  const [editingPartialShipmentKey, setEditingPartialShipmentKey] = useState('');
  const [partialShipmentStartStatus, setPartialShipmentStartStatus] = useState<OrderStatus>('ordered');
  const [partialShipmentNotice, setPartialShipmentNotice] = useState('');
  const [isSavingPartialShipment, setIsSavingPartialShipment] = useState(false);
  const [partialExtraVariantKeys, setPartialExtraVariantKeys] = useState<string[]>([]);
  const [partialExtraProductId, setPartialExtraProductId] = useState('');
  const [partialExtraSelectedMember, setPartialExtraSelectedMember] = useState('');
  const [partialExtraCustomMember, setPartialExtraCustomMember] = useState('');
  const [isPartialExtraCustomMember, setIsPartialExtraCustomMember] = useState(false);
  const [partialOrderNotice, setPartialOrderNotice] = useState('');
  const [isSavingPartialOrder, setIsSavingPartialOrder] = useState(false);
  const [isPartialOrderPanelOpen, setIsPartialOrderPanelOpen] = useState(false);
  const [partialOrderBatchQuantityDrafts, setPartialOrderBatchQuantityDrafts] = useState<Record<string, string>>({});
  const [editingPartialOrderBatchKey, setEditingPartialOrderBatchKey] = useState('');

  // Multi-Selection State (可以直接選取多位一次編輯訂單)
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [batchTargetStatus, setBatchTargetStatus] = useState<OrderStatus>('payment_verifying');
  const [batchNoteInput, setBatchNoteInput] = useState('');
  const [batchToast, setBatchToast] = useState('');
  const [cancellationToast, setCancellationToast] = useState('');
  const [cancellationOrderDraft, setCancellationOrderDraft] = useState<Order | null>(null);
  const [cancellationRefundAmount, setCancellationRefundAmount] = useState('');
  const [cancellationSaving, setCancellationSaving] = useState(false);
  const [cancellingOrderItemKey, setCancellingOrderItemKey] = useState<string | null>(null);
  const [orderItemChangeDraft, setOrderItemChangeDraft] = useState<{ orderId: string; itemIndex: number; productId: string; selectedMember: string } | null>(null);
  const [sellerShippingOrders, setSellerShippingOrders] = useState<Order[] | null>(null);
  const [sellerShippingUrlDraft, setSellerShippingUrlDraft] = useState('');
  const [sellerShippingSaving, setSellerShippingSaving] = useState(false);

  // Single Order Edit Modal State (去掉取件門市、門市 6 碼店號、7-11 賣貨便寄件代碼)
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editStatus, setEditStatus] = useState<OrderStatus>('order_created');
  const [editNotes, setEditNotes] = useState('');
  const [editBankLastFive, setEditBankLastFive] = useState('');
  const [editSocialNickname, setEditSocialNickname] = useState('');
  // Requirement 3: 後台訂單新增一欄填寫二補金額
  const [editSecondPaymentAmount, setEditSecondPaymentAmount] = useState<string>('0');
  const [editPaymentAccount, setEditPaymentAccount] = useState<string>('391 一卡通 0000002518629057');
  const [orderEditCloseConfirmation, setOrderEditCloseConfirmation] = useState(false);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState(false);
  const [exportNotice, setExportNotice] = useState(false);
  const [artistName, setArtistName] = useState('');
  const [artistDisplayName, setArtistDisplayName] = useState('');
  const [artistKrName, setArtistKrName] = useState('');
  const [artistFandom, setArtistFandom] = useState('');
  const [artistDescription, setArtistDescription] = useState('');
  const [editingArtistGroupId, setEditingArtistGroupId] = useState<string | null>(null);
  const [artistGroupNotice, setArtistGroupNotice] = useState('');
  const [artistGroupError, setArtistGroupError] = useState('');

  const resetArtistGroupForm = () => {
    setEditingArtistGroupId(null);
    setArtistName('');
    setArtistDisplayName('');
    setArtistKrName('');
    setArtistFandom('');
    setArtistDescription('');
  };

  const saveArtistGroup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isAdmin || !canManageArtistGroups(currentUser?.email)) return;
    setArtistGroupNotice('');
    setArtistGroupError('');
    const name = artistName.trim();
    if (!name) return;
    const values = {
      name,
      display_name: artistDisplayName.trim() || name,
      kr_name: artistKrName.trim(),
      fandom: artistFandom.trim(),
      description: artistDescription.trim(),
    };
    const result = editingArtistGroupId
      ? await supabase.from('artist_groups').update(values).eq('id', editingArtistGroupId)
      : await supabase.from('artist_groups').insert({ id: crypto.randomUUID(), ...values, is_active: true });
    if (result.error) {
      setArtistGroupError(result.error.message.includes('duplicate') ? '這個團體名稱已經存在。' : result.error.message);
      return;
    }
    setArtistGroupNotice(editingArtistGroupId ? '團體資料已更新，各處清單會自動同步。' : '已新增團體，各處清單會自動同步。');
    resetArtistGroupForm();
  };

  const editArtistGroup = (group: (typeof artistGroups)[number]) => {
    setEditingArtistGroupId(group.id);
    setArtistName(group.name);
    setArtistDisplayName(group.display_name);
    setArtistKrName(group.kr_name);
    setArtistFandom(group.fandom);
    setArtistDescription(group.description);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const setArtistGroupActive = async (group: (typeof artistGroups)[number], isActive: boolean) => {
    if (!isAdmin || !canManageArtistGroups(currentUser?.email)) return;
    setArtistGroupNotice('');
    setArtistGroupError('');
    const { error } = await supabase.from('artist_groups').update({ is_active: isActive }).eq('id', group.id);
    if (error) setArtistGroupError(error.message);
    else setArtistGroupNotice(isActive ? `已重新啟用 ${group.display_name}。` : `已停用 ${group.display_name}；既有商品和訂單資料會保留。`);
  };

  // Admin Management State
  const [admins, setAdmins] = useState<AdminMember[]>([]);
  const [showAddAdminModal, setShowAddAdminModal] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<AdminMember | null>(null);
  const [editAdminName, setEditAdminName] = useState('');
  const [editAdminRole, setEditAdminRole] = useState<AdminMember['role']>('對帳小幫手');
  const [editAdminEmail, setEditAdminEmail] = useState('');
  const [editAdminPhone, setEditAdminPhone] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<AdminMember['role']>('對帳小幫手');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPhone, setNewAdminPhone] = useState('');

  // Load the shared team list and keep all signed-in admin devices current.
  useEffect(() => {
    if (!isAdmin) return;
    const loadAdmins = async () => {
      const { data, error } = await supabase.from('admin_team').select('*').order('added_at', { ascending: false });
      if (error) return;
      setAdmins(data.map(row => ({ id: row.id, name: row.name, role: row.role, email: row.email, phone: row.phone, addedAt: row.added_at, isActive: row.is_active })));
    };
    void loadAdmins();
    const channel = supabase.channel('admin-team-sync').on('postgres_changes', { event: '*', schema: 'public', table: 'admin_team' }, () => { void loadAdmins(); }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [isAdmin]);

  const currentProductRows = products.filter(isProductAvailable);
  const currentProductListingCount = new Set(currentProductRows.map(getProductListingKey)).size;
  const visibleProductGroupMap = new Map<string, { key: string; products: Product[] }>();
  products.filter(product => productView === 'available' ? isProductAvailable(product) : !isProductAvailable(product)).forEach(product => {
    const key = getProductListingKey(product);
    const group = visibleProductGroupMap.get(key) || { key, products: [] };
    group.products.push(product);
    visibleProductGroupMap.set(key, group);
  });
  const visibleProductGroups = Array.from(visibleProductGroupMap.values());
  const isBatchShippingComplete = (batch: ShippingBatch) => batch.statusCode === 'shipment_completed' || Boolean(batch.isShippingComplete);
  const normalizeBatchCampaign = (campaign?: string) => (campaign || '')
    .trim()
    .replace(/\s*(?:（免二補）|\(免二補\))\s*$/i, '')
    .trim()
    .toLowerCase();
  // A shared ALL batch already covers artist-specific batches for the same campaign.
  // Prefer the latest record for duplicate exact topic batches to avoid double counting.
  const currentTopicBatches = batches.filter((batch, index, allBatches) => {
    const campaign = normalizeBatchCampaign(batch.campaign);
    const artist = batch.artist.trim().toLowerCase();
    if (!campaign) return true;
    const sameTopic = allBatches.map((other, otherIndex) => ({ other, otherIndex })).filter(({ other }) =>
      other.artist.trim().toLowerCase() === artist && normalizeBatchCampaign(other.campaign) === campaign
    );
    const latest = sameTopic.reduce((best, current) => {
      const bestTime = Date.parse(best.other.lastUpdated) || 0;
      const currentTime = Date.parse(current.other.lastUpdated) || 0;
      return currentTime > bestTime ? current : best;
    });
    return index === latest.otherIndex;
  });
  // Keep logistics records in admin even after their products are delisted or removed.
  const activeControllerBatches = currentTopicBatches.filter(batch => !isBatchShippingComplete(batch));
  const completedCurrentTopicBatches = currentTopicBatches.filter(isBatchShippingComplete);

  // Keep completed topics out of order filters; they remain available in the completed-batch archive.
  const campaignMap = new Map<string, string>();
  products.forEach(product => {
    if (selectedArtist !== 'all' && product.artist.toLowerCase() !== selectedArtist.toLowerCase()) return;
    const campaign = product.campaign?.trim();
    const matchingBatch = currentTopicBatches.find(batch => normalizeBatchCampaign(batch.campaign) === normalizeBatchCampaign(campaign) && batch.artist.toLowerCase() === product.artist.toLowerCase());
    if (matchingBatch && isBatchShippingComplete(matchingBatch)) return;
    if (campaign && !campaignMap.has(campaign.toLowerCase())) campaignMap.set(campaign.toLowerCase(), campaign);
  });
  orders.filter(order => order.orderStatus !== 'cancelled').forEach(order => {
    groupOrderItemsByCampaign(order.items || [], order.campaign).forEach(group => {
      if (selectedArtist !== 'all' && group.artist.toLowerCase() !== selectedArtist.toLowerCase()) return;
      const campaign = group.campaign?.trim();
      const matchingBatch = currentTopicBatches.find(batch => normalizeBatchCampaign(batch.campaign) === normalizeBatchCampaign(campaign) && batch.artist.toLowerCase() === group.artist.toLowerCase());
      if (matchingBatch && isBatchShippingComplete(matchingBatch)) return;
      if (campaign && !campaignMap.has(campaign.toLowerCase())) campaignMap.set(campaign.toLowerCase(), campaign);
    });
  });
  const availableCampaigns = Array.from(campaignMap.values());

  useEffect(() => {
    if (selectedCampaign !== 'all' && !availableCampaigns.some(campaign => campaign.toLowerCase() === selectedCampaign.toLowerCase())) {
      setSelectedCampaign('all');
    }
  }, [availableCampaigns, selectedCampaign]);

  // Map orderStatus to badge label and styling
  const getStatusBadge = (status: OrderStatus) => {
    if (status === 'cancelled') return { label: '訂單已取消', color: 'bg-rose-50 text-rose-800 border-rose-200' };
    const matched = ORDER_STATUS_FLOW_STEPS.find(s => s.status === status);
    if (matched) {
      return { label: matched.label, color: matched.badgeColor };
    }
    // Legacy fallback
    switch (status) {
      case 'pending_payment':
        return { label: '1. 訂單成立 (待轉帳)', color: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'paid_verifying':
        return { label: '2. 核對完成', color: 'bg-blue-50 text-blue-800 border-blue-200' };
      case 'confirmed':
      case 'procuring':
        return { label: '2. 核對完成', color: 'bg-blue-50 text-blue-800 border-blue-200' };
      case 'purchased_official':
        return { label: '3. 已下單鎖定', color: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
      case 'international_transit':
        return { label: '6. 國際航班在途中', color: 'bg-sky-50 text-sky-800 border-sky-200' };
      case 'domestic_sorting':
        return { label: '7. 抵台品檢理貨', color: 'bg-amber-100 text-amber-900 border-amber-300 font-bold' };
      case 'shipped':
        return { label: '9. 配送中', color: 'bg-emerald-100 text-emerald-900 border-emerald-300 font-bold' };
      case 'completed':
        return { label: '已取件完成', color: 'bg-slate-100 text-slate-800 border-slate-300' };
      default:
        return { label: status, color: 'bg-slate-100 text-slate-700 border-slate-200' };
    }
  };

  const quickFilterMatchesCampaign = (order: Order, artist: string, campaign: string) => {
    if (filterStatus === 'all') return true;
    if (['transit', 'customs', 'delivery', 'delivery_in_progress', 'shipment_completed'].includes(filterStatus)) {
      const group = groupOrderItemsByCampaign(order.items, order.campaign)
        .find(itemGroup => itemGroup.artist === artist && itemGroup.campaign === campaign);
      if (!group) return false;
      const matchingStatuses: Record<string, OrderStatus[]> = {
        transit: ['shipped_kr', 'warehouse', 'flight_transit', 'international_transit'],
        customs: ['taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_sorting'],
        delivery: ['domestic_shipping', 'shipment_completed', 'shipped', 'completed'],
        delivery_in_progress: ['domestic_shipping', 'shipped'],
        shipment_completed: ['shipment_completed', 'completed'],
      };
      const statuses = matchingStatuses[filterStatus] || [];
      const hasItemShipmentProgress = group.items.some(item => (item.shipmentProgress || []).some(progress => progress.quantity > 0));
      if (hasItemShipmentProgress) {
        // A campaign can be partially in several stages at once. Include it
        // when any allocated quantity is in this filter's stage.
        return group.items.some(item => (item.shipmentProgress || []).some(progress =>
          progress.quantity > 0 && statuses.includes(progress.statusCode)
        ));
      }
      // Older orders without item-level batch progress use their campaign status.
      return statuses.includes(getOrderCampaignStatus(order, artist, campaign, batches));
    }
    if (filterStatus === 'verifying') return order.orderStatus === 'order_created' || order.orderStatus === 'pending_payment';
    if (filterStatus === 'not_ordered') return ['order_created', 'pending_payment', 'payment_verifying', 'paid_verifying', 'confirmed', 'procuring'].includes(order.orderStatus);
    return true;
  };

  // Filtered Orders adhering to Level 1 Artist and Level 2 Campaign (Requirement 5)
  const filteredOrders = orders.filter(o => {
    if (o.orderStatus === 'cancelled' || o.cancellationStatus && o.cancellationStatus !== 'none') return false;
    // 第一層（根目錄/團體）Artist
    if (selectedArtist !== 'all') {
      const matchArtist = o.items.some(i => i.artist === selectedArtist) ||
        batches.find(b => b.batchCode === o.batchCode)?.artist === selectedArtist;
      if (!matchArtist) return false;
    }
    // 第二層（分類主題/批號）Campaign
    if (selectedCampaign !== 'all') {
      const matchCampaign = o.campaign === selectedCampaign ||
        o.items.some(i => i.campaign === selectedCampaign) ||
        batches.find(b => b.batchCode === o.batchCode)?.campaign === selectedCampaign;
      if (!matchCampaign) return false;
    }
    // Logistics quick filters follow the campaign/item batch progress shown in each row.
    if (filterStatus !== 'all' && !groupOrderItemsByCampaign(o.items, o.campaign).some(group =>
      (selectedArtist === 'all' || group.artist === selectedArtist) &&
      (selectedCampaign === 'all' || group.campaign === selectedCampaign) &&
      quickFilterMatchesCampaign(o, group.artist, group.campaign)
    )) return false;
    // 關鍵字搜尋
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchId = o.id.toLowerCase().includes(q);
      const matchName = o.customerName.toLowerCase().includes(q);
      const matchPhone = o.phone.includes(q);
      const matchNick = getOrderNickname(o).toLowerCase().includes(q);
      const matchBatch = o.batchCode?.toLowerCase().includes(q);
      const matchBank = o.bankLastFive?.includes(q);
      const matchItem = o.items.some(item =>
        item.title.toLowerCase().includes(q) || item.selectedMember?.toLowerCase().includes(q)
      );
      if (!matchId && !matchName && !matchPhone && !matchNick && !matchBatch && !matchBank && !matchItem) return false;
    }
    return true;
  });
  const displayedOrders = orderSortMode === 'time'
    ? filteredOrders
    : [...filteredOrders].sort((left, right) => {
      const nameOrder = left.customerName.localeCompare(right.customerName, 'zh-Hant', { numeric: true, sensitivity: 'base' });
      const orderedName = orderSortMode === 'nameAsc' ? nameOrder : -nameOrder;
      return orderedName || right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id);
    });
  const cancelledOrders = orders.filter(order =>
    order.orderStatus === 'cancelled' ||
    (order.cancellationStatus && order.cancellationStatus !== 'none') ||
    Boolean(order.cancelledItems?.length)
  );
  const activeOrderCount = orders.filter(order =>
    order.orderStatus !== 'cancelled' && (!order.cancellationStatus || order.cancellationStatus === 'none')
  ).length;
  const nicknameByMemberEmail = new Map<string, string>();
  [...orders]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .forEach(order => {
      const key = order.email?.trim().toLowerCase();
      if (key && order.socialNickname?.trim() && !nicknameByMemberEmail.has(key)) {
        nicknameByMemberEmail.set(key, order.socialNickname.trim());
      }
    });
  const walletGroupMap: Record<string, {
    ownerEmail: string;
    ownerNickname: string;
    balance: number;
    transactions: WalletTransaction[];
  }> = {};
  walletTransactions.forEach(transaction => {
    const key = transaction.ownerEmail.trim().toLowerCase();
    const group = walletGroupMap[key] || (walletGroupMap[key] = {
      ownerEmail: transaction.ownerEmail,
      ownerNickname: memberNicknamesByEmail[key] || nicknameByMemberEmail.get(key) || '未填寫社群暱稱',
      balance: 0,
      transactions: [],
    });
    group.balance += transaction.amount;
    group.transactions.push(transaction);
  });
  const walletGroups = Object.values(walletGroupMap)
    .map(group => ({
      ...group,
      transactions: [...group.transactions].sort((a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    }))
    .sort((a, b) => {
      const latestA = a.transactions[0]?.createdAt || '';
      const latestB = b.transactions[0]?.createdAt || '';
      return new Date(latestB).getTime() - new Date(latestA).getTime();
    });

  // Multi-Selection Handlers
  const isAllSelected = filteredOrders.length > 0 && selectedOrderIds.length === filteredOrders.length;

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(filteredOrders.map(o => o.id));
    }
  };

  const handleToggleSelectOrder = (id: string) => {
    setSelectedOrderIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  // Batch Update Status for selected orders
  const handleBatchApplyStatus = () => {
    if (!isAdmin) {
      alert('⚠️ 權限不足：所有修改功能僅限管理員具備權限！');
      return;
    }
    if (selectedOrderIds.length === 0) return;
    const updates: Partial<Order> = { orderStatus: batchTargetStatus };
    if (isPaymentConfirmedByOrderStatus(batchTargetStatus)) updates.paymentStatus = 'paid';

    if (onBatchUpdateOrders) {
      onBatchUpdateOrders(selectedOrderIds, updates);
    } else {
      selectedOrderIds.forEach(id => {
        onUpdateOrderStatus(id, batchTargetStatus);
      });
    }

    const matchedStep = ORDER_STATUS_FLOW_STEPS.find(s => s.status === batchTargetStatus);
    setBatchToast(`已成功將選取的 ${selectedOrderIds.length} 筆訂單狀態同步更新為【${matchedStep?.label || batchTargetStatus}】！`);
    setTimeout(() => setBatchToast(''), 3000);
  };

  // Batch Mark as Paid for selected orders
  const handleBatchMarkPaid = () => {
    if (!isAdmin) {
      alert('⚠️ 權限不足：所有修改功能僅限管理員具備權限！');
      return;
    }
    if (selectedOrderIds.length === 0) return;
    const updates: Partial<Order> = {
      paymentStatus: 'paid',
      orderStatus: 'ordered'
    };

    if (onBatchUpdateOrders) {
      onBatchUpdateOrders(selectedOrderIds, updates);
    } else if (onUpdateOrderDetails) {
      selectedOrderIds.forEach(id => {
        onUpdateOrderDetails(id, updates);
      });
    }

    setBatchToast(`已成功將選取的 ${selectedOrderIds.length} 筆訂單標記為「已核帳入帳」，並推進至【3. 已下單】！`);
    setTimeout(() => setBatchToast(''), 3000);
  };

  // Batch Add Notes for selected orders
  const handleBatchAddNotes = () => {
    if (!isAdmin) {
      alert('⚠️ 權限不足：所有修改功能僅限管理員具備權限！');
      return;
    }
    if (selectedOrderIds.length === 0 || !batchNoteInput.trim()) return;
    if (onBatchUpdateOrders) {
      onBatchUpdateOrders(selectedOrderIds, { notes: batchNoteInput.trim() });
    } else if (onUpdateOrderDetails) {
      selectedOrderIds.forEach(id => {
        onUpdateOrderDetails(id, { notes: batchNoteInput.trim() });
      });
    }

    setBatchToast(`已為選取的 ${selectedOrderIds.length} 筆訂單附加團務備忘錄！`);
    setBatchNoteInput('');
    setTimeout(() => setBatchToast(''), 3000);
  };

  // Calculate statistics for the CURRENT FILTERED ORDERS (Level 1 Artist * & Level 2 Campaign *)
  const currentBatchOrders = filteredOrders.filter(order => order.orderStatus !== 'cancelled');
  const productsById = new Map(products.map(product => [product.id, product]));
  const partialOrderExistingExtraMap = new Map<string, number>();
  const partialOrderExtraMetaMap = new Map<string, { productId: string; title: string; selectedMember?: string }>();
  orders.forEach(order => (order.officialOrderBatchEntries || []).forEach(entry => {
    if (entry.artist !== selectedArtist || entry.campaign !== selectedCampaign) return;
    entry.items.forEach(item => {
      const variantKey = getOfficialOrderVariantKey(item.productId, item.selectedMember);
      partialOrderExistingExtraMap.set(variantKey, (partialOrderExistingExtraMap.get(variantKey) || 0) + (item.extraQuantity || 0));
      partialOrderExtraMetaMap.set(variantKey, { productId: item.productId, title: item.title, selectedMember: item.selectedMember });
    });
  }));
  const partialOrderProductMap = new Map<string, { variantKey: string; productId: string; selectedMember?: string; title: string; available: number; allocatedOrdered: number; extraOrdered: number; alreadyOrdered: number }>();
  if (selectedArtist !== 'all' && selectedCampaign !== 'all') {
    orders.filter(order => order.orderStatus !== 'cancelled').forEach(order => {
      const campaignStatus = getOrderCampaignStatus(order, selectedArtist, selectedCampaign, batches);
      const isLegacyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(campaignStatus);
      order.items.forEach(item => {
        if ((item.artist || '其他團體') !== selectedArtist || (item.campaign || order.campaign || 'Official_Campaign') !== selectedCampaign) return;
        const product = findCurrentProductForOrderItem(item, order.campaign, products, productsById);
        const title = product?.title || item.title;
        const variantKey = getOfficialOrderVariantKey(item.productId, item.selectedMember);
        const row = partialOrderProductMap.get(variantKey) || { variantKey, productId: item.productId, selectedMember: item.selectedMember, title, available: 0, allocatedOrdered: 0, extraOrdered: 0, alreadyOrdered: 0 };
        row.title = title;
        row.available += item.quantity;
        row.allocatedOrdered += typeof item.orderedQuantity === 'number'
          ? Math.max(0, Math.min(item.quantity, item.orderedQuantity))
          : isLegacyOrdered ? item.quantity : 0;
        partialOrderProductMap.set(variantKey, row);
      });
    });
  }
  const partialOrderBaseRows = Array.from(partialOrderProductMap.values());
  const partialOrderRowsByKey = new Map(partialOrderBaseRows.map(row => [row.variantKey, row]));
  partialOrderExtraMetaMap.forEach((meta, variantKey) => {
    if (partialOrderRowsByKey.has(variantKey)) return;
    const extraOrdered = Math.max(0, partialOrderExistingExtraMap.get(variantKey) || 0);
    partialOrderRowsByKey.set(variantKey, { variantKey, ...meta, available: 0, allocatedOrdered: 0, extraOrdered, alreadyOrdered: extraOrdered });
  });
  partialExtraVariantKeys.forEach(variantKey => {
    if (partialOrderRowsByKey.has(variantKey)) return;
    const [productId, selectedMember] = JSON.parse(variantKey) as [string, string];
    const product = productsById.get(productId);
    if (!product) return;
    const extraOrdered = Math.max(0, partialOrderExistingExtraMap.get(variantKey) || 0);
    partialOrderRowsByKey.set(variantKey, { variantKey, productId, selectedMember: selectedMember === '通版' ? undefined : selectedMember, title: product.title, available: 0, allocatedOrdered: 0, extraOrdered, alreadyOrdered: extraOrdered });
  });
  const partialOrderProductRows = Array.from(partialOrderRowsByKey.values()).map(row => {
    const extraOrdered = Math.max(0, partialOrderExistingExtraMap.get(row.variantKey) || 0);
    return { ...row, extraOrdered, alreadyOrdered: row.allocatedOrdered + extraOrdered };
  }).sort((left, right) => {
    const leftNumber = getOrderItemNumber(left.title);
    const rightNumber = getOrderItemNumber(right.title);
    if (leftNumber !== undefined && rightNumber !== undefined && leftNumber !== rightNumber) return leftNumber - rightNumber;
    if (leftNumber !== undefined && rightNumber === undefined) return -1;
    if (leftNumber === undefined && rightNumber !== undefined) return 1;
    const titleOrder = left.title.localeCompare(right.title, 'zh-Hant');
    if (titleOrder !== 0) return titleOrder;
    const leftMember = getOfficialOrderVariantLabel(left.selectedMember);
    const rightMember = getOfficialOrderVariantLabel(right.selectedMember);
    const rankA = ORDER_ITEM_MEMBER_ORDER.findIndex(member => member.toLocaleLowerCase() === leftMember.toLocaleLowerCase());
    const rankB = ORDER_ITEM_MEMBER_ORDER.findIndex(member => member.toLocaleLowerCase() === rightMember.toLocaleLowerCase());
    return (rankA < 0 ? Number.MAX_SAFE_INTEGER : rankA) - (rankB < 0 ? Number.MAX_SAFE_INTEGER : rankB) || leftMember.localeCompare(rightMember, 'zh-Hant');
  });
  const partialShipmentRows = partialOrderProductRows.map(row => {
    let alreadyInShipments = 0;
    let extraAlreadyInShipments = 0;
    orders.filter(order => order.orderStatus !== 'cancelled').forEach(order => {
      const campaignStatus = getOrderCampaignStatus(order, selectedArtist, selectedCampaign, batches);
      const legacyAlreadyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(campaignStatus);
      order.items.forEach(item => {
        if (getOfficialOrderVariantKey(item.productId, item.selectedMember) !== row.variantKey || item.artist !== selectedArtist || (item.campaign || order.campaign || 'Official_Campaign') !== selectedCampaign) return;
        alreadyInShipments += (item.shipmentProgress || []).reduce((sum, entry) => sum + Math.max(0, entry.quantity || 0), 0);
      });
      (order.officialOrderBatchEntries || []).filter(entry => entry.artist === selectedArtist && entry.campaign === selectedCampaign).forEach(entry => {
        entry.items.forEach(batchItem => {
          if (getOfficialOrderVariantKey(batchItem.productId, batchItem.selectedMember) !== row.variantKey) return;
          extraAlreadyInShipments += (batchItem.shipmentProgress || []).reduce((sum, progress) => sum + Math.max(0, progress.quantity || 0), 0);
        });
      });
    });
    const customerRemainingToReceive = Math.max(0, row.allocatedOrdered - alreadyInShipments);
    const extraRemainingToReceive = Math.max(0, row.extraOrdered - extraAlreadyInShipments);
    return { ...row, alreadyInShipments, extraAlreadyInShipments, customerRemainingToReceive, extraRemainingToReceive, remainingToReceive: customerRemainingToReceive + extraRemainingToReceive };
  });
  const partialShipmentDisplayGroups = Array.from(partialShipmentRows.reduce((groups, row) => {
    if (row.remainingToReceive <= 0) return groups;
    const group = groups.get(row.productId) || { productId: row.productId, title: row.title, variants: [] as typeof partialShipmentRows };
    group.variants.push(row);
    groups.set(row.productId, group);
    return groups;
  }, new Map<string, { productId: string; title: string; variants: typeof partialShipmentRows }>()).values());
  const partialShipmentDraftTotal = partialShipmentRows.reduce((sum, row) => sum + Math.max(0, Number(partialShipmentCountDrafts[row.variantKey]) || 0), 0);
  const partialShipmentLotMap = new Map<string, { id: string; label: string; createdAt: string; statusCode: OrderStatus; quantity: number; freightTotal: number; variants: Map<string, { productId: string; title: string; selectedMember?: string; variantKey: string; quantity: number; shippedQuantity: number; freightAmount: number; skuShippingRate?: number; isExtraStock: boolean }> }>();
  orders.forEach(order => {
    order.items.forEach(item => (item.shipmentProgress || []).filter(entry => entry.artist === selectedArtist && entry.campaign === selectedCampaign).forEach(entry => {
      const lot = partialShipmentLotMap.get(entry.shipmentId) || { id: entry.shipmentId, label: entry.shipmentLabel, createdAt: entry.createdAt, statusCode: entry.statusCode, quantity: 0, freightTotal: 0, variants: new Map<string, { productId: string; title: string; selectedMember?: string; variantKey: string; quantity: number; shippedQuantity: number; freightAmount: number; skuShippingRate?: number; isExtraStock: boolean }>() };
      lot.quantity += entry.quantity;
      lot.freightTotal += entry.freightAmount || 0;
      const variantKey = getOfficialOrderVariantKey(item.productId, item.selectedMember);
      const key = `${variantKey}:order`;
      const variant = lot.variants.get(key) || { productId: item.productId, title: item.title, selectedMember: item.selectedMember, variantKey, quantity: 0, shippedQuantity: 0, freightAmount: 0, isExtraStock: false };
      variant.quantity += entry.quantity;
      if (['domestic_shipping', 'shipment_completed', 'completed'].includes(entry.statusCode)) variant.shippedQuantity += entry.quantity;
      variant.freightAmount += entry.freightAmount || 0;
      if (entry.skuShippingRate !== undefined) variant.skuShippingRate = entry.skuShippingRate;
      lot.variants.set(key, variant);
      partialShipmentLotMap.set(entry.shipmentId, lot);
    }));
    (order.officialOrderBatchEntries || []).filter(entry => entry.artist === selectedArtist && entry.campaign === selectedCampaign).forEach(batchEntry => batchEntry.items.forEach(item => (item.shipmentProgress || []).forEach(progress => {
      const lot = partialShipmentLotMap.get(progress.shipmentId) || { id: progress.shipmentId, label: progress.shipmentLabel, createdAt: progress.createdAt, statusCode: progress.statusCode, quantity: 0, freightTotal: 0, variants: new Map<string, { productId: string; title: string; selectedMember?: string; variantKey: string; quantity: number; shippedQuantity: number; freightAmount: number; skuShippingRate?: number; isExtraStock: boolean }>() };
      lot.quantity += progress.quantity;
      const variantKey = getOfficialOrderVariantKey(item.productId, item.selectedMember);
      const key = `${variantKey}:extra`;
      const variant = lot.variants.get(key) || { productId: item.productId, title: item.title, selectedMember: item.selectedMember, variantKey, quantity: 0, shippedQuantity: 0, freightAmount: 0, isExtraStock: true };
      variant.quantity += progress.quantity;
      if (progress.skuShippingRate !== undefined) variant.skuShippingRate = progress.skuShippingRate;
      lot.variants.set(key, variant);
      partialShipmentLotMap.set(progress.shipmentId, lot);
    })));
  });
  const partialShipmentLots = Array.from(partialShipmentLotMap.values()).sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  const savePartialShipment = () => {
    if (!isAdmin || !onUpdateOrderDetails || selectedArtist === 'all' || selectedCampaign === 'all') return;
    const counts = new Map<string, number>();
    for (const row of partialShipmentRows) {
      const rawValue = partialShipmentCountDrafts[row.variantKey] || '0';
      const count = Number(rawValue);
      if (!Number.isInteger(count) || count < 0 || count > row.remainingToReceive) {
        window.alert(`「${row.title}（${getOfficialOrderVariantLabel(row.selectedMember)}）」本次數量需在 0 到 ${row.remainingToReceive} 件之間。`);
        return;
      }
      counts.set(row.variantKey, count);
    }
    if (![...counts.values()].some(count => count > 0)) {
      window.alert('請輸入至少一項本次到貨數量。');
      return;
    }

    const now = new Date().toISOString();
    const shipmentId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `shipment-${Date.now()}`;
    const shipmentLabel = `${selectedCampaign} 到貨批次 ${new Date(now).toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' })}`;
    const eligibleOrders = orders.filter(order => order.orderStatus !== 'cancelled');
    const orderedOrders = [...eligibleOrders]
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
    const remainingCounts = new Map(counts);
    const updatedOrders = new Map<string, Order>();
    let customerAssignedTotal = 0;
    for (const [variantKey, requestedQuantity] of counts) {
      let leftToAllocate = requestedQuantity;
      const skuOrders = eligibleOrders.flatMap(order => {
        const campaignStatus = getOrderCampaignStatus(order, selectedArtist, selectedCampaign, batches);
        const legacyAlreadyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(campaignStatus);
        return order.items.flatMap((item, itemIndex) => {
          if ((item.artist || '其他團體') !== selectedArtist || (item.campaign || order.campaign || 'Official_Campaign') !== selectedCampaign || getOfficialOrderVariantKey(item.productId, item.selectedMember) !== variantKey) return [];
          const orderedQuantity = typeof item.orderedQuantity === 'number'
            ? Math.max(0, Math.min(item.quantity, item.orderedQuantity))
            : legacyAlreadyOrdered ? item.quantity : 0;
          const alreadyAllocated = (item.shipmentProgress || []).reduce((sum, entry) => sum + Math.max(0, entry.quantity || 0), 0);
          const available = Math.max(0, orderedQuantity - alreadyAllocated);
          return available > 0 ? [{ order, itemIndex, available }] : [];
        });
      }).sort((left, right) => left.order.createdAt.localeCompare(right.order.createdAt) || left.order.id.localeCompare(right.order.id) || left.itemIndex - right.itemIndex);

      for (const candidate of skuOrders) {
        if (leftToAllocate <= 0) break;
        const assigned = Math.min(candidate.available, leftToAllocate);
        const currentOrder = updatedOrders.get(candidate.order.id) || candidate.order;
        const items = currentOrder.items.map((item, itemIndex) => itemIndex !== candidate.itemIndex ? item : {
          ...item,
          shipmentProgress: [...(item.shipmentProgress || []), {
            shipmentId,
            shipmentLabel,
            artist: selectedArtist,
            campaign: selectedCampaign,
            quantity: assigned,
            statusCode: partialShipmentStartStatus,
            createdAt: now,
            updatedAt: now,
          }],
        });
        updatedOrders.set(candidate.order.id, { ...currentOrder, items });
        customerAssignedTotal += assigned;
        leftToAllocate -= assigned;
      }
      remainingCounts.set(variantKey, leftToAllocate);
    }

    let extraAssignedTotal = 0;
    for (const order of orderedOrders) {
      const baseOrder = updatedOrders.get(order.id) || order;
      let changed = false;
      const officialOrderBatchEntries = (baseOrder.officialOrderBatchEntries || []).map(batchEntry => {
        if (batchEntry.artist !== selectedArtist || batchEntry.campaign !== selectedCampaign) return batchEntry;
        const items = batchEntry.items.map(batchItem => {
          const variantKey = getOfficialOrderVariantKey(batchItem.productId, batchItem.selectedMember);
          const leftToAllocate = remainingCounts.get(variantKey) || 0;
          if (leftToAllocate <= 0 || (batchItem.extraQuantity || 0) <= 0) return batchItem;
          const alreadyReceived = (batchItem.shipmentProgress || []).reduce((sum, progress) => sum + Math.max(0, progress.quantity || 0), 0);
          const available = Math.max(0, (batchItem.extraQuantity || 0) - alreadyReceived);
          const assigned = Math.min(available, leftToAllocate);
          if (assigned <= 0) return batchItem;
          changed = true;
          extraAssignedTotal += assigned;
          remainingCounts.set(variantKey, leftToAllocate - assigned);
          return {
            ...batchItem,
            shipmentProgress: [...(batchItem.shipmentProgress || []), {
              shipmentId,
              shipmentLabel,
              quantity: assigned,
              statusCode: partialShipmentStartStatus,
              createdAt: now,
              updatedAt: now,
            }],
          };
        });
        return changed ? { ...batchEntry, items } : batchEntry;
      });
      if (changed) updatedOrders.set(order.id, { ...baseOrder, officialOrderBatchEntries });
    }
    const unmatched = Array.from(remainingCounts.values()).reduce((sum, value) => sum + value, 0);
    if (unmatched > 0) {
      window.alert('分配數量與訂單資料不一致，這次沒有儲存。請重新整理後確認各品項已下單數量。');
      return;
    }
    setIsSavingPartialShipment(true);
    setPartialShipmentNotice('');
    updatedOrders.forEach((order, orderId) => onUpdateOrderDetails(orderId, { items: order.items, officialOrderBatchEntries: order.officialOrderBatchEntries }));
    setPartialShipmentCountDrafts({});
    setPartialShipmentNotice(`已建立「${shipmentLabel}」，共登記 ${partialShipmentDraftTotal.toLocaleString()} 件（客人訂單 ${customerAssignedTotal.toLocaleString()} 件、多下單庫存 ${extraAssignedTotal.toLocaleString()} 件）。抵台後可在下方批次紀錄填入各品項單件國際運費，二補只計算會員分配數量。`);
    setIsSavingPartialShipment(false);
  };
  const getPartialShipmentProductRateKey = (shipmentId: string, productId: string) => JSON.stringify([shipmentId, productId]);
  const savePartialShipmentFreight = (lotId: string) => {
    if (!isAdmin || !onUpdateOrderDetails) return;
    const lot = partialShipmentLots.find(item => item.id === lotId);
    if (!lot) return;
    const productRates = new Map<string, number>();
    for (const variant of lot.variants.values()) {
      if (productRates.has(variant.productId)) continue;
      const draft = partialShipmentSkuRateDrafts[getPartialShipmentProductRateKey(lotId, variant.productId)];
      const savedRate = Array.from(lot.variants.values()).find(item => item.productId === variant.productId && item.skuShippingRate !== undefined)?.skuShippingRate;
      const rate = Number(draft ?? savedRate ?? 0);
      if (!Number.isInteger(rate) || rate < 0) {
        window.alert(`「${variant.title}」單件運費請輸入 0 或正整數。`);
        return;
      }
      productRates.set(variant.productId, rate);
    }
    const now = new Date().toISOString();
    const orderFees = new Map<string, number>();
    const updated = new Map<string, Order>();
    orders.forEach(order => {
      if (order.orderStatus === 'cancelled') return;
      let changed = false;
      const items = order.items.map(item => {
        const rate = productRates.get(item.productId);
        if (rate === undefined || !item.shipmentProgress?.some(progress => progress.shipmentId === lotId && progress.artist === selectedArtist && progress.campaign === selectedCampaign)) return item;
        changed = true;
        return {
          ...item,
          shipmentProgress: item.shipmentProgress.map(progress => {
            if (progress.shipmentId !== lotId || progress.artist !== selectedArtist || progress.campaign !== selectedCampaign) return progress;
            const fee = Math.round(Math.max(0, progress.quantity || 0) * rate);
            orderFees.set(order.id, (orderFees.get(order.id) || 0) + fee);
            return { ...progress, skuShippingRate: rate, freightAmount: fee, updatedAt: now };
          }),
        };
      });
      const officialOrderBatchEntries = (order.officialOrderBatchEntries || []).map(entry => {
        if (entry.artist !== selectedArtist || entry.campaign !== selectedCampaign) return entry;
        let entryChanged = false;
        const entryItems = entry.items.map(item => {
          const rate = productRates.get(item.productId);
          if (rate === undefined || !item.shipmentProgress?.some(progress => progress.shipmentId === lotId)) return item;
          entryChanged = true;
          return { ...item, shipmentProgress: item.shipmentProgress.map(progress => progress.shipmentId === lotId ? { ...progress, skuShippingRate: rate, updatedAt: now } : progress) };
        });
        if (entryChanged) changed = true;
        return entryChanged ? { ...entry, items: entryItems } : entry;
      });
      const orderFee = orderFees.get(order.id);
      let campaignArrivalFreight = order.campaignArrivalFreight;
      if (orderFee !== undefined) {
        const key = getCampaignStatusKey(selectedArtist, selectedCampaign);
        const records = (campaignArrivalFreight?.[key] || []).filter(batch => batch.shipmentId !== lotId);
        records.push({ shipmentId: lotId, shipmentLabel: lot.label, shipmentDate: lot.createdAt, amount: Math.round(orderFee) });
        campaignArrivalFreight = { ...campaignArrivalFreight, [key]: records };
        changed = true;
      }
      if (changed) updated.set(order.id, { ...order, items, officialOrderBatchEntries, ...(campaignArrivalFreight ? { campaignArrivalFreight } : {}) });
    });
    if (!updated.size) {
      window.alert('找不到這筆到貨批次的商品分配紀錄，請重新整理後再試。');
      return;
    }
    updated.forEach((order, orderId) => onUpdateOrderDetails(orderId, { items: order.items, officialOrderBatchEntries: order.officialOrderBatchEntries, campaignArrivalFreight: order.campaignArrivalFreight }));
    setPartialShipmentSkuRateDrafts(current => {
      const next = { ...current };
      for (const productId of new Set(Array.from(lot.variants.values(), variant => variant.productId))) delete next[getPartialShipmentProductRateKey(lotId, productId)];
      return next;
    });
    const allocatedUnits = Array.from(lot.variants.values()).filter(variant => !variant.isExtraStock).reduce((sum, variant) => sum + variant.quantity, 0);
    const batchFreight = Array.from(orderFees.values()).reduce((sum, amount) => sum + amount, 0);
    setPartialShipmentNotice(`已儲存「${lot.label}」各品項單件運費；會員實際分配 ${allocatedUnits.toLocaleString()} 件，本批計入訂單的二補運費合計 NT$ ${batchFreight.toLocaleString()}，多買庫存不計入。`);
  };
  const getPartialShipmentEditKey = (shipmentId: string, variantKey: string, isExtraStock: boolean) => JSON.stringify([shipmentId, variantKey, isExtraStock]);
  const savePartialShipmentQuantity = (lotId: string, variant: { productId: string; title: string; selectedMember?: string; variantKey: string; quantity: number; isExtraStock: boolean }) => {
    if (!isAdmin || !onUpdateOrderDetails) return;
    const lot = partialShipmentLots.find(item => item.id === lotId);
    if (!lot) return;
    const editKey = getPartialShipmentEditKey(lotId, variant.variantKey, variant.isExtraStock);
    const requested = Number(partialShipmentQuantityDrafts[editKey]);
    const currentQuantity = variant.quantity;
    if (!Number.isInteger(requested) || requested < 0) {
      window.alert('請輸入 0 或正整數。');
      return;
    }
    if (requested === currentQuantity) {
      setEditingPartialShipmentKey('');
      return;
    }

    const orderedOrders = [...orders].filter(order => order.orderStatus !== 'cancelled').sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
    const updates = new Map<string, Order>();
    let remaining = Math.abs(requested - currentQuantity);
    const increasing = requested > currentQuantity;
    if (variant.isExtraStock) {
      const entries = orderedOrders.flatMap(order => (order.officialOrderBatchEntries || []).flatMap((entry, entryIndex) => entry.artist === selectedArtist && entry.campaign === selectedCampaign
        ? entry.items.map((item, itemIndex) => ({ order, entry, entryIndex, item, itemIndex }))
        : []))
        .filter(row => getOfficialOrderVariantKey(row.item.productId, row.item.selectedMember) === variant.variantKey && (row.item.extraQuantity || 0) > 0);
      if (increasing) {
        const otherShipmentQuantity = entries.reduce((sum, row) => sum + (row.item.shipmentProgress || []).filter(progress => progress.shipmentId !== lotId).reduce((total, progress) => total + Math.max(0, progress.quantity || 0), 0), 0);
        const extraTotal = entries.reduce((sum, row) => sum + (row.item.extraQuantity || 0), 0);
        const maxQuantity = Math.max(currentQuantity, extraTotal - otherShipmentQuantity);
        if (requested > maxQuantity) {
          window.alert(`此品項可增加的多買到貨上限為 ${maxQuantity} 件。`);
          return;
        }
        for (const row of entries) {
          if (remaining <= 0) break;
          const currentOrder = updates.get(row.order.id) || row.order;
          let itemIndexInOrder = -1;
          const officialOrderBatchEntries = (currentOrder.officialOrderBatchEntries || []).map(entry => {
            const items = entry.items.map((item, itemIndex) => {
              if (entry.batchId !== row.entry.batchId || itemIndex !== row.itemIndex || remaining <= 0) return item;
              itemIndexInOrder = itemIndex;
              const otherReceived = (item.shipmentProgress || []).filter(progress => progress.shipmentId !== lotId).reduce((sum, progress) => sum + Math.max(0, progress.quantity || 0), 0);
              const alreadyInThisLot = (item.shipmentProgress || []).filter(progress => progress.shipmentId === lotId).reduce((sum, progress) => sum + Math.max(0, progress.quantity || 0), 0);
              const room = Math.max(0, (item.extraQuantity || 0) - otherReceived - alreadyInThisLot);
              const add = Math.min(room, remaining);
              if (add <= 0) return item;
              remaining -= add;
              const shipmentProgress = item.shipmentProgress || [];
              const existing = shipmentProgress.find(progress => progress.shipmentId === lotId);
              const nextProgress = existing
                ? shipmentProgress.map(progress => progress.shipmentId === lotId ? { ...progress, quantity: progress.quantity + add, updatedAt: new Date().toISOString() } : progress)
                : [...shipmentProgress, { shipmentId: lotId, shipmentLabel: lot.label, quantity: add, statusCode: lot.statusCode, createdAt: lot.createdAt, updatedAt: new Date().toISOString() }];
              return { ...item, shipmentProgress: nextProgress };
            });
            return entry.batchId === row.entry.batchId ? { ...entry, items } : entry;
          });
          if (itemIndexInOrder >= 0) updates.set(row.order.id, { ...currentOrder, officialOrderBatchEntries });
        }
      } else {
        for (const row of [...entries].reverse()) {
          if (remaining <= 0) break;
          const currentOrder = updates.get(row.order.id) || row.order;
          let removed = false;
          const officialOrderBatchEntries = (currentOrder.officialOrderBatchEntries || []).map(entry => {
            if (entry.batchId !== row.entry.batchId) return entry;
            const items = entry.items.map((item, itemIndex) => {
              if (itemIndex !== row.itemIndex || getOfficialOrderVariantKey(item.productId, item.selectedMember) !== variant.variantKey || remaining <= 0) return item;
              const shipmentProgress = [...(item.shipmentProgress || [])];
              const index = shipmentProgress.findIndex(progress => progress.shipmentId === lotId);
              if (index < 0) return item;
              const reduction = Math.min(remaining, shipmentProgress[index].quantity);
              remaining -= reduction;
              removed = true;
              const nextQuantity = shipmentProgress[index].quantity - reduction;
              const nextProgress = nextQuantity > 0
                ? shipmentProgress.map((progress, progressIndex) => progressIndex === index ? { ...progress, quantity: nextQuantity, updatedAt: new Date().toISOString() } : progress)
                : shipmentProgress.filter((_, progressIndex) => progressIndex !== index);
              return { ...item, shipmentProgress: nextProgress };
            });
            return { ...entry, items };
          });
          if (removed) updates.set(row.order.id, { ...currentOrder, officialOrderBatchEntries });
        }
      }
    } else {
      const orderItems = orderedOrders.flatMap(order => order.items.map((item, itemIndex) => ({ order, item, itemIndex })))
        .filter(row => row.item.artist === selectedArtist && (row.item.campaign || row.order.campaign || 'Official_Campaign') === selectedCampaign && getOfficialOrderVariantKey(row.item.productId, row.item.selectedMember) === variant.variantKey);
      if (increasing) {
        const capacity = orderItems.reduce((sum, row) => {
          const other = (row.item.shipmentProgress || []).filter(progress => progress.shipmentId !== lotId).reduce((total, progress) => total + Math.max(0, progress.quantity || 0), 0);
          const campaignStatus = getOrderCampaignStatus(row.order, selectedArtist, selectedCampaign, batches);
          const legacyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(campaignStatus);
          const orderedQuantity = typeof row.item.orderedQuantity === 'number' ? Math.max(0, Math.min(row.item.quantity, row.item.orderedQuantity)) : legacyOrdered ? row.item.quantity : 0;
          return sum + Math.max(0, orderedQuantity - other);
        }, 0);
        if (requested > currentQuantity + Math.max(0, capacity - currentQuantity)) {
          window.alert(`此品項可增加的客人到貨上限為 ${currentQuantity + Math.max(0, capacity - currentQuantity)} 件。`);
          return;
        }
        for (const row of orderItems) {
          if (remaining <= 0) break;
          const currentOrder = updates.get(row.order.id) || row.order;
          let assigned = 0;
          const items = currentOrder.items.map((item, itemIndex) => {
            if (itemIndex !== row.itemIndex || remaining <= 0) return item;
            const otherReceived = (item.shipmentProgress || []).filter(progress => progress.shipmentId !== lotId).reduce((sum, progress) => sum + Math.max(0, progress.quantity || 0), 0);
            const thisBatch = (item.shipmentProgress || []).filter(progress => progress.shipmentId === lotId).reduce((sum, progress) => sum + Math.max(0, progress.quantity || 0), 0);
            const campaignStatus = getOrderCampaignStatus(row.order, selectedArtist, selectedCampaign, batches);
            const legacyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(campaignStatus);
            const orderedQuantity = typeof item.orderedQuantity === 'number' ? Math.max(0, Math.min(item.quantity, item.orderedQuantity)) : legacyOrdered ? item.quantity : 0;
            const add = Math.min(Math.max(0, orderedQuantity - otherReceived - thisBatch), remaining);
            if (add <= 0) return item;
            remaining -= add;
            assigned = add;
            const shipmentProgress = item.shipmentProgress || [];
            const existing = shipmentProgress.find(progress => progress.shipmentId === lotId);
            const nextProgress = existing
              ? shipmentProgress.map(progress => progress.shipmentId === lotId ? { ...progress, quantity: progress.quantity + add, freightAmount: progress.skuShippingRate === undefined ? progress.freightAmount : Math.round((progress.quantity + add) * progress.skuShippingRate), updatedAt: new Date().toISOString() } : progress)
              : [...shipmentProgress, { shipmentId: lotId, shipmentLabel: lot.label, artist: selectedArtist, campaign: selectedCampaign, quantity: add, statusCode: lot.statusCode, createdAt: lot.createdAt, updatedAt: new Date().toISOString() }];
            return { ...item, shipmentProgress: nextProgress };
          });
          if (assigned > 0) updates.set(row.order.id, { ...currentOrder, items });
        }
      } else {
        for (const row of [...orderItems].reverse()) {
          if (remaining <= 0) break;
          const currentOrder = updates.get(row.order.id) || row.order;
          let removed = false;
          const items = currentOrder.items.map((item, itemIndex) => {
            if (itemIndex !== row.itemIndex || remaining <= 0) return item;
            const shipmentProgress = [...(item.shipmentProgress || [])];
            const index = shipmentProgress.findIndex(progress => progress.shipmentId === lotId);
            if (index < 0) return item;
            const reduction = Math.min(remaining, shipmentProgress[index].quantity);
            remaining -= reduction;
            removed = true;
            const originalProgress = shipmentProgress[index];
            const nextQuantity = originalProgress.quantity - reduction;
            const nextFreight = originalProgress.skuShippingRate !== undefined
              ? Math.round(nextQuantity * originalProgress.skuShippingRate)
              : originalProgress.freightAmount && originalProgress.quantity > 0
              ? Math.floor(originalProgress.freightAmount * nextQuantity / originalProgress.quantity)
              : originalProgress.freightAmount;
            const nextProgress = nextQuantity > 0
              ? shipmentProgress.map((progress, progressIndex) => progressIndex === index ? { ...progress, quantity: nextQuantity, freightAmount: nextFreight, updatedAt: new Date().toISOString() } : progress)
              : shipmentProgress.filter((_, progressIndex) => progressIndex !== index);
            return { ...item, shipmentProgress: nextProgress };
          });
          if (removed) updates.set(row.order.id, { ...currentOrder, items });
        }
      }
    }
    if (remaining > 0) {
      window.alert('調整數量超過此品項可登記的到貨數量，資料未儲存。');
      return;
    }
    updates.forEach((order, orderId) => {
      const key = getCampaignStatusKey(selectedArtist, selectedCampaign);
      const batchLines = order.items.flatMap(item => item.shipmentProgress || []).filter(progress => progress.shipmentId === lotId && progress.artist === selectedArtist && progress.campaign === selectedCampaign);
      const ratedLines = batchLines.filter(progress => progress.skuShippingRate !== undefined);
      let campaignArrivalFreight = order.campaignArrivalFreight;
      if (ratedLines.length > 0 || (campaignArrivalFreight?.[key] || []).some(batch => batch.shipmentId === lotId)) {
        const campaignBatches = (campaignArrivalFreight?.[key] || []).filter(batch => batch.shipmentId !== lotId);
        if (ratedLines.length > 0) campaignBatches.push({ shipmentId: lotId, shipmentLabel: lot.label, shipmentDate: lot.createdAt, amount: Math.round(ratedLines.reduce((sum, progress) => sum + progress.quantity * (progress.skuShippingRate || 0), 0)) });
        campaignArrivalFreight = { ...campaignArrivalFreight, [key]: campaignBatches };
      }
      onUpdateOrderDetails(orderId, { items: order.items, officialOrderBatchEntries: order.officialOrderBatchEntries, ...(campaignArrivalFreight ? { campaignArrivalFreight } : {}) });
    });
    setPartialShipmentQuantityDrafts(current => { const next = { ...current }; delete next[editKey]; return next; });
    setEditingPartialShipmentKey('');
  };

  const updatePartialShipmentStatus = (shipmentId: string, statusCode: OrderStatus) => {
    if (!isAdmin || !onUpdateOrderDetails) return;
    const updatedOrders = new Map<string, Order>();
    orders.forEach(order => {
      let changed = false;
      const items = order.items.map(item => {
        let itemChanged = false;
        const shipmentProgress = item.shipmentProgress?.map(entry => {
          if (entry.shipmentId !== shipmentId || entry.statusCode === statusCode) return entry;
          changed = true;
          itemChanged = true;
          return { ...entry, statusCode, updatedAt: new Date().toISOString() };
        });
        return itemChanged && shipmentProgress ? { ...item, shipmentProgress } : item;
      });
      const officialOrderBatchEntries = (order.officialOrderBatchEntries || []).map(batchEntry => {
        let entryChanged = false;
        const batchItems = batchEntry.items.map(batchItem => {
          let itemChanged = false;
          const shipmentProgress = batchItem.shipmentProgress?.map(progress => {
            if (progress.shipmentId !== shipmentId || progress.statusCode === statusCode) return progress;
            changed = true;
            entryChanged = true;
            itemChanged = true;
            return { ...progress, statusCode, updatedAt: new Date().toISOString() };
          });
          return itemChanged && shipmentProgress ? { ...batchItem, shipmentProgress } : batchItem;
        });
        return entryChanged ? { ...batchEntry, items: batchItems } : batchEntry;
      });
      if (changed) updatedOrders.set(order.id, { ...order, items, officialOrderBatchEntries });
    });
    updatedOrders.forEach((order, orderId) => onUpdateOrderDetails(orderId, { items: order.items, officialOrderBatchEntries: order.officialOrderBatchEntries }));
  };
  const exportOfficialOrderHistoryBackup = async (artist: string, campaign: string): Promise<boolean> => {
    const orderRows: { id: string; data: Order; cancellation_status: Order['cancellationStatus'] }[] = [];
    for (let from = 0; ; from += 500) {
      const { data, error } = await supabase.from('orders')
        .select('id,data,cancellation_status')
        .order('created_at', { ascending: true })
        .range(from, from + 499);
      if (error) {
        window.alert(`讀取訂單失敗，沒有匯出檔案：${error.message}`);
        return false;
      }
      const page = (data || []) as { id: string; data: Order; cancellation_status: Order['cancellationStatus'] }[];
      orderRows.push(...page);
      if (page.length < 500) break;
    }
    const normalizedKey = (value?: string) => (value || '').trim().toLocaleLowerCase();
    const targetArtist = normalizedKey(artist);
    const targetCampaign = normalizedKey(campaign);
    const merged = new Map<string, { title: string; selectedMember: string; quantity: number; extraQuantity: number }>();
    const processedBatchItems = new Set<string>();
    orderRows.forEach(({ data: order, cancellation_status }) => {
      if (!order || order.orderStatus === 'cancelled' || (cancellation_status && cancellation_status !== 'none')) return;
      (order.items || []).forEach(item => {
        // Historical order snapshots can omit artist/campaign even though the
        // current product record and the order's campaign still identify them.
        const product = findCurrentProductForOrderItem(item, order.campaign, products, productsById);
        const itemArtist = item.artist || product?.artist;
        const itemCampaign = item.campaign || product?.campaign || order.campaign || 'Official_Campaign';
        if (normalizedKey(itemArtist) !== targetArtist || normalizedKey(itemCampaign) !== targetCampaign) return;
        const member = getOfficialOrderVariantLabel(item.selectedMember);
        const key = `${normalizedKey(item.title)}::${normalizedKey(member)}`;
        const row = merged.get(key) || { title: item.title.trim(), selectedMember: member, quantity: 0, extraQuantity: 0 };
        row.quantity += Math.max(0, item.quantity || 0);
        merged.set(key, row);
      });
      [...(order.officialOrderBatchEntries || []), ...(order.archivedOfficialOrderBatchEntries || [])].forEach(entry => {
        if (normalizedKey(entry.artist) !== targetArtist || normalizedKey(entry.campaign) !== targetCampaign) return;
        entry.items.forEach(item => {
          const member = getOfficialOrderVariantLabel(item.selectedMember);
          const key = `${normalizedKey(item.title)}::${normalizedKey(member)}`;
          const batchItemKey = `${entry.batchId}::${targetArtist}::${targetCampaign}::${item.productId}::${normalizedKey(member)}`;
          const row = merged.get(key) || { title: item.title.trim(), selectedMember: member, quantity: 0, extraQuantity: 0 };
          // The same official purchase batch is copied onto every order it
          // affects. Count its seller surplus once, not once per buyer order.
          if (!processedBatchItems.has(batchItemKey)) row.extraQuantity += item.extraQuantity || 0;
          processedBatchItems.add(batchItemKey);
          merged.set(key, row);
        });
      });
    });
    const rows = Array.from(merged.values()).sort((left, right) => left.title.localeCompare(right.title, 'zh-Hant') || left.selectedMember.localeCompare(right.selectedMember, 'zh-Hant'));
    if (rows.length === 0) {
      window.alert('此檔期找不到買家訂單或多下單紀錄，未匯出空白檔案。');
      return false;
    }
    const csv = '\uFEFF' + [['品項名稱', '規格/成員', '買家總訂購數', '賣家多訂數'], ...rows.map(row => [
      row.title, row.selectedMember, row.quantity, Math.max(0, row.extraQuantity),
    ])].map(values => values.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `分批下單與多下單數量_${artist}_${campaign}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  };
  const reduceOfficialOrderBatchQuantity = (entry: OfficialOrderBatchEntry, item: OfficialOrderBatchEntry['items'][number], draftKey: string) => {
    if (!isAdmin || !onUpdateOrderDetails) return;
    const requested = Number(partialOrderBatchQuantityDrafts[draftKey]);
    const variantKey = getOfficialOrderVariantKey(item.productId, item.selectedMember);
    const matchingOrders = orders.filter(order => (order.officialOrderBatchEntries || []).some(batchEntry => batchEntry.batchId === entry.batchId && batchEntry.artist === entry.artist && batchEntry.campaign === entry.campaign && batchEntry.items.some(batchItem => getOfficialOrderVariantKey(batchItem.productId, batchItem.selectedMember) === variantKey)));
    const currentQuantity = matchingOrders.reduce((sum, order) => sum + (order.officialOrderBatchEntries || []).filter(batchEntry => batchEntry.batchId === entry.batchId).flatMap(batchEntry => batchEntry.items).filter(batchItem => getOfficialOrderVariantKey(batchItem.productId, batchItem.selectedMember) === variantKey).reduce((qty, batchItem) => qty + batchItem.quantity, 0), 0);
    if (!Number.isInteger(requested) || requested < 0 || requested > currentQuantity) {
      window.alert(`請輸入 0 到 ${currentQuantity} 之間的整數；此處只調低已登記數量。`);
      return;
    }
    let toRemove = currentQuantity - requested;
    if (toRemove === 0) { setEditingPartialOrderBatchKey(''); return; }
    const orderedNewestFirst = [...matchingOrders].sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));
    orderedNewestFirst.forEach(order => {
      if (toRemove <= 0) return;
      let orderReduction = 0;
      const officialOrderBatchEntries = (order.officialOrderBatchEntries || []).map(batchEntry => {
        if (batchEntry.batchId !== entry.batchId) return batchEntry;
        const items = batchEntry.items.map(batchItem => {
          if (getOfficialOrderVariantKey(batchItem.productId, batchItem.selectedMember) !== variantKey || toRemove <= 0) return batchItem;
          const reduction = Math.min(batchItem.quantity, toRemove);
          toRemove -= reduction;
          orderReduction += reduction;
          return { ...batchItem, quantity: batchItem.quantity - reduction };
        }).filter(batchItem => batchItem.quantity > 0 || (batchItem.extraQuantity || 0) !== 0);
        return { ...batchEntry, items };
      }).filter(batchEntry => batchEntry.items.length > 0);
      if (orderReduction <= 0) return;
      let itemReduction = orderReduction;
      const items = order.items.map(orderItem => {
        if (orderItem.productId !== item.productId || getOfficialOrderVariantKey(orderItem.productId, orderItem.selectedMember) !== variantKey || orderItem.artist !== entry.artist || (orderItem.campaign || order.campaign || 'Official_Campaign') !== entry.campaign || itemReduction <= 0) return orderItem;
        const reduction = Math.min(itemReduction, orderItem.orderedQuantity ?? orderItem.quantity);
        itemReduction -= reduction;
        const newOrderedQuantity = Math.max(0, (orderItem.orderedQuantity ?? orderItem.quantity) - reduction);
        let remainingShipmentQuantity = newOrderedQuantity;
        const shipmentProgress = [...(orderItem.shipmentProgress || [])].sort((left, right) => left.createdAt.localeCompare(right.createdAt)).flatMap(progress => {
          if (progress.artist !== entry.artist || progress.campaign !== entry.campaign) return [progress];
          const retained = Math.min(progress.quantity, remainingShipmentQuantity);
          remainingShipmentQuantity -= retained;
          return retained > 0 ? [{ ...progress, quantity: retained }] : [];
        });
        return { ...orderItem, orderedQuantity: newOrderedQuantity, shipmentProgress };
      });
      onUpdateOrderDetails(order.id, { items, officialOrderBatchEntries });
    });
    setPartialOrderBatchQuantityDrafts(previous => { const next = { ...previous }; delete next[draftKey]; return next; });
    setEditingPartialOrderBatchKey('');
  };
  const updateOfficialOrderBatchExtraQuantity = (entry: OfficialOrderBatchEntry, item: OfficialOrderBatchEntry['items'][number], draftKey: string) => {
    if (!isAdmin || !onUpdateOrderDetails) return;
    const requested = Number(partialOrderBatchQuantityDrafts[draftKey]);
    const variantKey = getOfficialOrderVariantKey(item.productId, item.selectedMember);
    const records = orders.flatMap(order => (order.officialOrderBatchEntries || [])
      .filter(batchEntry => batchEntry.batchId === entry.batchId && batchEntry.artist === entry.artist && batchEntry.campaign === entry.campaign)
      .flatMap(batchEntry => batchEntry.items
        .filter(batchItem => getOfficialOrderVariantKey(batchItem.productId, batchItem.selectedMember) === variantKey)
        .map(batchItem => ({ order, batchEntry, batchItem }))));
    const currentQuantity = records.reduce((sum, record) => sum + (record.batchItem.extraQuantity || 0), 0);
    const alreadyReceived = records.reduce((sum, record) => sum + (record.batchItem.shipmentProgress || []).reduce((quantity, progress) => quantity + Math.max(0, progress.quantity || 0), 0), 0);
    if (!Number.isInteger(requested) || requested < alreadyReceived) {
      window.alert(`請輸入 ${alreadyReceived} 或以上的整數；已登記到貨的多下單數量不能調低。`);
      return;
    }
    let delta = requested - currentQuantity;
    if (delta === 0) { setEditingPartialOrderBatchKey(''); return; }
    const orderedRecords = delta < 0
      ? [...records].reverse()
      : records;
    const changedOrders = new Map<string, { order: Order; entries: OfficialOrderBatchEntry[] }>();
    for (const record of orderedRecords) {
      if (delta === 0) break;
      const extra = record.batchItem.extraQuantity || 0;
      const received = (record.batchItem.shipmentProgress || []).reduce((quantity, progress) => quantity + Math.max(0, progress.quantity || 0), 0);
      const change = delta > 0 ? delta : -Math.min(-delta, Math.max(0, extra - received));
      if (change === 0) continue;
      const updated = changedOrders.get(record.order.id) || { order: record.order, entries: record.order.officialOrderBatchEntries || [] };
      updated.entries = updated.entries.map(batchEntry => batchEntry.batchId !== entry.batchId ? batchEntry : {
        ...batchEntry,
        items: batchEntry.items.map(batchItem => batchItem === record.batchItem ? { ...batchItem, extraQuantity: extra + change } : batchItem),
      });
      changedOrders.set(record.order.id, updated);
      delta -= change;
    }
    if (delta !== 0) {
      window.alert('此批次的多下單數量無法調整到指定值，資料尚未儲存。');
      return;
    }
    changedOrders.forEach(({ order, entries }) => onUpdateOrderDetails(order.id, { items: order.items, officialOrderBatchEntries: entries }));
    setPartialOrderBatchQuantityDrafts(previous => { const next = { ...previous }; delete next[draftKey]; return next; });
    setEditingPartialOrderBatchKey('');
  };
  const partialOrderDraftRows = partialOrderProductRows.map(row => {
    const draftCount = Number(partialOrderedCountDrafts[row.variantKey] || 0);
    const safeDraftCount = Number.isFinite(draftCount) ? Math.max(0, draftCount) : 0;
    const projectedTotal = row.alreadyOrdered + safeDraftCount;
    return {
      ...row,
      draftCount: safeDraftCount,
      thisBatch: safeDraftCount,
      remaining: Math.max(0, row.available - Math.min(row.available, projectedTotal)),
      extra: Math.max(0, projectedTotal - row.available),
    };
  });
  const partialOrderDisplayGroups = Array.from(partialOrderDraftRows.reduce((groups, row) => {
    const group = groups.get(row.productId) || { productId: row.productId, title: row.title, variants: [] as typeof partialOrderDraftRows };
    group.variants.push(row);
    groups.set(row.productId, group);
    return groups;
  }, new Map<string, { productId: string; title: string; variants: typeof partialOrderDraftRows }>()).values());
  const partialOrderThisBatchTotal = partialOrderDraftRows.reduce((sum, row) => sum + row.thisBatch, 0);
  const partialOrderRemainingTotal = partialOrderDraftRows.reduce((sum, row) => sum + row.remaining, 0);
  const partialOrderExtraTotal = partialOrderDraftRows.reduce((sum, row) => sum + row.extra, 0);
  const partialOrderProductChoices = products.filter(product => product.artist === selectedArtist && product.campaign === selectedCampaign);
  const selectedPartialExtraProduct = productsById.get(partialExtraProductId);
  const partialExtraMemberOptions = Array.from(new Set([
    ...(selectedPartialExtraProduct?.memberOptions || []),
    ...partialOrderProductRows.filter(row => row.productId === partialExtraProductId).map(row => getOfficialOrderVariantLabel(row.selectedMember)),
  ]));
  const partialOrderBatchHistoryMap = new Map<string, OfficialOrderBatchEntry>();
  orders.forEach(order => {
    (order.officialOrderBatchEntries || []).forEach(entry => {
      if (entry.artist !== selectedArtist || entry.campaign !== selectedCampaign) return;
      const existing = partialOrderBatchHistoryMap.get(entry.batchId);
      if (existing) {
        entry.items.forEach(item => {
          const existingItem = existing.items.find(candidate => getOfficialOrderVariantKey(candidate.productId, candidate.selectedMember) === getOfficialOrderVariantKey(item.productId, item.selectedMember));
          if (existingItem) {
            existingItem.quantity += item.quantity;
            existingItem.extraQuantity = (existingItem.extraQuantity || 0) + (item.extraQuantity || 0);
          }
          else existing.items.push({ ...item });
        });
      } else {
        partialOrderBatchHistoryMap.set(entry.batchId, { ...entry, items: entry.items.map(item => ({ ...item })) });
      }
    });
  });
  const partialOrderBatchHistory = Array.from(partialOrderBatchHistoryMap.values()).sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  const handleSavePartialOrder = () => {
    if (!isAdmin || !onUpdateOrderDetails || selectedArtist === 'all' || selectedCampaign === 'all' || partialOrderProductRows.length === 0) return;
    const batchCounts = new Map<string, number>();
    for (const row of partialOrderProductRows) {
      const rawValue = partialOrderedCountDrafts[row.variantKey] || '0';
      const count = Number(rawValue);
      if (!Number.isInteger(count) || count < 0) {
        window.alert(`「${row.title}（${getOfficialOrderVariantLabel(row.selectedMember)}）」請輸入 0 或以上的整數。`);
        return;
      }
      batchCounts.set(row.variantKey, count);
    }

    if (![...batchCounts.values()].some(count => count > 0)) {
      window.alert('請輸入至少一項本次下單數量。');
      return;
    }

    setIsSavingPartialOrder(true);
    setPartialOrderNotice('');
    const batchId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `purchase-${Date.now()}`;
    const batchCreatedAt = new Date().toISOString();
    const eligibleOrders = orders
      .filter(order => order.orderStatus !== 'cancelled'
        && order.items.some(item => item.artist === selectedArtist && (item.campaign || order.campaign || 'Official_Campaign') === selectedCampaign)
        && ['payment_verifying', 'paid_verifying', 'confirmed', 'procuring'].includes(getOrderCampaignStatus(order, selectedArtist, selectedCampaign, batches)))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
    const allocations = new Map<string, Map<number, number>>();
    const remainingExtraDeltas = new Map<string, number>();
    for (const row of partialOrderProductRows) {
      let remaining = batchCounts.get(row.variantKey) || 0;
      for (const order of eligibleOrders) {
        for (let itemIndex = 0; itemIndex < order.items.length && remaining > 0; itemIndex += 1) {
          const item = order.items[itemIndex];
          if (getOfficialOrderVariantKey(item.productId, item.selectedMember) !== row.variantKey || item.artist !== selectedArtist || (item.campaign || order.campaign || 'Official_Campaign') !== selectedCampaign) continue;
          const campaignStatus = getOrderCampaignStatus(order, selectedArtist, selectedCampaign, batches);
          const legacyAlreadyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(campaignStatus);
          const previouslyOrdered = typeof item.orderedQuantity === 'number'
            ? Math.max(0, Math.min(item.quantity, item.orderedQuantity))
            : legacyAlreadyOrdered ? item.quantity : 0;
          const pending = Math.max(0, item.quantity - previouslyOrdered);
          const assigned = Math.min(pending, remaining);
          if (assigned <= 0) continue;
          const orderAllocation = allocations.get(order.id) || new Map<number, number>();
          orderAllocation.set(itemIndex, (orderAllocation.get(itemIndex) || 0) + assigned);
          allocations.set(order.id, orderAllocation);
          remaining -= assigned;
        }
      }
      remainingExtraDeltas.set(row.variantKey, remaining);
    }

    let allocatedOrderCount = 0;
    const unlinkedExtraRows = partialOrderProductRows.filter(row => (remainingExtraDeltas.get(row.variantKey) || 0) > 0);
    eligibleOrders.forEach(order => {
      const campaignStatus = getOrderCampaignStatus(order, selectedArtist, selectedCampaign, batches);
      const isLegacyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(campaignStatus);
      let changed = false;
      const batchItems = new Map<string, { productId: string; title: string; selectedMember?: string; quantity: number; extraQuantity?: number }>();
      if (order.id === eligibleOrders[0]?.id) {
        unlinkedExtraRows.forEach(row => {
          batchItems.set(row.variantKey, {
            productId: row.productId,
            title: row.title,
            selectedMember: row.selectedMember,
            quantity: 0,
            extraQuantity: remainingExtraDeltas.get(row.variantKey) || 0,
          });
          remainingExtraDeltas.delete(row.variantKey);
        });
      }
      const orderAllocation = allocations.get(order.id) || new Map<number, number>();
      const items = order.items.map((item, itemIndex) => {
        if (item.artist !== selectedArtist || (item.campaign || order.campaign || 'Official_Campaign') !== selectedCampaign) return item;
        const previouslyOrderedQuantity = typeof item.orderedQuantity === 'number'
          ? Math.max(0, Math.min(item.quantity, item.orderedQuantity))
          : isLegacyOrdered ? item.quantity : 0;
        const batchQuantity = orderAllocation.get(itemIndex) || 0;
        const orderedQuantity = Math.min(item.quantity, previouslyOrderedQuantity + batchQuantity);
        const variantKey = getOfficialOrderVariantKey(item.productId, item.selectedMember);
        const extraDelta = remainingExtraDeltas.get(variantKey);
        const existingBatchItem = batchItems.get(variantKey);
        if (batchQuantity > 0 || (typeof extraDelta === 'number' && extraDelta !== 0)) {
          const title = partialOrderProductMap.get(variantKey)?.title || item.title;
          if (existingBatchItem) {
            existingBatchItem.quantity += batchQuantity;
            if (typeof extraDelta === 'number' && extraDelta !== 0) {
              existingBatchItem.extraQuantity = (existingBatchItem.extraQuantity || 0) + extraDelta;
              remainingExtraDeltas.delete(variantKey);
            }
          } else {
            batchItems.set(variantKey, {
              productId: item.productId,
              title,
              selectedMember: item.selectedMember,
              quantity: batchQuantity,
              ...(typeof extraDelta === 'number' && extraDelta !== 0 ? { extraQuantity: extraDelta } : {}),
            });
            if (typeof extraDelta === 'number' && extraDelta !== 0) remainingExtraDeltas.delete(variantKey);
          }
        }
        if (batchQuantity <= 0 || item.orderedQuantity === orderedQuantity) return item;
        changed = true;
        return { ...item, orderedQuantity };
      });
      const campaignItems = items.filter(item => item.artist === selectedArtist && (item.campaign || order.campaign || 'Official_Campaign') === selectedCampaign);
      const fullyOrdered = campaignItems.length > 0 && campaignItems.every(item => (item.orderedQuantity || 0) >= item.quantity);
      let updatedOrder: Order = { ...order, items };
      if (fullyOrdered) {
        const currentStatus = getOrderCampaignStatus(updatedOrder, selectedArtist, selectedCampaign, batches);
        const currentStep = ORDER_STATUS_FLOW_STEPS.findIndex(step => step.status === currentStatus);
        const orderedStep = ORDER_STATUS_FLOW_STEPS.findIndex(step => step.status === 'ordered');
        if (currentStep < 0 || currentStep < orderedStep) {
          updatedOrder = withCampaignStatus(updatedOrder, selectedArtist, selectedCampaign, 'ordered');
          changed = true;
        }
      }
      const officialOrderBatchEntries = batchItems.size > 0
        ? [...(order.officialOrderBatchEntries || []), {
            batchId,
            artist: selectedArtist,
            campaign: selectedCampaign,
            createdAt: batchCreatedAt,
            items: Array.from(batchItems.values()),
          }]
        : order.officialOrderBatchEntries;
      if (batchItems.size > 0) changed = true;
      if (!changed) return;
      allocatedOrderCount += 1;
      onUpdateOrderDetails(order.id, {
        items: updatedOrder.items,
        campaignStatuses: updatedOrder.campaignStatuses,
        ...(officialOrderBatchEntries ? { officialOrderBatchEntries } : {}),
        ...(updatedOrder.orderStatus !== order.orderStatus ? { orderStatus: updatedOrder.orderStatus } : {}),
      });
    });

    setPartialOrderedCountDrafts({});
    const thisBatchTotal = partialOrderProductRows.reduce((sum, row) => sum + (batchCounts.get(row.variantKey) || 0), 0);
    setPartialOrderNotice(`本次新增下單 ${thisBatchTotal.toLocaleString()} 件，已登記採購明細並更新 ${allocatedOrderCount} 筆訂單；剩餘商品仍待下次下單。`);
    setIsSavingPartialOrder(false);
  };
  const productTitleRepairKey = products
    .map(product => `${product.id}\u0000${product.artist}\u0000${product.campaign}\u0000${product.title}`)
    .sort()
    .join('\u0001');

  useEffect(() => {
    if (!isAdmin || !currentUser?.email || products.length === 0 || !productTitleRepairKey) return;
    if (orderTitleRepairSignature.current === productTitleRepairKey) return;
    orderTitleRepairSignature.current = productTitleRepairKey;
    let active = true;
    const repairOrderTitles = async () => {
      const rows: { id: string; data: Order }[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from('orders')
          .select('id,data')
          .order('created_at', { ascending: true })
          .range(offset, offset + 499);
        if (error) {
          console.error('Could not load orders for product title synchronization', error);
          return;
        }
        rows.push(...(data || []) as { id: string; data: Order }[]);
        if (!data || data.length < 500) break;
      }
      if (!active) return;

      const changedRows = rows.flatMap(row => {
        if (!row.data) return [];
        let changed = false;
        const items = (row.data.items || []).map(item => {
          const product = findCurrentProductForOrderItem(item, row.data.campaign, products, productsById);
          if (!product || item.title === product.title) return item;
          changed = true;
          return { ...item, title: product.title };
        });
        const cancelledItems = row.data.cancelledItems?.map(cancelled => {
          const product = findCurrentProductForOrderItem(cancelled.item, row.data.campaign, products, productsById);
          if (!product || cancelled.item.title === product.title) return cancelled;
          changed = true;
          return { ...cancelled, item: { ...cancelled.item, title: product.title } };
        });
        return changed ? [{ id: row.id, data: { ...row.data, items, ...(cancelledItems ? { cancelledItems } : {}) } }] : [];
      });

      const results = await Promise.all(changedRows.map(row => supabase.from('orders')
        .update({ data: row.data, updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .select('id')
        .maybeSingle()));
      const failedCount = results.filter((result, index) => result.error || result.data?.id !== changedRows[index].id).length;
      if (failedCount > 0) console.error(`Could not synchronize ${failedCount} order item title(s) with the current catalog.`);
    };
    void repairOrderTitles();
    return () => { active = false; };
  }, [isAdmin, currentUser?.email, productTitleRepairKey]);

  const batchTotalOrders = currentBatchOrders.length;
  const batchUniqueMemberCount = new Set(currentBatchOrders.map(order => {
    const email = order.email?.trim().toLocaleLowerCase();
    const phone = order.phone?.replace(/\D/g, '');
    return email ? `email:${email}` : phone ? `phone:${phone}` : `order:${order.id}`;
  })).size;
  const batchTotalItemsCount = currentBatchOrders.reduce(
    (sum, o) => sum + o.items.reduce((iSum, item) => iSum + item.quantity, 0),
    0
  );
  const batchGrossTotalAmount = currentBatchOrders.reduce(
    (sum, order) => sum + (order.subtotal ?? (order.totalAmount + (order.walletCreditApplied || 0))),
    0
  );
  const batchCurrencyTotals = currentBatchOrders.reduce((totals, order) => order.items.reduce((itemTotals, item) => {
    const product = productsById.get(item.productId);
    itemTotals.krw += (item.krwPrice ?? product?.krwPrice ?? 0) * item.quantity;
    itemTotals.jpy += (item.jpyPrice ?? product?.jpyPrice ?? 0) * item.quantity;
    return itemTotals;
  }, totals), { krw: 0, jpy: 0 });
  const batchWalletCreditApplied = currentBatchOrders.reduce((sum, order) => sum + (order.walletCreditApplied || 0), 0);
  const batchTotalAmount = currentBatchOrders.reduce((sum, o) => sum + o.totalAmount, 0);
  const batchCashOnDeliveryAmount = currentBatchOrders.reduce((sum, order) =>
    sum + (order.paymentChoice === 'cash_on_delivery' || order.paymentMethod === 'cash_on_delivery' ? order.totalAmount : 0), 0);
  const batchSecondPaymentTotal = currentBatchOrders.reduce((sum, order) => {
    const groups = groupOrderItemsByCampaign(order.items, order.campaign).filter(group =>
      (selectedArtist === 'all' || group.artist === selectedArtist) &&
      (selectedCampaign === 'all' || group.campaign === selectedCampaign)
    );
    return sum + groups.reduce(
      (groupSum, group) => groupSum + getCampaignSecondPaymentAmount(order, group.artist, group.campaign) + getCampaignArrivalFreightTotal(order, group.artist, group.campaign),
      0,
    );
  }, 0);

  // Grouped procurement statistics (Strictly adheres to: Level 1 Artist > Level 2 Campaign)
  const batchItemBreakdown: Record<string, { artist: string; campaign: string; title: string; count: number; memberCounts: Record<string, number> }> = {};
  currentBatchOrders.forEach(order => {
    order.items.forEach(item => {
      const art = item.artist || (selectedArtist !== 'all' ? selectedArtist : 'JYP_Artist');
      const camp = item.campaign || order.campaign || (selectedCampaign !== 'all' ? selectedCampaign : 'Official_Campaign');
      // Order items keep a title snapshot from checkout. For this live admin
      // procurement summary, prefer the current catalog title so later edits
      // (including official item numbers) appear even on older orders.
      const title = findCurrentProductForOrderItem(item, order.campaign, products, productsById)?.title || item.title;
      // Group key includes Artist and Campaign so duplicate item names across campaigns never collide
      const groupKey = `${art}__${camp}__${title}`;
      if (!batchItemBreakdown[groupKey]) {
        batchItemBreakdown[groupKey] = {
          artist: art,
          campaign: camp,
          title,
          count: 0,
          memberCounts: {}
        };
      }
      batchItemBreakdown[groupKey].count += item.quantity;
      const mem = item.selectedMember || '標準版/通版';
      batchItemBreakdown[groupKey].memberCounts[mem] = (batchItemBreakdown[groupKey].memberCounts[mem] || 0) + item.quantity;
    });
  });
  const batchItemBreakdownItems = Object.values(batchItemBreakdown).sort((a, b) => {
    const artistOrder = a.artist.localeCompare(b.artist, 'zh-Hant');
    if (artistOrder) return artistOrder;
    const campaignOrder = a.campaign.localeCompare(b.campaign, 'zh-Hant');
    if (campaignOrder) return campaignOrder;
    const numberInTitle = (title: string) => Number(title.match(/^\s*(\d+)(?=\s|[.、．:：-])/u)?.[1] || Number.MAX_SAFE_INTEGER);
    const numberOrder = numberInTitle(a.title) - numberInTitle(b.title);
    return numberOrder || a.title.localeCompare(b.title, 'zh-Hant');
  });

  // Open Single Order Edit Modal (Requirement 1: 僅管理員可開啟編輯)
  const handleOpenEditModal = (order: Order) => {
    if (!isAdmin) {
      alert('⚠️ 權限不足：所有修改功能僅限管理員具備權限！');
      return;
    }
    setEditingOrder(order);
    setEditStatus(order.orderStatus);
    setEditNotes(order.notes || '');
    setEditBankLastFive(order.bankLastFive || '');
    setEditSocialNickname(getOrderNickname(order));
    // Requirement 3: 二補金額與付款方式
    setEditSecondPaymentAmount(String(order.secondPaymentAmount ?? 0));
    setEditPaymentAccount(order.paymentAccount || '391 一卡通 0000002518629057');
    setOrderEditCloseConfirmation(false);
    setSaveSuccessNotice(false);
  };

  const isOrderEditDirty = Boolean(editingOrder && !saveSuccessNotice && (
    editStatus !== editingOrder.orderStatus
    || editNotes !== (editingOrder.notes || '')
    || editBankLastFive.trim() !== (editingOrder.bankLastFive || '')
    || editSocialNickname !== getOrderNickname(editingOrder)
    || (groupOrderItemsByCampaign(editingOrder.items, editingOrder.campaign).length === 1 && (Number(editSecondPaymentAmount) || 0) !== (editingOrder.secondPaymentAmount ?? 0))
    || editPaymentAccount !== (editingOrder.paymentAccount || '391 一卡通 0000002518629057')
  ));

  const handleRequestClose = () => {
    if (isOrderEditDirty) {
      setOrderEditCloseConfirmation(true);
      return;
    }
    setOrderEditCloseConfirmation(false);
    setEditingOrder(null);
  };

  useEffect(() => {
    if (!editingOrder) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      handleRequestClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [editingOrder, isOrderEditDirty]);

  const handleOpenBatchSellerShippingLinks = () => {
    if (!isAdmin || selectedOrderIds.length === 0) return;
    const targets = orders.filter(order => selectedOrderIds.includes(order.id));
    if (!targets.length) return;
    setSellerShippingOrders(targets);
    const existingLinks = [...new Set(targets.map(order => order.sellerShippingUrl || ''))];
    setSellerShippingUrlDraft(existingLinks.length === 1 ? existingLinks[0] : '');
  };

  const handleShareSellerShippingLink = async () => {
    if (!sellerShippingOrders?.length || !onShareSellerShippingLinks || sellerShippingSaving) return;
    const value = sellerShippingUrlDraft.trim();
    if (sellerShippingOrders.length > 1 && !value) {
      window.alert('請貼上要套用到所有選取訂單的賣貨便連結。');
      return;
    }
    if (value) {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:') throw new Error('https required');
      } catch {
        window.alert('請輸入有效的 https 賣貨便連結。');
        return;
      }
    }
    setSellerShippingSaving(true);
    const result = await onShareSellerShippingLinks(sellerShippingOrders.map(order => order.id), value || undefined);
    setSellerShippingSaving(false);
    if (result.failed === 0) {
      setSellerShippingOrders(null);
      if (sellerShippingOrders.length > 1) {
        setSelectedOrderIds([]);
        setBatchToast(`已將賣貨便連結分享至 ${result.updated} 筆訂單的會員中心。`);
        setTimeout(() => setBatchToast(''), 4000);
      }
    } else {
      window.alert(`已分享 ${result.updated} 筆，另有 ${result.failed} 筆失敗，請確認後重試。`);
    }
  };

  // Save Single Order Edits (Requirement 1 & 4)
  const handleSaveOrderEdits = () => {
    if (!isAdmin) {
      alert('⚠️ 權限不足：所有修改功能僅限管理員具備權限！');
      return;
    }
    if (!editingOrder) return;
    const hasSingleCampaign = groupOrderItemsByCampaign(editingOrder.items, editingOrder.campaign).length === 1;
    const updates: Partial<Order> = {
      orderStatus: editStatus,
      notes: editNotes,
      bankLastFive: editBankLastFive.trim() || undefined,
      socialNickname: editSocialNickname.trim(),
      ...(hasSingleCampaign ? { secondPaymentAmount: Number(editSecondPaymentAmount) || 0 } : {}),
      paymentAccount: editPaymentAccount,
      paymentStatus: isPaymentConfirmedByOrderStatus(editStatus) ? 'paid' : editingOrder.paymentStatus
    };

    if (onUpdateOrderDetails) {
      onUpdateOrderDetails(editingOrder.id, updates);
    } else {
      onUpdateOrderStatus(editingOrder.id, editStatus);
    }

    setOrderEditCloseConfirmation(false);
    setSaveSuccessNotice(true);
    setTimeout(() => {
      setSaveSuccessNotice(false);
      setEditingOrder(null);
    }, 700);
  };

  // Batch Logistics Controller sync handler (Requirement 1: 僅管理員可推進狀態)
  const handleBatchControllerChange = async (batchId: string, newStatus: OrderStatus) => {
    if (!isAdmin) {
      alert('⚠️ 權限不足：推進各團批次物流狀態僅限管理員具備權限！');
      return;
    }
    if (onUpdateBatchStatus) {
      if (newStatus === 'shipment_completed') {
        const batch = batches.find(candidate => candidate.id === batchId);
        if (batch?.campaign && batch.artist !== 'ALL' && !(await exportOfficialOrderHistoryBackup(batch.artist, batch.campaign))) return;
      }
      onUpdateBatchStatus(batchId, newStatus);
    } else {
      onAdvanceBatchStatus(batchId);
    }
  };

  // Export Clean CSV (Without removed store/tracking columns)
  const handleExportCsv = () => {
    const headers = [
      '主題', '藝人團體', '品項', '規格/成員', '單價', '數量', '品項小計',
      '訂單編號', '下單日期', '團次代碼', '訂購人姓名', '社群暱稱', '手機號碼', '信箱',
      '特典小卡順位', '商品總額（折抵前）', '購物金折抵', '實際需對帳金額', '二補金額（含到貨批次運費）', '付款方式', '指定收款帳戶', '匯款狀態', '帳號末五碼',
      '十階段物流狀態', '備註'
    ];
    const itemRows = filteredOrders.flatMap(order =>
      groupOrderItemsByCampaign(order.items, order.campaign).flatMap(group =>
        group.items.map(item => ({ order, group, item }))
      )
    ).sort((a, b) =>
      a.group.artist.localeCompare(b.group.artist, 'zh-Hant') ||
      a.group.campaign.localeCompare(b.group.campaign, 'zh-Hant') ||
      a.item.title.localeCompare(b.item.title, 'zh-Hant') ||
      (a.item.selectedMember || '').localeCompare(b.item.selectedMember || '', 'zh-Hant') ||
      a.order.createdAt.localeCompare(b.order.createdAt) ||
      a.order.id.localeCompare(b.order.id)
    );
    const exportedOrderIds = new Set<string>();
    const exportedCampaignKeys = new Set<string>();
    const rows = itemRows.map(({ order, group, item }) => {
      const isFirstLineForOrder = !exportedOrderIds.has(order.id);
      const campaignKey = `${order.id}:${getCampaignStatusKey(group.artist, group.campaign)}`;
      const isFirstLineForCampaign = !exportedCampaignKeys.has(campaignKey);
      const shipmentProgress = getOrderGroupShipmentProgress(group.items);
      const orderedProgress = getOrderCampaignOrderedProgress(order, group.artist, group.campaign, batches);
      const campaignStatus = getOrderCampaignStatus(order, group.artist, group.campaign, batches);
      const displayedStatus = shipmentProgress.currentShipmentStatus
        ? (() => {
          const step = ORDER_STATUS_FLOW_STEPS.find(candidate => candidate.status === shipmentProgress.currentShipmentStatus);
          return `${shipmentProgress.isPartialShipment ? '部分' : ''}${step?.label.replace(/^\d+\.\s*/, '') || shipmentProgress.currentShipmentStatus}${shipmentProgress.isPartialShipment ? ` ${shipmentProgress.currentShipmentQuantity}/${shipmentProgress.total}` : ''}`;
        })()
        : orderedProgress.isPartial
          ? `部分已下單 ${orderedProgress.ordered}/${orderedProgress.total}`
          : getStatusBadge(campaignStatus).label;
      exportedOrderIds.add(order.id);
      exportedCampaignKeys.add(campaignKey);
      return [
        group.campaign,
        group.artist,
        item.title,
        item.selectedMember || '通版',
        item.price,
        item.quantity,
        item.price * item.quantity,
        order.id,
        order.createdAt,
        order.batchCode,
        order.customerName,
        getOrderNickname(order),
        order.phone,
        getOrderContactEmail(order),
        cleanPobDisplay(item.pobPreference || order.pobPreference),
        isFirstLineForOrder ? order.subtotal ?? order.totalAmount + (order.walletCreditApplied || 0) : '',
        isFirstLineForOrder ? order.walletCreditApplied || 0 : '',
        isFirstLineForOrder ? order.totalAmount : '',
        isFirstLineForCampaign ? getCampaignSecondPaymentAmount(order, group.artist, group.campaign) + getCampaignArrivalFreightTotal(order, group.artist, group.campaign) : '',
        isFirstLineForOrder ? order.paymentChoice === 'cash_on_delivery' ? '貨付' : '轉帳' : '',
        isFirstLineForOrder ? order.paymentChoice === 'cash_on_delivery' ? '' : order.paymentAccount || '391 一卡通 0000002518629057' : '',
        isFirstLineForOrder ? order.paymentChoice === 'cash_on_delivery' ? '貨付' : (order.paymentStatus === 'paid' || isPaymentConfirmedByOrderStatus(order.orderStatus)) ? '已核帳' : order.paymentStatus === 'verifying' ? '核對中' : '未付款' : '',
        isFirstLineForOrder ? order.bankLastFive || '' : '',
        isFirstLineForCampaign ? displayedStatus : '',
        isFirstLineForOrder ? order.notes || '' : ''
      ];
    });

    const csvContent = '\uFEFF' + [headers, ...rows].map(e => e.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `追星便利店_Orders_${selectedArtist}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setExportNotice(true);
    setTimeout(() => setExportNotice(false), 2500);
  };

  // Add Admin Handler
  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminName.trim() || !newAdminEmail.trim()) return;

    const newAdmin: AdminMember = {
      id: `adm-${Date.now()}`,
      name: newAdminName.trim(),
      role: newAdminRole,
      email: newAdminEmail.trim(),
      phone: newAdminPhone.trim() || '未填寫',
      addedAt: new Date().toISOString().split('T')[0],
      isActive: true
    };

    const { error } = await supabase.from('admin_team').insert({ id: newAdmin.id, name: newAdmin.name, role: newAdmin.role, email: newAdmin.email, phone: newAdmin.phone, added_at: newAdmin.addedAt, is_active: true });
    if (error) { window.alert('新增失敗，請確認管理員帳號已完成登入。'); return; }
    setAdmins(prev => [newAdmin, ...prev]);
    setNewAdminName('');
    setNewAdminEmail('');
    setNewAdminPhone('');
    setShowAddAdminModal(false);
  };

  const startEditingAdmin = (admin: AdminMember) => {
    setEditingAdmin(admin);
    setEditAdminName(admin.name);
    setEditAdminRole(admin.role);
    setEditAdminEmail(admin.email);
    setEditAdminPhone(admin.phone === '未填寫' ? '' : admin.phone);
  };

  const handleUpdateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !editingAdmin || !editAdminName.trim() || !editAdminEmail.trim()) return;
    const email = editAdminEmail.trim().toLowerCase();
    if (admins.some(member => member.id !== editingAdmin.id && member.email.toLowerCase() === email)) {
      window.alert('這個 Email 已在名冊中。');
      return;
    }

    const updates = {
      name: editAdminName.trim(),
      role: editAdminRole,
      email,
      phone: editAdminPhone.trim() || '未填寫',
    };
    const { error } = await supabase.from('admin_team').update(updates).eq('id', editingAdmin.id);
    if (error) { window.alert('編輯失敗，請確認目前登入的是授權管理員。'); return; }
    setAdmins(prev => prev.map(member => member.id === editingAdmin.id ? { ...member, ...updates } : member));
    setEditingAdmin(null);
  };

  const handleToggleAdminStatus = async (id: string) => {
    const member = admins.find(a => a.id === id);
    if (!member) return;
    const { error } = await supabase.from('admin_team').update({ is_active: !member.isActive }).eq('id', id);
    if (error) { window.alert('更新失敗，請稍後再試。'); return; }
    setAdmins(prev =>
      prev.map(a => (a.id === id ? { ...a, isActive: !a.isActive } : a))
    );
  };

  const handleDeleteAdmin = async (admin: AdminMember) => {
    if (!isAdmin || admin.role.includes('Super')) return;
    const confirmed = window.confirm(`確定要刪除「${admin.name}」的小幫手帳號嗎？`);
    if (!confirmed) return;
    const { error } = await supabase.from('admin_team').delete().eq('id', admin.id);
    if (error) { window.alert('刪除失敗，請確認目前登入的是授權管理員。'); return; }
    setAdmins(prev => prev.filter(member => member.id !== admin.id));
  };

  const handleCancelOrderClick = async (order: Order) => {
    if (!isAdmin) return;
    if (!order.email || !order.email.includes('@')) {
      window.alert('此訂單沒有可用的會員信箱，無法同步取消通知。');
      return;
    }
    const isUnpaid = isOrderAwaitingPayment(order);
    const canChooseRefund = isOrderInPaymentVerification(order);
    if (canChooseRefund) {
      setCancellationOrderDraft(order);
      setCancellationRefundAmount(String(getOriginalOrderAmount(order)));
      return;
    }
    const message = isUnpaid
      ? `確定取消 ${order.id}？此訂單尚未付款，系統會直接取消，不會建立退款或購物金。`
      : `確定取消 ${order.id}？此訂單不在帳款核對階段，會員登入後僅可選擇轉為購物金。`;
    if (!window.confirm(message)) return;
    const saved = await onCancelOrder(order.id);
    if (saved) {
      setCancellationToast(`訂單 ${order.id} 已取消，會員中心已同步顯示處理選項。`);
      setTimeout(() => setCancellationToast(''), 3500);
    }
  };

  const handleUpdateOrderItemShipmentStatus = (order: Order, item: OrderItem, shipmentId: string, statusCode: OrderStatus) => {
    if (!isAdmin || !onUpdateOrderDetails) return;
    const itemIndex = order.items.indexOf(item);
    if (itemIndex < 0) return;
    const items = order.items.map((current, index) => index === itemIndex
      ? { ...current, shipmentProgress: current.shipmentProgress?.map(entry => entry.shipmentId === shipmentId ? { ...entry, statusCode, updatedAt: new Date().toISOString() } : entry) }
      : current);
    onUpdateOrderDetails(order.id, { items });
  };

  const canChangeOrderItemMember = (order: Order, item: OrderItem) => {
    const sortingCompleteStatuses: OrderStatus[] = ['taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed'];
    const itemStatuses = (item.shipmentProgress || []).map(entry => entry.statusCode);
    if (itemStatuses.length > 0) return !itemStatuses.some(status => sortingCompleteStatuses.includes(status));
    const campaignStatus = getOrderCampaignStatus(order, item.artist, item.campaign || order.campaign, batches);
    return !sortingCompleteStatuses.includes(campaignStatus);
  };

  const openOrderItemChange = (order: Order, item: OrderItem) => {
    const itemIndex = order.items.indexOf(item);
    if (itemIndex < 0) return;
    setOrderItemChangeDraft({
      orderId: order.id,
      itemIndex,
      productId: item.productId,
      selectedMember: item.selectedMember || '',
    });
  };

  const saveOrderItemMemberChange = () => {
    if (!orderItemChangeDraft || !onUpdateOrderDetails) return;
    const order = orders.find(candidate => candidate.id === orderItemChangeDraft.orderId);
    const item = order?.items[orderItemChangeDraft.itemIndex];
    if (!order || !item || item.productId !== orderItemChangeDraft.productId) {
      window.alert('訂單品項已更新，請重新整理後再操作。');
      setOrderItemChangeDraft(null);
      return;
    }
    if (!canChangeOrderItemMember(order, item)) {
      window.alert('此品項已理貨完畢，無法再更改成員款式。');
      setOrderItemChangeDraft(null);
      return;
    }
    const product = findCurrentProductForOrderItem(item, order.campaign, products, productsById);
    const memberOptions = product?.memberOptions || [];
    if (!memberOptions.includes(orderItemChangeDraft.selectedMember) || orderItemChangeDraft.selectedMember === (item.selectedMember || '')) {
      window.alert('請選擇同一商品的其他成員款式。');
      return;
    }
    const items = order.items.map((current, index) => index === orderItemChangeDraft.itemIndex
      ? { ...current, selectedMember: orderItemChangeDraft.selectedMember }
      : current);
    onUpdateOrderDetails(order.id, { items });
    setCancellationToast(`${item.title}已更改為「${orderItemChangeDraft.selectedMember}」款式。`);
    window.setTimeout(() => setCancellationToast(''), 4000);
    setOrderItemChangeDraft(null);
  };

  const handleCancelOrderItem = async (order: Order, item: OrderItem) => {
    if (!isAdmin || !onCancelOrderItem || cancellingOrderItemKey) return;
    const itemIndex = order.items.indexOf(item);
    if (itemIndex < 0) {
      window.alert('訂單品項已更新，請重新整理後再操作。');
      return;
    }
    const itemAmount = Math.max(0, item.price * item.quantity);
    const orderSubtotal = Math.max(0, order.subtotal ?? order.items.reduce((sum, current) => sum + current.price * current.quantity, 0));
    const walletApplied = Math.min(orderSubtotal, Math.max(0, order.walletCreditApplied || 0));
    const walletForItem = Math.min(itemAmount, walletApplied, orderSubtotal > 0 ? Math.round(walletApplied * itemAmount / orderSubtotal) : 0);
    const itemStatus = getOrderCampaignStatus(order, item.artist, item.campaign || order.campaign);
    const isUnpaid = isOrderAwaitingPayment({ ...order, orderStatus: itemStatus });
    const canChooseResolution = isOrderInPaymentVerification({ ...order, orderStatus: itemStatus });
    const expectedCredit = isUnpaid ? walletForItem : itemAmount;
    const memberLabel = item.selectedMember ? `・${item.selectedMember}` : '';
    const message = isUnpaid
      ? `確定取消「${item.title}${memberLabel} × ${item.quantity}」嗎？\n此訂單尚未付款，會從待付款金額扣除 NT$ ${itemAmount.toLocaleString()}${expectedCredit > 0 ? `，並退回已折抵購物金 NT$ ${expectedCredit.toLocaleString()}` : ''}。`
      : canChooseResolution
        ? `確定取消「${item.title}${memberLabel} × ${item.quantity}」嗎？\n此品項取消後，會員可在會員中心選擇轉為購物金 NT$ ${itemAmount.toLocaleString()}，或自行聯繫官方退款 NT$ ${Math.max(0, itemAmount - walletForItem).toLocaleString()}；訂單其他品項會保留。`
        : `確定取消「${item.title}${memberLabel} × ${item.quantity}」嗎？\n此訂單不在帳款核對階段，將把 NT$ ${itemAmount.toLocaleString()} 轉入會員購物金，訂單其他品項會保留。`;
    if (!window.confirm(message)) return;

    const requestId = crypto.randomUUID();
    const requestKey = `${order.id}:${itemIndex}`;
    setCancellingOrderItemKey(requestKey);
    const result = await onCancelOrderItem(order.id, itemIndex, item, requestId);
    setCancellingOrderItemKey(null);
    if (!result) return;
    const cancelledRecord = result.order.cancelledItems?.find(entry => entry.requestId === requestId);
    const creditText = cancelledRecord?.resolutionStatus === 'awaiting_choice'
      ? '已取消，等待會員選擇退款或轉購物金'
      : result.walletCreditAmount > 0
      ? `已轉入購物金 NT$ ${result.walletCreditAmount.toLocaleString()}`
      : '已取消，未付款品項沒有可轉入的購物金';
    setCancellationToast(`${order.id}：${item.title}${memberLabel} 已取消，${creditText}。`);
    setTimeout(() => setCancellationToast(''), 5000);
  };

  const handleConfirmCancellationWithRefund = async () => {
    if (!cancellationOrderDraft || cancellationSaving) return;
    const refundAmount = Number(cancellationRefundAmount);
    const maxRefundAmount = getOriginalOrderAmount(cancellationOrderDraft);
    if (cancellationRefundAmount.trim() === '' || !Number.isFinite(refundAmount) || refundAmount < 0 || refundAmount > maxRefundAmount) {
      window.alert(`退款金額須介於 NT$ 0 至 NT$ ${maxRefundAmount.toLocaleString()}。`);
      return;
    }
    setCancellationSaving(true);
    const order = cancellationOrderDraft;
    const saved = await onCancelOrder(order.id, refundAmount);
    setCancellationSaving(false);
    if (saved) {
      setCancellationOrderDraft(null);
      setCancellationToast(`訂單 ${order.id} 已取消，退款金額 NT$ ${refundAmount.toLocaleString()} 已一併儲存。`);
      setTimeout(() => setCancellationToast(''), 3500);
    }
  };

  const getCancellationStatusLabel = (order: Order) => {
    if (order.cancelledItems?.length) {
      const creditedAmount = order.cancelledItems.reduce((sum, entry) => sum + (entry.walletCreditAmount || 0), 0);
      if (order.cancelledItems.some(entry => entry.resolutionStatus === 'awaiting_choice')) return '部分取消，等待會員選擇處理方式';
      if (order.cancelledItems.some(entry => entry.resolutionStatus === 'refund_contact_requested')) return '部分取消，會員選擇退款待處理';
      if (order.cancelledItems.some(entry => entry.resolutionStatus === 'refund_completed')) return '部分取消，退款已完成';
      return creditedAmount > 0
        ? `部分商品已取消，已轉購物金 NT$ ${creditedAmount.toLocaleString()}`
        : `部分商品已取消 ${order.cancelledItems.length} 項`;
    }
    switch (order.cancellationStatus) {
      case 'cancelled_unpaid': return '未付款，單純取消';
      case 'awaiting_choice': return '等待會員選擇退款方式';
      case 'wallet_credited': return `已轉購物金 NT$ ${(order.walletCreditAmount || 0).toLocaleString()}`;
      case 'refund_contact_requested': return '會員選擇退款，待官方處理';
      case 'refund_completed': return '退款已處理';
      default: return '已取消';
    }
  };

  const eligibleRaffleMembers = members.filter(member => {
    if (member.membership_status !== 'active' || ['asd0578236@gmail.com', 'nt860806@gmail.com'].includes(member.email.toLowerCase())) return false;
    if (raffleRequirePurchase && (raffleMinimumSpend > 0 ? member.cumulative_spend < raffleMinimumSpend : member.cumulative_spend <= 0)) return false;
    const query = raffleMemberSearch.trim().toLowerCase();
    if (!query) return true;
    return [member.social_nickname, member.full_name, member.phone, member.email].some(value => value.toLowerCase().includes(query));
  });

  // Requirement 2: 一般會員沒有看團務後台的權限
  if (!isAdmin) {
    return (
      <div className="space-y-10">
        <PageHeader
          title="團務後台 · 存取權限受限"
          description="團務營運管理中心包含全團會員訂購明細、二補款項設定與物流控制器，僅限官方管理員存取。"
          tag="權限管制"
          actionText="← 前往會員中心"
          onActionClick={() => onNavigate('login')}
        />

        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 text-center">
          <div className="bg-white rounded-3xl p-8 sm:p-12 border border-slate-200 shadow-sm space-y-6">
            <div className="w-20 h-20 mx-auto rounded-3xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shadow-xs">
              <ShieldAlert className="w-10 h-10" />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold text-rose-600 uppercase tracking-wider bg-rose-50 px-3 py-1 rounded-full border border-rose-200 inline-block">
                403 · 權限不足
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                一般會員無權限查看團務後台
              </h2>
              <p className="text-sm text-slate-500 leading-relaxed max-w-md mx-auto">
                您目前的登入身分為一般會員【{currentUser?.name || '一般粉絲'}】。
                團務營運管理中心包含全團跟團者資料、二補金額管理與海關物流控制器，僅限官方主團長與工作人員存取。
              </p>
            </div>

            <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="w-full sm:w-auto px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-colors"
              >
                前往會員中心
              </button>
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="w-full sm:w-auto px-6 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold transition-colors"
              >
                返回首頁瀏覽周邊
              </button>
              {onSwitchUserRole && (
                <button
                  type="button"
                  onClick={onSwitchUserRole}
                  className="w-full sm:w-auto px-6 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs sm:text-sm font-bold transition-colors"
                >
                  ⚡ 切換為團長管理員帳號
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      {/* 每一頁都要有頁面標題與描述 */}
      <PageHeader
        title="追星便利店 · 團務營運與全功能後台管理中心"
        tag="官方營運工作台"
        actionText="+ 開立新周邊團務"
        onActionClick={() => onNavigate('add-product')}
        onOpenShareModal={onOpenShare}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* TOP TAB NAVIGATION */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'orders'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>訂單管理與對帳核算 ({activeOrderCount})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('batches')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'batches'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>批次物流（{activeControllerBatches.length}）</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('products')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'products' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              <span>周邊介紹管理（{currentProductListingCount}）</span>
            </button>

            {isAdmin && <button
              type="button"
              onClick={() => setActiveTab('homepageAds')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'homepageAds' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Image className="w-4 h-4" />
              <span>首頁廣告</span>
            </button>}

            {isAdmin && <button
              type="button"
              onClick={() => setActiveTab('raffles')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'raffles' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Gift className="w-4 h-4" />
              <span>抽獎管理 ({raffles.length})</span>
            </button>}

            <button
              type="button"
              onClick={() => setActiveTab('admins')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'admins'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span>管理團隊與權限 ({admins.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('members')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'members' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>會員管理 ({members.length})</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('inquiries')}
                className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                  activeTab === 'inquiries' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                <span>諮詢紀錄 ({adminInquiryTotalCount})</span>
                {adminInquiryUnreadCount > 0 && <span aria-label={`${adminInquiryUnreadCount} 則未讀諮詢`} className="inline-flex min-w-4 h-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{adminInquiryUnreadCount}</span>}
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('artists')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'artists' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>藝人團體管理 ({artistGroups.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('memberModules')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'memberModules' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>成員模組</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('cancellations')}
              className={`px-4 py-2 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center gap-2 ${
                activeTab === 'cancellations' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <XCircle className="w-4 h-4" />
              <span>取消訂單與購物金 ({cancelledOrders.length})</span>
            </button>
          </div>

        </div>

        {/* REQUIREMENT 1: 權限提示橫幅 (所有修改功能只有管理員有權限) */}
        {!isAdmin && (
          <div className="p-4 bg-amber-50/95 border border-amber-300 rounded-3xl text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5 text-amber-900 font-medium">
              <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <div className="font-bold text-sm text-amber-950">⚠️ 團務後台修改權限限制</div>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  所有訂單修改、批量狀態更新、批次推進控制器與團隊設定<strong>僅限管理員有權限</strong>。您目前為一般會員（{currentUser?.name || '一般訪客'}），修改功能已鎖定。
                </p>
              </div>
            </div>
            {onSwitchUserRole && (
              <button
                type="button"
                onClick={onSwitchUserRole}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shrink-0 shadow-xs transition-colors cursor-pointer"
              >
                切換為團長管理員身分
              </button>
            )}
          </div>
        )}

        {/* TOAST NOTICE */}
        {batchToast && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-2xl text-xs font-bold flex items-center justify-between shadow-xs animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{batchToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setBatchToast('')}
              className="text-emerald-700 hover:text-emerald-900 p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {cancellationToast && (
          <div role="status" className="p-3.5 bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-rose-600" />{cancellationToast}
          </div>
        )}

        {/* TAB 1: ORDERS & LOGISTICS STATS */}
        {activeTab === 'products' && (
          <section className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">周邊介紹管理</h2>
                <p className="text-xs text-slate-500 mt-1">目前上架 {currentProductListingCount} 團、{currentProductRows.length} 項商品。可設定商品內容與下架日期；到期商品會自動移入已下架清單。</p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setProductView('available')} className={`px-3 py-2 rounded-xl text-xs font-bold ${productView === 'available' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600'}`}>上架中</button>
                <button type="button" onClick={() => setProductView('offline')} className={`px-3 py-2 rounded-xl text-xs font-bold ${productView === 'offline' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600'}`}>已下架／到期</button>
                <button type="button" onClick={() => onNavigate('add-product')} className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" />新增</button>
              </div>
            </div>
            <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {visibleProductGroups.length === 0 ? (
                <p className="col-span-full py-10 text-center text-sm text-slate-500">目前沒有這類商品。</p>
              ) : visibleProductGroups.map(group => {
                const representative = group.products[0];
                const prices = group.products.map(product => product.price);
                const lowestPrice = Math.min(...prices);
                const highestPrice = Math.max(...prices);
                const unpublishDates = Array.from(new Set(group.products.map(product => product.unpublishAt || '未設定')));
                const shippingTimes = Array.from(new Set(group.products.map(product => product.releaseDateText?.trim()).filter(Boolean)));
                return (
                  <article key={group.key} className="border border-slate-200 rounded-2xl p-4 space-y-3">
                    <div className="flex gap-3">
        <img src={getProductThumbnailUrl(representative.gallery?.[0] || representative.imageUrl)} alt="" className="w-20 h-20 shrink-0 rounded-xl object-cover bg-slate-100" loading="lazy" decoding="async" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold text-slate-500">{representative.artist}・{representative.category}</p>
                            <h3 className="font-bold text-sm text-slate-900 line-clamp-2 mt-0.5">{representative.campaign || representative.title}</h3>
                          </div>
                          <span className={`shrink-0 text-[10px] px-2 py-1 rounded-full ${productView === 'available' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{productView === 'available' ? '上架中' : '已下架／到期'}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 line-clamp-2 mt-1">{representative.description}</p>
                        <p className="text-xs font-bold text-slate-800 mt-1">
                          {lowestPrice === highestPrice ? `NT$ ${lowestPrice.toLocaleString()}` : `NT$ ${lowestPrice.toLocaleString()} 起`}
                          {group.products.length > 1 && <span className="text-[10px] font-normal text-slate-500">・共 {group.products.length} 項商品</span>}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">官方出貨時間：{shippingTimes.length === 1 ? shippingTimes[0] : shippingTimes.length > 1 ? '依商品設定' : '未設定'}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">下架日期：{unpublishDates.length === 1 ? unpublishDates[0] : '依商品設定'}</p>
                      </div>
                    </div>
                    <div className="flex justify-end border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => onEditProductGroup(group.products)}
                        disabled={!isAdmin}
                        className="mr-auto px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1"
                      ><Edit className="w-3.5 h-3.5" />編輯團務</button>
                      {productView === 'available' ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`確定將「${representative.campaign || representative.title}」團務的 ${group.products.length} 項商品移至已下架清單？之後可重新上架。`)) {
                              onArchiveProducts(group.products.map(product => product.id));
                            }
                          }}
                          disabled={!isAdmin}
                          className="px-3 py-2 rounded-lg border border-rose-200 bg-white text-rose-700 text-xs font-semibold hover:bg-rose-50 disabled:opacity-50 inline-flex items-center gap-1"
                        ><Trash2 className="w-3.5 h-3.5" />下架團務</button>
                      ) : (
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`確定重新上架「${representative.campaign || representative.title}」團務的 ${group.products.length} 項商品？`)) {
                                onReopenProducts(group.products.map(product => product.id));
                              }
                            }}
                            disabled={!isAdmin}
                            className="px-3 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-700 text-xs font-semibold hover:bg-emerald-50 disabled:opacity-50 inline-flex items-center gap-1"
                          ><RefreshCw className="w-3.5 h-3.5" />重新上架團務</button>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`確定永久刪除「${representative.campaign || representative.title}」團務的 ${group.products.length} 項已下架商品？此操作無法復原。`)) {
                                onDeleteOfflineProducts(group.products.map(product => product.id));
                              }
                            }}
                            disabled={!isAdmin}
                            className="px-3 py-2 rounded-lg border border-rose-200 bg-white text-rose-700 text-xs font-semibold hover:bg-rose-50 disabled:opacity-50 inline-flex items-center gap-1"
                          ><Trash2 className="w-3.5 h-3.5" />刪除團務</button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {activeTab === 'homepageAds' && isAdmin && (
          <div className="space-y-4">
          <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-sky-950">既有圖片搬移至 R2</h2>
                <p className="mt-1 text-xs leading-relaxed text-sky-800">管理員開啟後台時會自動搬移商品、首頁廣告、歷史訂單與會員頭像的舊圖片到 R2，並同步更新連結；原圖會先保留。之後新增的圖片會直接存到 R2。</p>
              </div>
              <span className="shrink-0 rounded-xl bg-sky-100 px-4 py-2.5 text-sm font-bold text-sky-900">
                {isMigratingImagesToR2 ? '自動搬移中…' : '自動搬移'}
              </span>
            </div>
            {imageMigrationStatus && <p role="status" aria-live="polite" className="mt-3 rounded-lg bg-white/80 px-3 py-2 text-xs font-semibold text-sky-900">{imageMigrationStatus}</p>}
          </section>
          <section className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">首頁廣告照片</h2>
                <p className="text-xs text-slate-500 mt-1">可一次上傳多張照片。上架中的照片會在首頁輪播；移除後仍可隨時恢復展示。</p>
              </div>
              <label className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-bold cursor-pointer hover:bg-rose-700 ${isUploadingHomepageAds ? 'opacity-60 pointer-events-none' : ''}`}>
                <Plus className="w-4 h-4" />{isUploadingHomepageAds ? '上傳中…' : '新增照片'}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="sr-only" disabled={isUploadingHomepageAds} onChange={uploadHomepageAdFiles} />
              </label>
            </div>
            {homepageAdError && <p role="alert" className="mx-5 mt-4 p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">{homepageAdError}</p>}
            <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {homepageAds.length === 0 ? <p className="col-span-full py-12 text-center text-sm text-slate-500">還沒有首頁廣告照片，請新增照片開始展示。</p> : homepageAds.map(ad => (
                <article key={ad.id} className={`overflow-hidden rounded-2xl border ${ad.is_active ? 'border-slate-200' : 'border-slate-200 opacity-65'}`}>
                  <img src={getProductThumbnailUrl(ad.image_url)} alt="首頁廣告預覽" className="w-full aspect-[16/7] object-cover bg-slate-100" loading="lazy" decoding="async" />
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3">
                    <span className={`text-xs font-bold ${ad.is_active ? 'text-emerald-700' : 'text-slate-500'}`}>{ad.is_active ? '首頁展示中' : '已移除展示'}</span>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => void toggleHomepageAd(ad)} className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${ad.is_active ? 'border-rose-200 text-rose-700 hover:bg-rose-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'}`}>
                        {ad.is_active ? '從首頁移除' : '恢復展示'}
                      </button>
                      <button type="button" onClick={() => void deleteHomepageAd(ad)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700">
                        <Trash2 className="h-3.5 w-3.5" />刪除照片
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
          </div>
        )}

        {activeTab === 'raffles' && isAdmin && (
          <section className="space-y-5">
            <form onSubmit={saveRaffle} className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
              <div className="border-b border-slate-100 bg-rose-50/60 p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-700"><Gift className="h-5 w-5" /></span>
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{editingRaffleId ? '編輯抽獎設定' : '建立抽獎活動'}</h2>
                    <p className="mt-1 text-sm text-slate-600">設定獎品與符合資格的會員；抽獎後先審核名單，確認符合規定才會發布並通知中獎者。</p>
                  </div>
                </div>
              </div>
              <div className="grid gap-6 p-5 sm:p-6 xl:grid-cols-2">
                <div className="space-y-5">
                  <label className="block text-sm font-bold text-slate-700">抽獎活動名稱
                    <input value={raffleTitle} onChange={event => setRaffleTitle(event.target.value)} maxLength={120} required placeholder="例如：TWICE 周邊購買會員抽獎" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100" />
                  </label>
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div><h3 className="text-sm font-bold text-slate-800">獎品設定</h3><p className="mt-0.5 text-xs text-slate-500">可新增多種獎品與中獎名額。</p></div>
                      <button type="button" onClick={() => setRafflePrizes(current => [...current, { id: crypto.randomUUID(), name: '', quantity: 1 }])} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"><Plus className="h-3.5 w-3.5" />新增獎品</button>
                    </div>
                    <div className="space-y-2">
                      {rafflePrizes.map((prize, index) => <div key={prize.id} className="relative flex items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 pt-8">
                        <label className="min-w-0 flex-1 text-xs font-semibold text-slate-600">獎品 {index + 1}
                          <input value={prize.name} onChange={event => setRafflePrizes(current => current.map(item => item.id === prize.id ? { ...item, name: event.target.value } : item))} maxLength={100} placeholder="輸入獎品名稱" className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-800 outline-none focus:border-rose-400" />
                        </label>
                        <label className="w-24 shrink-0 text-xs font-semibold text-slate-600">名額
                          <input type="number" min={1} max={1000} value={prize.quantity} onChange={event => setRafflePrizes(current => current.map(item => item.id === prize.id ? { ...item, quantity: Number(event.target.value) } : item))} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-rose-400" />
                        </label>
                        <button type="button" disabled={rafflePrizes.length === 1} onClick={() => setRafflePrizes(current => current.filter(item => item.id !== prize.id))} aria-label={`移除獎品 ${index + 1}`} title={rafflePrizes.length === 1 ? '至少保留一個獎項' : '刪除獎項'} className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-100 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-30"><X className="h-4 w-4" /></button>
                      </div>)}
                    </div>
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div><h3 className="text-sm font-bold text-slate-800">抽獎資格會員</h3><p className="mt-0.5 text-xs text-slate-500">僅列出正常會員，不包含黑名單或已取消會員。</p></div>
                    <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">已選 {raffleEligibleMemberIds.length} 人</span>
                  </div>
                  <label className="mb-3 flex cursor-pointer items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
                    <input type="checkbox" checked={raffleRequirePurchase} onChange={event => {
                      const checked = event.target.checked;
                      setRaffleRequirePurchase(checked);
                      if (checked) setRaffleEligibleMemberIds(current => current.filter(id => members.some(member => member.user_id === id && (raffleMinimumSpend > 0 ? member.cumulative_spend >= raffleMinimumSpend : member.cumulative_spend > 0))));
                    }} className="mt-0.5 h-4 w-4 rounded border-amber-400 text-rose-600 focus:ring-rose-500" />
                    <span className="min-w-0 flex-1"><span className="block font-bold">僅限有消費紀錄的會員</span><span className="mt-0.5 block text-xs text-amber-800">可加設最低累積消費門檻；開獎時也會重新核對會員消費與狀態。</span></span>
                  </label>
                  {raffleRequirePurchase && <label className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs font-semibold text-amber-950">
                    <span>最低累積消費</span>
                    <span className="inline-flex items-center gap-1.5"><span>NT$</span><input type="number" min={0} step={1} inputMode="numeric" value={raffleMinimumSpend} onChange={event => {
                      const amount = Math.max(0, Math.floor(Number(event.target.value) || 0));
                      setRaffleMinimumSpend(amount);
                      setRaffleEligibleMemberIds(current => current.filter(id => members.some(member => member.user_id === id && (amount > 0 ? member.cumulative_spend >= amount : member.cumulative_spend > 0))));
                    }} className="w-28 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-sm font-bold text-slate-800 outline-none focus:border-rose-400" /></span>
                    <span>元　（輸入 0 代表曾有消費即可）</span>
                  </label>}
                  <div className="mb-2 flex flex-col gap-2 sm:flex-row">
                    <input value={raffleMemberSearch} onChange={event => setRaffleMemberSearch(event.target.value)} placeholder="搜尋會員暱稱、姓名、電話或信箱" className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-rose-400" />
                    <button type="button" onClick={() => {
                      const ids = eligibleRaffleMembers.map(member => member.user_id);
                      setRaffleEligibleMemberIds(current => Array.from(new Set([...current, ...ids])));
                    }} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">全選目前顯示</button>
                    <button type="button" onClick={() => setRaffleEligibleMemberIds([])} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">清除</button>
                  </div>
                  <div className="max-h-80 overflow-y-auto rounded-2xl border border-slate-200 divide-y divide-slate-100">
                    {eligibleRaffleMembers.length === 0 ? <p className="p-6 text-center text-sm text-slate-500">目前沒有符合搜尋條件的正常會員。</p> : eligibleRaffleMembers.map(member => <label key={member.user_id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-rose-50/50">
                      <input type="checkbox" checked={raffleEligibleMemberIds.includes(member.user_id)} onChange={event => setRaffleEligibleMemberIds(current => event.target.checked ? [...current, member.user_id] : current.filter(id => id !== member.user_id))} className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500" />
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-slate-800">{member.social_nickname || member.full_name || member.email}</span><span className="block truncate text-xs text-slate-500">{member.full_name}{member.phone ? `・${member.phone}` : ''}・{member.email}{raffleRequirePurchase ? `・累積消費 NT$ ${member.cumulative_spend.toLocaleString()}` : ''}</span></span>
                    </label>)}
                  </div>
                </div>
              </div>
              {raffleError && <p role="alert" className="mx-5 mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-700 sm:mx-6">{raffleError}</p>}
              {raffleNotice && <p role="status" className="mx-5 mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-700 sm:mx-6">{raffleNotice}</p>}
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50 p-4 sm:px-6">
                {editingRaffleId && <button type="button" onClick={resetRaffleForm} className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100">取消編輯</button>}
                <button type="submit" disabled={isSavingRaffle} className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:cursor-wait disabled:opacity-60"><Check className="h-4 w-4" />{isSavingRaffle ? '儲存中…' : editingRaffleId ? '儲存抽獎設定' : '建立抽獎活動'}</button>
              </div>
            </form>

            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
              <div className="border-b border-slate-100 p-5 sm:p-6"><h2 className="text-lg font-bold text-slate-900">抽獎活動紀錄</h2></div>
              <div className="space-y-3 p-4 sm:p-5">
                {raffles.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">尚未建立抽獎活動。</p> : raffles.map(raffle => {
                  const unconfirmedWinnerCount = raffle.winners.filter(winner => winner.qualification_confirmed !== true).length;
                  return <article key={raffle.id} className="rounded-2xl border border-slate-200 p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-bold text-slate-900">{raffle.title}</h3><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${raffle.status === 'drawn' ? 'bg-emerald-50 text-emerald-700' : raffle.status === 'review' ? 'bg-sky-50 text-sky-700' : raffle.status === 'cancelled' ? 'bg-slate-100 text-slate-600' : 'bg-amber-50 text-amber-800'}`}>{raffle.status === 'drawn' ? '已發布' : raffle.status === 'review' ? '待審核' : raffle.status === 'cancelled' ? '已取消' : '待開獎'}</span></div>
                      <p className="mt-1 text-xs text-slate-500">符合資格會員 {raffle.eligible_user_ids.length} 人{raffle.require_purchase ? (raffle.minimum_spend > 0 ? `・累積消費滿 NT$ ${raffle.minimum_spend.toLocaleString()}` : '・限曾有消費紀錄') : ''}・建立於 {new Date(raffle.created_at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })}</p>
                      <div className="mt-3 flex flex-wrap gap-2">{raffle.prizes.map(prize => <span key={prize.id} className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700"><Gift className="h-3.5 w-3.5 text-rose-600" />{prize.name} × {prize.quantity}</span>)}</div>
                    </div>
                    {raffle.status === 'draft' && <div className="flex shrink-0 gap-2"><button type="button" onClick={() => editRaffle(raffle)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">編輯設定</button><button type="button" onClick={() => void drawRaffle(raffle)} disabled={drawingRaffleId === raffle.id} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60"><Ticket className="h-4 w-4" />{drawingRaffleId === raffle.id ? '抽獎中…' : '開始抽獎'}</button></div>}
                  </div>
                  {raffle.status === 'review' && <>
                    <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">逐一確認中獎者資格：按「資格符合」標記合格；不符合時按「資格不符，重抽」。全部標記符合後才能發布，發布前會員不會收到通知。</div>
                    <div className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-2">{raffle.winners.map((winner, index) => <div key={`${winner.member_id}-${winner.prize_name}-${index}`} className={`flex flex-col justify-between gap-3 rounded-xl px-3 py-2.5 sm:flex-row sm:items-center ${winner.qualification_confirmed ? 'bg-emerald-50' : 'bg-sky-50'}`}><span className="min-w-0"><span className={`block truncate text-xs font-bold ${winner.qualification_confirmed ? 'text-emerald-800' : 'text-sky-800'}`}>{winner.prize_name}</span><span className="block truncate text-sm font-semibold text-slate-800">會員暱稱：{winner.social_nickname || winner.member_name || '未設定'}</span><span className="block truncate text-xs text-slate-500">{winner.member_name}{winner.member_email ? `・${winner.member_email}` : ''}</span></span><span className="flex shrink-0 flex-wrap gap-2"><button type="button" onClick={() => void setRaffleWinnerQualified(raffle, index, !winner.qualification_confirmed)} disabled={drawingRaffleId === raffle.id} className={`rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50 ${winner.qualification_confirmed ? 'border-emerald-300 bg-emerald-100 text-emerald-800' : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'}`}>{drawingRaffleId === raffle.id ? '處理中…' : winner.qualification_confirmed ? '✓ 資格符合' : '資格符合'}</button><button type="button" onClick={() => void redrawRaffleWinner(raffle, index)} disabled={drawingRaffleId === raffle.id} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">{drawingRaffleId === raffle.id ? '處理中…' : '資格不符，重抽'}</button></span></div>)}</div>
                    <div className="mt-3 flex flex-col-reverse justify-between gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center"><p className="text-xs text-slate-500">{unconfirmedWinnerCount ? `還有 ${unconfirmedWinnerCount} 位中獎者尚未確認資格。` : '所有中獎者都已確認符合資格。'}</p><span className="flex justify-end gap-2"><button type="button" onClick={() => void cancelRaffleReview(raffle)} disabled={drawingRaffleId === raffle.id} className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">取消抽獎</button><button type="button" onClick={() => void publishRaffle(raffle)} disabled={drawingRaffleId === raffle.id || unconfirmedWinnerCount > 0} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">{drawingRaffleId === raffle.id ? '處理中…' : '確認名單符合規定並發布'}</button></span></div>
                  </>}
                  {raffle.status === 'drawn' && <div className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-2">{raffle.winners.map((winner, index) => <div key={`${winner.member_id}-${winner.prize_name}-${index}`} className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-3 py-2.5"><span className="min-w-0"><span className="block truncate text-xs font-bold text-emerald-800">{winner.prize_name}</span><span className="block truncate text-sm font-semibold text-slate-800">會員暱稱：{winner.social_nickname || winner.member_name || '未設定'}</span><span className="block truncate text-xs text-slate-500">{winner.member_name}{winner.member_email ? `・${winner.member_email}` : ''}</span></span><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" /></div>)}</div>}
                </article>;})}
              </div>
            </div>
          </section>
        )}

        {activeTab === 'artists' && (
          <section className="space-y-5">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 sm:p-6">
              <div className="mb-5">
                <h2 className="text-lg font-bold text-slate-900">藝人團體管理</h2>
                <p className="text-xs text-slate-500 mt-1">新增或調整團體資料，會同步到首頁本命團體、周邊篩選、商品表單與後台篩選。停用會保留歷史商品和訂單。</p>
              </div>
              {(artistGroupNotice || artistGroupsError) && <p role="status" className="mb-3 p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold">{artistGroupNotice || '團體清單暫時無法從資料庫讀取，目前顯示預設清單。'}</p>}
              {artistGroupError && <p role="alert" className="mb-3 p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">{artistGroupError}</p>}
              <form onSubmit={saveArtistGroup} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                <label className="text-xs font-semibold text-slate-700">團體名稱（資料識別）
                  <input required value={artistName} onChange={event => setArtistName(event.target.value)} readOnly={Boolean(editingArtistGroupId)} placeholder="例如：TWICE" className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm read-only:bg-slate-100" />
                </label>
                <label className="text-xs font-semibold text-slate-700">顯示名稱
                  <input value={artistDisplayName} onChange={event => setArtistDisplayName(event.target.value)} placeholder="預設使用團體名稱" className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
                </label>
                <label className="text-xs font-semibold text-slate-700">韓文名稱（選填）
                  <input value={artistKrName} onChange={event => setArtistKrName(event.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
                </label>
                <label className="text-xs font-semibold text-slate-700">粉絲名稱（選填）
                  <input value={artistFandom} onChange={event => setArtistFandom(event.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
                </label>
                <label className="text-xs font-semibold text-slate-700 md:col-span-2">團體介紹（選填）
                  <input value={artistDescription} onChange={event => setArtistDescription(event.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
                </label>
                <div className="md:col-span-2 xl:col-span-3 flex gap-2">
                  <button type="submit" disabled={!isAdmin} className="px-4 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-bold disabled:opacity-50">{editingArtistGroupId ? '儲存團體資料' : '新增藝人團體'}</button>
                  {editingArtistGroupId && <button type="button" onClick={resetArtistGroupForm} className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold">取消編輯</button>}
                </div>
              </form>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {artistGroups.map(group => (
                <article key={group.id} className={`bg-white rounded-2xl border p-5 shadow-xs ${group.is_active ? 'border-slate-200' : 'border-slate-200 opacity-70'}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-bold text-slate-900 truncate">{group.display_name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">{group.kr_name || group.name}{group.fandom ? ` ・ ${group.fandom}` : ''}</p>
                    </div>
                    <span className={`shrink-0 px-2 py-1 rounded-full text-[10px] font-bold ${group.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{group.is_active ? '使用中' : '已停用'}</span>
                  </div>
                  {group.description && <p className="text-xs text-slate-600 mt-3 leading-relaxed">{group.description}</p>}
                  <div className="flex flex-wrap gap-2 mt-4">
                    <button type="button" disabled={!isAdmin} onClick={() => editArtistGroup(group)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold disabled:opacity-50">編輯資料</button>
                    {group.is_active ? (
                      <button type="button" disabled={!isAdmin} onClick={() => { if (window.confirm(`停用「${group.display_name}」？舊商品和訂單仍會保留。`)) void setArtistGroupActive(group, false); }} className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold disabled:opacity-50">停用團體</button>
                    ) : (
                      <button type="button" disabled={!isAdmin} onClick={() => void setArtistGroupActive(group, true)} className="px-3 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 text-xs font-semibold disabled:opacity-50">重新啟用</button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'orders' && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-cyan-200 bg-cyan-50/60 p-3.5 shadow-xs">
              <button type="button" aria-expanded={isPartialOrderPanelOpen} onClick={() => setIsPartialOrderPanelOpen(open => !open)} className="flex w-full items-center justify-between gap-3 text-left">
                <span className="min-w-0"><span className="block text-sm font-bold text-slate-900">分批下單登記</span><span className="mt-0.5 block truncate text-[11px] text-slate-600">輸入本次實際下單數量並依訂單順序自動分配，可新增客人未購買的多買規格</span></span>
                <span className="flex shrink-0 items-center gap-2 text-xs font-bold text-cyan-800">{isPartialOrderPanelOpen ? '收合' : '展開'}<ChevronDown className={`h-4 w-4 transition-transform ${isPartialOrderPanelOpen ? 'rotate-180' : ''}`} /></span>
              </button>
              {isPartialOrderPanelOpen && <div className="mt-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <p className="max-w-3xl text-xs leading-relaxed text-slate-600">選定團體和主題後，輸入各商品及成員／尺寸本次實際下單的數量即可，不必重填前幾批的累計數量。新增客人未購買的規格後，也可登記多買數量；系統會依訂單成立時間從最早的訂單開始分配。</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                    <select value={selectedArtist} onChange={event => { setSelectedArtist(event.target.value); setSelectedCampaign('all'); setPartialOrderedCountDrafts({}); setPartialExtraVariantKeys([]); setPartialExtraProductId(''); setPartialExtraSelectedMember(''); setPartialExtraCustomMember(''); setIsPartialExtraCustomMember(false); }} className="rounded-lg border border-cyan-200 bg-white px-3 py-2 text-xs font-bold text-slate-800">
                      <option value="all">選擇團體</option>
                      {activeArtistGroups.map(group => <option key={group.id} value={group.name}>{group.display_name}</option>)}
                    </select>
                    <select value={selectedCampaign} onChange={event => { setSelectedCampaign(event.target.value); setPartialOrderedCountDrafts({}); setPartialExtraVariantKeys([]); setPartialExtraProductId(''); setPartialExtraSelectedMember(''); setPartialExtraCustomMember(''); setIsPartialExtraCustomMember(false); }} disabled={selectedArtist === 'all'} className="rounded-lg border border-cyan-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 disabled:bg-slate-100">
                      <option value="all">選擇主題</option>
                      {availableCampaigns.map(campaign => <option key={campaign} value={campaign}>{campaign}</option>)}
                    </select>
                    </div>
                  </div>
                  {(selectedArtist === 'all' || selectedCampaign === 'all') && <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">請在此選定一個團體與主題</span>}
                </div>
                {selectedArtist !== 'all' && selectedCampaign !== 'all' && (
                (partialOrderProductRows.length > 0 || partialOrderProductChoices.length > 0) ? <>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600">
                    <span className="rounded-full bg-white px-2.5 py-1 border border-cyan-100">{selectedArtist}・{selectedCampaign}</span>
                    <span>輸入本次下單數量；數量 0 會留白，客人未購買的規格可新增後登記。</span>
                  </div>
                  <section className="rounded-xl border border-cyan-200 bg-white p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-800">下單核對（含累積多買庫存）</h4>
                      <div className="flex flex-wrap gap-3 text-[11px] font-bold">
                        <span className="text-cyan-800">本次新增 {partialOrderThisBatchTotal.toLocaleString()} 件</span>
                        <span className="text-amber-700">尚待下單 {partialOrderRemainingTotal.toLocaleString()} 件</span>
                        {partialOrderExtraTotal > 0 && <span className="text-violet-700">多買庫存 {partialOrderExtraTotal.toLocaleString()} 件</span>}
                      </div>
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                      {partialOrderDisplayGroups.map(group => {
                        const visibleVariants = group.variants.filter(row => row.thisBatch > 0 || row.remaining > 0 || row.extra > 0);
                        if (visibleVariants.length === 0) return null;
                        return <div key={group.productId} className="min-w-0 rounded-lg bg-slate-50 px-2.5 py-2">
                          <div className="truncate text-[10px] font-bold text-slate-700">{group.title}</div>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {visibleVariants.map(row => <span key={row.variantKey} className="rounded-md bg-white px-2 py-1 text-[10px] text-slate-600">
                              {getOfficialOrderVariantLabel(row.selectedMember)}：{row.thisBatch > 0 && <>本次 <b className="text-cyan-800">{row.thisBatch}</b>・</>}{row.remaining > 0 && <>剩餘 <b className="text-amber-700">{row.remaining}</b></>}{row.extra > 0 && <>・多買 <b className="text-violet-700">{row.extra}</b></>}
                            </span>)}
                          </div>
                        </div>;
                      })}
                    </div>
                  </section>
                  <div className="flex flex-wrap items-end gap-2 rounded-xl border border-violet-100 bg-violet-50/60 p-3">
                    <label className="min-w-48 flex-1 text-[10px] font-bold text-slate-600">新增客人未購買的商品
                      <select value={partialExtraProductId} onChange={event => {
                        const productId = event.target.value;
                        setPartialExtraProductId(productId);
                        const product = productsById.get(productId);
                        setPartialExtraSelectedMember(product?.memberOptions?.[0] || '');
                        setPartialExtraCustomMember('');
                        setIsPartialExtraCustomMember(false);
                      }} className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-2.5 py-2 text-xs text-slate-800">
                        <option value="">選擇商品</option>
                        {partialOrderProductChoices.map(product => <option key={product.id} value={product.id}>{product.title}</option>)}
                      </select>
                    </label>
                    <label className="min-w-36 flex-1 text-[10px] font-bold text-slate-600">成員／尺寸／規格
                      <select
                        value={isPartialExtraCustomMember ? '__custom__' : partialExtraSelectedMember || partialExtraMemberOptions[0] || '通版'}
                        onChange={event => {
                          if (event.target.value === '__custom__') {
                            setIsPartialExtraCustomMember(true);
                            setPartialExtraCustomMember('');
                          } else {
                            setIsPartialExtraCustomMember(false);
                            setPartialExtraSelectedMember(event.target.value);
                          }
                        }}
                        disabled={!partialExtraProductId}
                        className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-2.5 py-2 text-xs text-slate-800 disabled:bg-slate-100"
                      >
                        {partialExtraMemberOptions.length === 0 && <option value="通版">通版</option>}
                        {partialExtraMemberOptions.map(member => <option key={member} value={member}>{member}</option>)}
                        <option value="__custom__">自訂輸入…</option>
                      </select>
                      {isPartialExtraCustomMember && <input
                        autoFocus
                        value={partialExtraCustomMember}
                        onChange={event => setPartialExtraCustomMember(event.target.value)}
                        placeholder="輸入成員／尺寸／規格"
                        className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                      />}
                    </label>
                    <button type="button" disabled={!partialExtraProductId} onClick={() => {
                      const selectedMember = isPartialExtraCustomMember ? partialExtraCustomMember.trim() : partialExtraSelectedMember || partialExtraMemberOptions[0] || undefined;
                      if (isPartialExtraCustomMember && !selectedMember) return;
                      const variantKey = getOfficialOrderVariantKey(partialExtraProductId, selectedMember);
                      setPartialExtraVariantKeys(current => current.includes(variantKey) ? current : [...current, variantKey]);
                    }} className="rounded-lg border border-violet-200 bg-white px-3 py-2 text-xs font-bold text-violet-800 hover:bg-violet-100 disabled:opacity-40">＋新增可登記品項</button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                    {partialOrderDisplayGroups.map(group => (
                      <section key={group.productId} className="rounded-xl border border-cyan-100 bg-white p-3">
                        <h4 className="truncate text-xs font-bold text-slate-800">{group.title}</h4>
                        <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {group.variants.map(row => <div key={row.variantKey} className="min-w-0 rounded-lg bg-slate-50 px-2.5 py-2">
                            <div className="min-w-0">
                              <span className="block truncate text-[10px] font-bold text-cyan-800">{getOfficialOrderVariantLabel(row.selectedMember)}</span>
                              <span className="block text-[9px] leading-4 text-slate-600">已分配 {row.allocatedOrdered}/{row.available} 件{row.extraOrdered > 0 ? `・多下單 ${row.extraOrdered}` : ''}</span>
                            </div>
                            <label className="mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold text-slate-600">本次下單
                              <input
                                type="number"
                                min={0}
                                step={1}
                                placeholder="0"
                                value={partialOrderedCountDrafts[row.variantKey] || ''}
                                onChange={event => setPartialOrderedCountDrafts(previous => ({ ...previous, [row.variantKey]: event.target.value }))}
                                className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-cyan-400"
                              /> 件
                            </label>
                          </div>)}
                        </div>
                      </section>
                    ))}
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    {partialOrderNotice ? <p role="status" className="text-xs font-semibold text-emerald-700">{partialOrderNotice}</p> : <p className="text-[10px] text-slate-500">輸入本批實際新增數量；系統只依「2. 核對完成」的訂單順序分配，狀態「1. 訂單成立」不會自動分配或推進。若某張訂單只買到部分商品，會標示部分進度。</p>}
                    <button type="button" disabled={!isAdmin || !onUpdateOrderDetails || isSavingPartialOrder} onClick={handleSavePartialOrder} className="shrink-0 rounded-xl bg-cyan-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50">{isSavingPartialOrder ? '分配儲存中…' : '依下單順序分配並更新狀態'}</button>
                  </div>
                  {(partialOrderBatchHistory.length > 0 || (selectedArtist !== 'all' && selectedCampaign !== 'all')) && <section className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-800">已登記的採購批次（可核對每次實際下單）</h4>
                      {selectedArtist !== 'all' && selectedCampaign !== 'all' && <button type="button" onClick={() => exportOfficialOrderHistoryBackup(selectedArtist, selectedCampaign)} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"><FileSpreadsheet className="h-3.5 w-3.5" />匯出下單＋多下單數量 Excel</button>}
                    </div>
                    {partialOrderBatchHistory.length === 0 ? <p className="mt-2 text-[10px] text-slate-500">尚未登記實際採購批次；匯出檔仍會列出本團非取消訂單的買家數量。</p> : <div className="mt-2 space-y-2">
                      {partialOrderBatchHistory.map(entry => {
                        const batchTotal = entry.items.reduce((sum, item) => sum + item.quantity + (item.extraQuantity || 0), 0);
                        const orderedItems = [...entry.items].sort((left, right) => {
                          const leftNumber = getOrderItemNumber(left.title);
                          const rightNumber = getOrderItemNumber(right.title);
                          if (leftNumber !== undefined && rightNumber !== undefined && leftNumber !== rightNumber) return leftNumber - rightNumber;
                          if (leftNumber !== undefined && rightNumber === undefined) return -1;
                          if (leftNumber === undefined && rightNumber !== undefined) return 1;
                          const titleOrder = left.title.localeCompare(right.title, 'zh-Hant');
                          if (titleOrder !== 0) return titleOrder;
                          const leftMember = getOfficialOrderVariantLabel(left.selectedMember);
                          const rightMember = getOfficialOrderVariantLabel(right.selectedMember);
                          const rankA = ORDER_ITEM_MEMBER_ORDER.findIndex(member => member.toLocaleLowerCase() === leftMember.toLocaleLowerCase());
                          const rankB = ORDER_ITEM_MEMBER_ORDER.findIndex(member => member.toLocaleLowerCase() === rightMember.toLocaleLowerCase());
                          return (rankA < 0 ? Number.MAX_SAFE_INTEGER : rankA) - (rankB < 0 ? Number.MAX_SAFE_INTEGER : rankB) || leftMember.localeCompare(rightMember, 'zh-Hant');
                        });
                        const groupedBatchItems = Array.from(orderedItems.reduce((groups, item) => {
                          const group = groups.get(item.productId) || { productId: item.productId, title: item.title, variants: [] as typeof orderedItems };
                          const variant = group.variants.find(candidate => getOfficialOrderVariantLabel(candidate.selectedMember) === getOfficialOrderVariantLabel(item.selectedMember));
                          if (variant) {
                            variant.quantity += item.quantity;
                            variant.extraQuantity = (variant.extraQuantity || 0) + (item.extraQuantity || 0);
                          } else group.variants.push({ ...item });
                          groups.set(item.productId, group);
                          return groups;
                        }, new Map<string, { productId: string; title: string; variants: typeof orderedItems }>()).values());
                        return <details key={entry.batchId} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                          <summary className="cursor-pointer text-[11px] font-bold text-slate-700">{new Date(entry.createdAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })} ・本批新增 {batchTotal.toLocaleString()} 件</summary>
                          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                            {groupedBatchItems.map(group => <div key={group.productId} className="min-w-0 rounded-md bg-white px-2.5 py-1.5 text-[10px]">
                              <div className="truncate font-semibold text-slate-700">{group.title}</div>
                              <div className="mt-1 flex flex-wrap gap-1">
                                {group.variants.map(item => {
                                  const editKey = `${entry.batchId}:${getOfficialOrderVariantKey(item.productId, item.selectedMember)}`;
                                  return <span key={getOfficialOrderVariantKey(item.productId, item.selectedMember)} className="inline-flex flex-wrap items-center gap-1 rounded bg-slate-50 px-1.5 py-0.5 text-slate-600">
                                    {getOfficialOrderVariantLabel(item.selectedMember)}：{item.quantity > 0 && <>訂單 +{item.quantity}</>}{(item.extraQuantity || 0) > 0 && <><b className="text-violet-700">多下單 +{item.extraQuantity}</b>{(() => {
                                      const extraEditKey = `${editKey}:extra`;
                                      return editingPartialOrderBatchKey === extraEditKey ? <>
                                        <input aria-label="調整多下單數量" type="number" min={0} step={1} value={partialOrderBatchQuantityDrafts[extraEditKey] ?? String(item.extraQuantity)} onChange={event => setPartialOrderBatchQuantityDrafts(previous => ({ ...previous, [extraEditKey]: event.target.value }))} className="w-14 rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px]" />
                                        <button type="button" onClick={() => updateOfficialOrderBatchExtraQuantity(entry, item, extraEditKey)} className="font-bold text-rose-700">儲存</button>
                                        <button type="button" onClick={() => setEditingPartialOrderBatchKey('')} className="text-slate-500">取消</button>
                                      </> : <button type="button" onClick={() => { setEditingPartialOrderBatchKey(extraEditKey); setPartialOrderBatchQuantityDrafts(previous => ({ ...previous, [extraEditKey]: String(item.extraQuantity) })); }} className="font-bold text-violet-800">調整</button>;
                                    })()}</>}{(item.extraQuantity || 0) < 0 && <b className="text-violet-700">轉配 {item.extraQuantity}</b>}
                                    {item.quantity > 0 && (editingPartialOrderBatchKey === editKey ? <>
                                      <input aria-label="調整採購數量" type="number" min={0} max={item.quantity} step={1} value={partialOrderBatchQuantityDrafts[editKey] ?? String(item.quantity)} onChange={event => setPartialOrderBatchQuantityDrafts(previous => ({ ...previous, [editKey]: event.target.value }))} className="w-14 rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px]" />
                                      <button type="button" onClick={() => reduceOfficialOrderBatchQuantity(entry, item, editKey)} className="font-bold text-rose-700">儲存</button>
                                      <button type="button" onClick={() => setEditingPartialOrderBatchKey('')} className="text-slate-500">取消</button>
                                    </> : <button type="button" onClick={() => { setEditingPartialOrderBatchKey(editKey); setPartialOrderBatchQuantityDrafts(previous => ({ ...previous, [editKey]: String(item.quantity) })); }} className="font-bold text-cyan-800">調整</button>)}
                                  </span>;
                                })}
                              </div>
                            </div>)}
                          </div>
                        </details>;
                      })}
                    </div>}
                  </section>}
                </> : <p className="rounded-xl border border-dashed border-cyan-200 bg-white/70 p-4 text-xs text-slate-500">這個主題目前沒有可分配的未取消訂單商品。</p>
                )}
              </div>}
            </section>

            {/* 1. FILTER & SUMMARY HEADER */}
            <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
              <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-4">
                {/* 篩選不同團：嚴格兩層架構 (Requirement 5) */}
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3 2xl:flex-nowrap">
                  {/* 第一層（根目錄/團體）：Artist */}
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Filter className="w-4 h-4 text-rose-600" />
                    <span className="text-xs font-bold text-slate-800">
                      藝人團體 (Artist) <span className="text-rose-500">*</span>：
                    </span>
                    <select
                      value={selectedArtist}
                      onChange={e => {
                        setSelectedArtist(e.target.value);
                        setSelectedCampaign('all'); // Reset second tier when artist changes
                        setSelectedOrderIds([]);
                      }}
                      className="px-2.5 py-1.5 text-xs font-bold rounded-xl border border-rose-300 bg-rose-50/50 text-slate-900 focus:outline-rose-500 cursor-pointer shadow-2xs"
                    >
                      <option value="all">全部藝人團體 (ALL)</option>
                      {activeArtistGroups.map(group => <option key={group.id} value={group.name}>{group.display_name}</option>)}
                    </select>
                  </div>

                  {/* 第二層（分類主題/批號）：Campaign */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-800">
                      主題 <span className="text-rose-500">*</span>：
                    </span>
                    <select
                      value={selectedCampaign}
                      onChange={e => {
                        setSelectedCampaign(e.target.value);
                        setSelectedOrderIds([]);
                      }}
                      title={selectedCampaign === 'all' ? '全部主題' : selectedCampaign}
                      className="w-44 min-w-0 max-w-full truncate px-2.5 py-1.5 text-xs font-bold rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-rose-500 cursor-pointer shadow-2xs sm:w-52 lg:w-60"
                    >
                      <option value="all">全部主題</option>
                      {availableCampaigns.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Level 1 & Level 2 Active Badge */}
                  {(selectedArtist !== 'all' || selectedCampaign !== 'all') && (
                    <div className="flex min-w-0 max-w-[18rem] shrink items-center gap-1.5 whitespace-nowrap text-[11px] font-mono bg-rose-100/70 text-rose-800 px-2.5 py-1 rounded-lg border border-rose-300">
                      <Tag className="w-3 h-3 text-rose-600" />
                      <span className="shrink-0 font-bold">{selectedArtist !== 'all' ? selectedArtist : '全部團體'}</span>
                      <span className="text-rose-400">/</span>
                      <span className="min-w-0 truncate font-bold" title={selectedCampaign !== 'all' ? selectedCampaign : '全部主題'}>{selectedCampaign !== 'all' ? selectedCampaign : '全部主題'}</span>
                    </div>
                  )}
                </div>

                {/* Search query input */}
                <div className="relative min-w-[12rem] w-full max-w-xs flex-1 2xl:w-64 2xl:flex-none">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="搜尋訂單編號 / 暱稱 / 姓名 / 末五碼..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-rose-500 font-medium"
                  />
                </div>
              </div>

              {selectedArtist !== 'all' && selectedCampaign !== 'all' && <SmartAllocationPanel
                products={products}
                orders={orders}
                artist={selectedArtist}
                campaign={selectedCampaign}
                isAdmin={isAdmin}
                onUpdateProduct={onUpdateProduct}
                onUpdateOrderDetails={(orderId, updates) => onUpdateOrderDetails ? onUpdateOrderDetails(orderId, updates) : false}
              />}

              {/* 2. STATS AGGREGATION: 同一團可以顯示所有資料及統計總數、所有金額 */}
              <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                <div className="col-span-2 sm:col-span-1 p-3 bg-slate-50 rounded-2xl border border-slate-100">
                  <div className="grid grid-cols-2">
                    <div className="pr-2">
                      <span className="text-[11px] text-slate-500 font-medium block">本團跟團人數</span>
                      <span className="text-lg font-bold text-slate-900 font-mono">
                        {batchUniqueMemberCount} <span className="text-xs font-normal text-slate-500">人</span>
                      </span>
                      <span className="mt-0.5 block text-[10px] font-medium text-slate-500">共 {batchTotalOrders} 筆訂單</span>
                    </div>
                    <div className="pl-3">
                      <span className="text-[11px] text-slate-500 font-medium block">周邊總採購件數</span>
                      <span className="text-lg font-bold text-rose-600 font-mono">
                        {batchTotalItemsCount} <span className="text-xs font-normal text-slate-500">件</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                  <span className="text-[11px] text-slate-500 font-medium block">商品總額（折抵前）</span>
                  <span className="text-lg font-bold text-slate-900 font-mono">
                    NT$ {batchGrossTotalAmount.toLocaleString()}
                  </span>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] font-semibold font-mono">
                    <span className="text-blue-700">韓幣 ₩ {batchCurrencyTotals.krw.toLocaleString()}</span>
                    <span className="text-violet-700">日幣 ¥ {batchCurrencyTotals.jpy.toLocaleString()}</span>
                  </div>
                </div>

                <div className="p-3 bg-emerald-50/70 rounded-2xl border border-emerald-100">
                  <span className="text-[11px] text-emerald-700 font-medium block">購物金折抵總額</span>
                  <span className="text-lg font-bold text-emerald-800 font-mono">
                    NT$ {batchWalletCreditApplied.toLocaleString()}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100">
                  <span className="text-[11px] text-slate-500 font-medium block">實際需對帳金額</span>
                  <span className="text-lg font-bold text-slate-900 font-mono">
                    NT$ {batchTotalAmount.toLocaleString()}
                  </span>
                </div>

                <div className="p-3 bg-indigo-50/70 rounded-2xl border border-indigo-100">
                  <span className="text-[11px] text-indigo-700 font-medium block">貨付金額</span>
                  <span className="text-lg font-bold text-indigo-800 font-mono">
                    NT$ {batchCashOnDeliveryAmount.toLocaleString()}
                  </span>
                </div>

                <div className="p-3 bg-amber-50/70 rounded-2xl border border-amber-100">
                  <span className="text-[11px] text-amber-700 font-medium block">二補應收總額</span>
                  <span className="text-lg font-bold text-amber-800 font-mono">
                    NT$ {batchSecondPaymentTotal.toLocaleString()}
                  </span>
                </div>
              </div>

              {/* 3. ITEM BREAKDOWN ACCORDING TO ARTIST & CAMPAIGN */}
              {Object.keys(batchItemBreakdown).length > 0 && (
                <div className="p-3.5 bg-rose-50/40 rounded-2xl border border-rose-100/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <ShoppingBag className="w-3.5 h-3.5 text-rose-600" />
                      <span>本團官方採購明細統計（依藝人團體與主題分類彙整，避免不同主題同品名混淆）：</span>
                    </span>
                    <span className="text-[10px] text-rose-600 font-medium">已彙整 {Object.keys(batchItemBreakdown).length} 款周邊</span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                    {batchItemBreakdownItems.map((item, idx) => (
                      <div key={idx} className="bg-white p-2.5 rounded-xl border border-rose-100/80 shadow-2xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono bg-rose-100 text-rose-800 px-1.5 py-0.2 rounded font-semibold">
                            {item.artist} · {item.campaign}
                          </span>
                          <span className="text-xs font-bold text-rose-600 font-mono">
                            總計: {item.count} 件
                          </span>
                        </div>
                        <h5 className="text-xs font-bold text-slate-800 line-clamp-1">{item.title}</h5>
                        <div className="text-[10px] text-slate-500 font-mono flex flex-wrap gap-1">
                          {sortMembersForArtist(item.artist, Object.keys(item.memberCounts)).map(mem => (
                            <span key={mem} className="bg-slate-100 px-1.5 py-0.2 rounded">
                              {mem}: {item.memberCounts[mem]}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 4. MULTI-SELECTION BATCH EDIT CONTROLLER (可以直接選取多位一次編輯訂單) */}
            {selectedOrderIds.length > 0 && (
              <div className="p-4 bg-gradient-to-r from-slate-900 to-slate-800 text-white rounded-3xl shadow-lg space-y-3 animate-in fade-in slide-in-from-top-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-700/60">
                  <div className="flex items-center gap-2">
                    <CheckSquare className="w-5 h-5 text-rose-400" />
                    <span className="text-sm font-bold">
                      已選取 <span className="text-rose-400 font-mono text-base px-1">{selectedOrderIds.length}</span> 位跟團粉絲訂單
                    </span>
                    <span className="text-xs text-slate-400 hidden md:inline">
                      （可進行狀態批次推進、標記核對入帳或附加備忘錄）
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedOrderIds([])}
                    className="text-xs text-slate-400 hover:text-white flex items-center gap-1 self-start sm:self-auto transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>取消選取</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {/* Status Dropdown */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-300 whitespace-nowrap">目標狀態：</span>
                    <select
                      value={batchTargetStatus}
                      onChange={e => setBatchTargetStatus(e.target.value as OrderStatus)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-800 border border-slate-600 text-white focus:outline-rose-500 cursor-pointer"
                    >
                      {ORDER_STATUS_FLOW_STEPS.map(step => (
                        <option key={step.status} value={step.status}>
                          {step.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Apply Status Button */}
                  <button
                    type="button"
                    onClick={handleBatchApplyStatus}
                    className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition-colors shadow-xs flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>批量變更選取狀態</span>
                  </button>

                  {/* Quick Mark Paid */}
                  <button
                    type="button"
                    onClick={handleBatchMarkPaid}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-colors shadow-xs flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>批量標記已核帳</span>
                  </button>

                  {/* Batch Note input */}
                  <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                    <input
                      type="text"
                      placeholder="批量附加備忘錄..."
                      value={batchNoteInput}
                      onChange={e => setBatchNoteInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-xl bg-slate-800 border border-slate-600 text-white placeholder-slate-400 focus:outline-rose-500"
                    />
                    <button
                      type="button"
                      onClick={handleBatchAddNotes}
                      disabled={!batchNoteInput.trim()}
                      className="px-2.5 py-1.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-white text-xs font-medium rounded-xl whitespace-nowrap"
                    >
                      套用備註
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 5. ORDERS TABLE WITH MULTI-SELECT (去掉取件門市、門市 6 碼店號、7-11 賣貨便寄件代碼) */}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
              {/* Quick Status Sub-filters & Export */}
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                  <span className="text-xs text-slate-500 font-medium mr-1">快捷篩選：</span>
                  {[
                    { id: 'all', label: '全部訂單' },
                    { id: 'verifying', label: '待核帳' },
                    { id: 'not_ordered', label: '未下單' },
                    { id: 'transit', label: '國際空運/集運倉' },
                    { id: 'customs', label: '抵台品檢' },
                    { id: 'delivery_in_progress', label: '配送中' },
                    { id: 'shipment_completed', label: '出貨完畢' }
                  ].map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setFilterStatus(tab.id);
                        setSelectedOrderIds([]);
                      }}
                      className={`px-3 py-1 text-xs rounded-lg font-medium transition-colors ${
                        filterStatus === tab.id
                          ? 'bg-rose-600 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {exportNotice && (
                    <span className="text-xs text-emerald-600 bg-emerald-50 px-2 py-1 rounded">
                      ✓ 團務跟團清單已成功匯出！
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleOpenBatchSellerShippingLinks}
                    disabled={!isAdmin || !onShareSellerShippingLinks || selectedOrderIds.length === 0}
                    title={selectedOrderIds.length === 0 ? '請先勾選要分享連結的訂單' : `分享至 ${selectedOrderIds.length} 筆已選訂單`}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-colors shadow-xs flex items-center gap-1.5"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>分享賣貨便連結{selectedOrderIds.length > 0 ? ` (${selectedOrderIds.length})` : ''}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="px-3.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors shadow-2xs"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>匯出本團訂單名冊</span>
                  </button>
                </div>
              </div>

              {/* Table */}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1500px] table-fixed text-left text-xs">
                  <colgroup>
                    <col className="w-[3%]" />
                    <col className="w-[12%]" />
                    <col className="w-[13%]" />
                    <col className="w-[20%]" />
                    <col className="w-[15%]" />
                    <col className="w-[9%]" />
                    <col className="w-[10%]" />
                    <col className="w-[18%]" />
                  </colgroup>
                  <thead className="bg-slate-100/70 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-3 w-10 text-center">
                        <button
                          type="button"
                          onClick={handleToggleSelectAll}
                          className="p-1 hover:text-rose-600 transition-colors"
                          title={isAllSelected ? "取消全選" : "全選當前篩選之訂單"}
                        >
                          {isAllSelected ? (
                            <CheckSquare className="w-8 h-8 text-rose-600" />
                          ) : (
                            <Square className="w-8 h-8 text-slate-400" />
                          )}
                        </button>
                      </th>
                      <th className="py-3.5 px-4">訂單編號 / 團次</th>
                      <th className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => setOrderSortMode(current => current === 'time' ? 'nameAsc' : current === 'nameAsc' ? 'nameDesc' : 'time')}
                          className="inline-flex items-center gap-1.5 text-left hover:text-rose-600"
                          aria-label={orderSortMode === 'time' ? '目前依下單時間排序，點擊依姓名升冪排序' : orderSortMode === 'nameAsc' ? '目前依姓名升冪排序，點擊依姓名降冪排序' : '目前依姓名降冪排序，點擊回到下單時間順序'}
                          title={orderSortMode === 'time' ? '點擊依姓名排序' : orderSortMode === 'nameAsc' ? '目前姓名 A→Z，再點擊反向排序' : '目前姓名 Z→A，再點擊回到下單時間順序'}
                        >
                          訂購人 / 社群暱稱
                          <span className="text-[10px] font-semibold text-rose-600">{orderSortMode === 'time' ? '↕' : orderSortMode === 'nameAsc' ? '姓名 A→Z' : '姓名 Z→A'}</span>
                        </button>
                      </th>
                      <th className="py-3.5 px-4">訂購品項 / 特典順序</th>
                      <th className="py-3.5 px-4">金額 / 購物金折抵 / 末五碼</th>
                      <th className="py-3.5 px-4">二補金額 (NT$)</th>
                      <th className="py-3.5 px-4">十階段物流狀態</th>
                      <th className="py-3.5 px-2">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-12 text-center text-slate-400">
                          本團暫無相符訂單資料
                        </td>
                      </tr>
                    ) : (
                      displayedOrders.flatMap(order => {
                        const campaignGroups = groupOrderItemsByCampaign(order.items, order.campaign).filter(group =>
                          (selectedArtist === 'all' || group.artist === selectedArtist) &&
                          (selectedCampaign === 'all' || group.campaign === selectedCampaign) &&
                          quickFilterMatchesCampaign(order, group.artist, group.campaign)
                        );
                        return campaignGroups.map((group, groupIndex) => {
                        const currentBonusGroups = getBonusCardGroups(products, group.artist, group.campaign);
                        const activeBonusGroupIds = new Set(currentBonusGroups.map(bonusGroup => bonusGroup.id));
                        const hasActiveExplicitBonusGroups = currentBonusGroups.some(bonusGroup => !bonusGroup.id.startsWith('legacy-'));
                        const hasActiveLegacyBonusGroup = currentBonusGroups.some(bonusGroup => bonusGroup.id.startsWith('legacy-'));
                        const activeBonusChoices = Object.entries(order.bonusCardGroupChoices || {}).filter(([groupId, choice]) => activeBonusGroupIds.has(groupId) && choice.entitledQuantity > 0) as [string, NonNullable<Order['bonusCardGroupChoices']>[string]][];
                        const activeBonusSnapshots = Object.entries(order.bonusCardGroupEntitlementSnapshots || {}).filter(([groupId, snapshot]) => activeBonusGroupIds.has(groupId) && snapshot.newlyEntitledQuantity > 0 && !activeBonusChoices.some(([choiceGroupId]) => choiceGroupId === groupId)) as [string, NonNullable<Order['bonusCardGroupEntitlementSnapshots']>[string]][];
                        const campaignKey = getCampaignStatusKey(group.artist, group.campaign);
                        const campaignSubtotal = getOrderCampaignSubtotal(group.items);
                        const groupCurrencyTotals = group.items.reduce((totals, item) => {
                          const product = productsById.get(item.productId);
                          totals.krw += (item.krwPrice ?? product?.krwPrice ?? 0) * item.quantity;
                          totals.jpy += (item.jpyPrice ?? product?.jpyPrice ?? 0) * item.quantity;
                          return totals;
                        }, { krw: 0, jpy: 0 });
                        const orderedProgress = getOrderCampaignOrderedProgress(order, group.artist, group.campaign, batches);
                        const campaignLogisticsStatus = getOrderCampaignStatus(order, group.artist, group.campaign, batches);
                        const campaignShipmentProgress = getOrderGroupShipmentProgress(group.items);
                        const shipmentBadge = campaignShipmentProgress.currentShipmentStatus
                          ? (() => {
                            const step = ORDER_STATUS_FLOW_STEPS.find(item => item.status === campaignShipmentProgress.currentShipmentStatus)!;
                            const isPartial = campaignShipmentProgress.isPartialShipment;
                            return {
                              label: `${isPartial ? '部分' : ''}${step.label.replace(/^\d+\.\s*/, '')}${isPartial ? ` ${campaignShipmentProgress.currentShipmentQuantity}/${campaignShipmentProgress.total}` : ''}`,
                              color: step.badgeColor,
                            };
                          })()
                          : undefined;
                        const badge = shipmentBadge || (orderedProgress.isPartial
                          ? { label: `部分已下單 ${orderedProgress.ordered}/${orderedProgress.total}`, color: 'bg-cyan-50 text-cyan-800 border-cyan-200' }
                          : getStatusBadge(campaignLogisticsStatus));
                        const isSelected = selectedOrderIds.includes(order.id);
                        const detailsKey = `${order.id}-${campaignKey}`;
                        const isDetailsExpanded = Boolean(expandedOrderDetails[detailsKey]);
                        const sortedGroupItems = group.items
                          .map((item, originalIndex) => ({
                            item,
                            originalIndex,
                            title: findCurrentProductForOrderItem(item, order.campaign, products, productsById)?.title || item.title,
                          }))
                          .sort((left, right) => compareOrderItemDisplay({ ...left, selectedMember: left.item.selectedMember }, { ...right, selectedMember: right.item.selectedMember }));
                        const collapsedItemEntries = sortedGroupItems.filter((entry, index) =>
                          index === 0 || findCurrentProductForOrderItem(entry.item, order.campaign, products, productsById)?.is_random_item,
                        );
                        const visibleItems = (isDetailsExpanded ? sortedGroupItems : collapsedItemEntries).map(entry => entry.item);
                        return (
                          <tr
                            key={`${order.id}-${campaignKey}`}
                            className={`transition-colors ${
                              isSelected ? 'bg-rose-50/50' : 'hover:bg-slate-50/80'
                            }`}
                          >
                            {/* Checkbox for Multi-Select */}
                            <td className="py-3.5 px-3 text-center">
                              {groupIndex === 0 && <button
                                type="button"
                                onClick={() => handleToggleSelectOrder(order.id)}
                                className="p-1 transition-colors"
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-8 h-8 text-rose-600" />
                                ) : (
                                  <Square className="w-8 h-8 text-slate-300 hover:text-slate-500" />
                                )}
                              </button>}
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="font-mono font-bold text-slate-900">{order.id}</div>
                              <div className="text-[11px] text-slate-400 font-mono">{formatTaipeiDateTime(order.createdAt)}</div>
                              <span className="inline-block mt-0.5 px-1.5 py-0.2 bg-rose-50 text-rose-700 text-[10px] font-semibold rounded">
                                {group.artist}・{group.campaign}
                              </span>
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="text-[11px] text-rose-600 font-semibold">社群暱稱：{getOrderNickname(order)}</div>
                              <div className="font-bold text-slate-800">{order.customerName}</div>
                              <div className="text-[11px] font-mono text-slate-500">{order.phone}</div>
                              <div className="text-[10px] text-slate-500">寄送方式：{getShippingMethodLabel(order.shippingMethod, order.shippingMethodOther)}</div>
                              <div className="text-[10px] font-mono text-slate-400">{getOrderContactEmail(order)}</div>
                            </td>

                            <td className="py-3.5 px-4 min-w-[280px]">
                              <div className="space-y-0.5">
                                {visibleItems.map((item, idx) => {
                                  const itemIndex = order.items.indexOf(item);
                                  const itemActionKey = `${order.id}:${itemIndex}`;
                                  const itemProduct = findCurrentProductForOrderItem(item, order.campaign, products, productsById);
                                  return (
                                    <div key={`${item.title}-${idx}`} className="flex flex-col items-start gap-1.5">
                                      <div className={`min-w-0 text-slate-700 ${isDetailsExpanded || group.items.length <= 2 ? 'whitespace-normal break-words' : 'line-clamp-1'}`}>
                                        • {itemProduct?.title || item.title} <span className="text-slate-400 font-mono">({item.selectedMember || '通版'} x{item.quantity})</span>
                                        <span className="ml-1 whitespace-nowrap text-[10px] font-mono font-semibold text-slate-600">NT$ {(item.price * item.quantity).toLocaleString()}</span>
                                        {typeof item.orderedQuantity === 'number' && item.orderedQuantity > 0 && item.orderedQuantity < item.quantity && <span className="ml-1 text-[10px] font-semibold text-cyan-700">已下單 {item.orderedQuantity}/{item.quantity}</span>}
                                      </div>
                                      {itemProduct?.is_random_item && <div className="w-full rounded-md border border-violet-200 bg-violet-50 px-2 py-1 text-[10px] font-semibold text-violet-800 break-words">{getRandomItemPreferenceLabel(item, itemProduct)}</div>}
                                      <div className="flex w-full flex-wrap items-center justify-start gap-1">
                                        {isAdmin && onUpdateOrderDetails && itemIndex >= 0 && (item.shipmentProgress || []).filter(entry => ['taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed'].includes(entry.statusCode)).map(entry => <label key={entry.shipmentId} className="flex items-center gap-1 rounded-md bg-emerald-50 px-1 py-0.5 text-[9px] font-semibold text-emerald-800">
                                          <span className="whitespace-nowrap">到貨 {entry.quantity} 件</span>
                                          <select
                                            aria-label={`${order.id} ${item.title} 到貨批次 ${entry.quantity} 件配送狀態`}
                                            value={entry.statusCode}
                                            onChange={event => handleUpdateOrderItemShipmentStatus(order, item, entry.shipmentId, event.target.value as OrderStatus)}
                                            className="max-w-[94px] rounded border border-emerald-200 bg-white px-1 py-1 text-[9px] font-bold text-emerald-800"
                                          >
                                            <option value="taiwan_customs_sorting">7. 抵台品檢理貨</option>
                                            <option value="taiwan_sorting_completed">8. 理貨完畢</option>
                                            <option value="domestic_shipping">9. 配送中</option>
                                            <option value="shipment_completed">10. 出貨完畢</option>
                                          </select>
                                        </label>)}
                                        {isAdmin && itemIndex >= 0 && canChangeOrderItemMember(order, item) && <>
                                          <button type="button" disabled={!onUpdateOrderDetails} onClick={() => openOrderItemChange(order, item)} className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50">修改</button>
                                          {onCancelOrderItem && <button type="button" disabled={Boolean(cancellingOrderItemKey)} onClick={() => void handleCancelOrderItem(order, item)} className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 disabled:cursor-wait disabled:opacity-50">{cancellingOrderItemKey === itemActionKey ? '處理中…' : '取消'}</button>}
                                        </>}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                              {(groupCurrencyTotals.krw > 0 || groupCurrencyTotals.jpy > 0) && (
                                <div className="mt-1 inline-flex max-w-full items-center gap-2 rounded-md border border-slate-100 bg-slate-50 px-2 py-1 text-[10px] font-mono text-slate-600 whitespace-nowrap">
                                  <span className="font-semibold text-blue-700">韓幣 ₩ {groupCurrencyTotals.krw.toLocaleString()}</span>
                                  <span className="text-slate-300">|</span>
                                  <span className="font-semibold text-violet-700">日幣 ¥ {groupCurrencyTotals.jpy.toLocaleString()}</span>
                                </div>
                              )}
                              {group.items.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedOrderDetails(current => ({ ...current, [detailsKey]: !current[detailsKey] }))}
                                  aria-expanded={isDetailsExpanded}
                                  className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 hover:text-indigo-800"
                                >
                                  <ChevronDown className={`h-3 w-3 transition-transform ${isDetailsExpanded ? 'rotate-180' : ''}`} />
                                  {isDetailsExpanded ? '收合明細' : `查看全部 ${group.items.length} 項`}
                                </button>
                              )}
                              {hasActiveLegacyBonusGroup && !hasActiveExplicitBonusGroups && !activeBonusChoices.length && (order.bonusCardEntitledQuantity || 0) > 0 && (order.bonusCardPreference || order.bonusCardMode || order.pobPreference) && campaignGroups.length === 1 && (
                                <div className={`text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded mt-1 border border-amber-200 ${isDetailsExpanded || group.items.length <= 2 ? 'whitespace-normal break-words' : 'line-clamp-1'}`}>
                                  {getAdminBonusCardSummary(order)}
                                </div>
                              )}
                              {activeBonusChoices.length > 0 && campaignGroups.length === 1 && activeBonusChoices.map(([groupId, choice]) => { const snapshot = order.bonusCardGroupEntitlementSnapshots?.[groupId] || choice.entitlementSnapshot; return <div key={groupId} className="mt-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900 whitespace-normal break-words"><div>{getAdminBonusCardGroupChoiceSummary(choice)}</div><details className="mt-1 font-normal"><summary className="cursor-pointer">特典紀錄</summary><div className="mt-1 space-y-1">{snapshot && <p>累計金額 {snapshot.cumulativeAmountSnapshot}／累計件數 {snapshot.cumulativeQuantitySnapshot}／累計應得 {snapshot.earnedQuantitySnapshot} 張</p>}<p>原始志願：{choice.memberOrder?.join('>') || '尚未填寫'}</p><ol className="space-y-1">{(choice.allocationHistory || []).map(entry => <li key={entry.id}>{entry.kind === 'manual' ? '人工更正' : '系統分配'}・{new Date(entry.createdAt).toLocaleString('zh-TW')}：{entry.previousMembers.length ? `${entry.previousMembers.join('、')} → ` : ''}{entry.nextMembers.join('、') || '未配到'}</li>)}</ol>{choice.pendingEntitlementReview && <p className="font-bold text-orange-800">待確認：應得 {choice.pendingEntitlementReview.previousEntitledQuantity} → {choice.pendingEntitlementReview.proposedEntitledQuantity} 張</p>}</div></details></div>; })}
                              {activeBonusSnapshots.map(([groupId, snapshot]) => <div key={groupId} className="mt-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900 whitespace-normal break-words">{getAdminBonusCardGroupSnapshotSummary(snapshot)}</div>)}
                              {order.notes && groupIndex === 0 && (
                                <div className={`text-[10px] text-slate-400 italic mt-0.5 ${isDetailsExpanded || group.items.length <= 2 ? 'whitespace-normal break-words' : 'line-clamp-1'}`}>
                                  備註: {order.notes}
                                </div>
                              )}
                            </td>

                            <td className="py-3.5 px-4 font-mono">
                              <div className="font-bold text-slate-900">NT$ {campaignSubtotal.toLocaleString()}</div>
                              <div className="text-[10px] text-slate-500">本主題商品金額（折抵前）</div>
                              {groupIndex === 0 && <div className="mt-1 space-y-0.5 rounded-md bg-emerald-50 px-1.5 py-1 text-[10px]">
                                {(order.shippingDeductionAmount || 0) > 0 && <div className="text-amber-800">首波扣運費：-NT$ {(order.shippingDeductionAmount || 0).toLocaleString()}</div>}
                                {(order.shippingEnhancementFee || 0) > 0 && <div className="text-indigo-800">加強出貨（{order.shippingEnhancementLevel === 'small' ? '小' : order.shippingEnhancementLevel === 'medium' ? '中' : '大'}）：+NT$ {(order.shippingEnhancementFee || 0).toLocaleString()}</div>}
                                <div className="text-emerald-800">購物金折抵：-NT$ {(order.walletCreditApplied || 0).toLocaleString()}</div>
                                <div className="font-bold text-slate-800">實際需對帳：NT$ {(order.totalAmount || 0).toLocaleString()}</div>
                              </div>}
                              <div className={`text-[10px] font-bold mt-0.5 ${order.paymentChoice === 'cash_on_delivery' ? 'text-slate-600' : 'text-indigo-600'}`}>
                                付款方式：{order.paymentChoice === 'cash_on_delivery' ? '貨付' : '轉帳'}
                              </div>
                              {order.bankLastFive ? (
                                <div className="text-[11px] text-rose-600 font-bold bg-rose-50 px-1.5 py-0.2 rounded inline-block mt-0.5 border border-rose-200">
                                  後5碼: {order.bankLastFive}
                                </div>
                              ) : (
                                <div className="text-[10px] text-slate-400">未登記末五碼</div>
                              )}
                            </td>

                            {/* 二補金額欄位 (Requirement 3: 後台訂單新增一欄填寫二補金額) */}
                            <td className="py-3.5 px-4 font-mono">
                              {isAdmin ? (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1">
                                    <span className="text-slate-400 font-bold text-xs">$</span>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={secondPaymentAmountDrafts[`${order.id}:${group.artist}:${group.campaign}`] ?? String(getCampaignSecondPaymentAmount(order, group.artist, group.campaign) + getCampaignArrivalFreightTotal(order, group.artist, group.campaign))}
                                      onChange={(e) => {
                                        setSecondPaymentAmountDrafts(previous => ({ ...previous, [`${order.id}:${group.artist}:${group.campaign}`]: e.target.value.replace(/\D/g, '') }));
                                      }}
                                      onBlur={() => {
                                        const draftKey = `${order.id}:${group.artist}:${group.campaign}`;
                                        const draft = secondPaymentAmountDrafts[draftKey];
                                        if (draft === undefined) return;
                                        const val = Number(draft) || 0;
                                        if (onUpdateOrderDetails) onUpdateOrderDetails(order.id, withCampaignSecondPaymentAmount(order, group.artist, group.campaign, Math.max(0, val - getCampaignArrivalFreightTotal(order, group.artist, group.campaign))));
                                        setSecondPaymentAmountDrafts(previous => {
                                          const next = { ...previous };
                                          delete next[draftKey];
                                          return next;
                                        });
                                      }}
                                      className="w-20 px-2 py-1 text-xs rounded-lg border border-amber-300 bg-amber-50/60 font-mono font-bold text-amber-950 focus:outline-rose-500 focus:bg-white"
                                      placeholder="0"
                                      title="填寫二補金額 (NT$)"
                                    />
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-sans">
                                    {(order.shippingDeductionAmount || 0) > 0 ? `含首波預留賣貨便運費 NT$ ${(order.shippingDeductionAmount || 0).toLocaleString()}` : getCampaignArrivalFreightTotal(order, group.artist, group.campaign) > 0 ? '含到貨批次運費' : getCampaignSecondPaymentAmount(order, group.artist, group.campaign) > 0 ? '本主題二補' : '待設定'}
                                  </div>
                                  {getCampaignArrivalFreight(order, group.artist, group.campaign).length > 0 && <div className="max-w-40 whitespace-normal text-[9px] font-sans leading-tight text-slate-600">{getCampaignArrivalFreightNote(order, group.artist, group.campaign)}</div>}
                                </div>
                              ) : (
                                <div className="font-bold text-amber-800">
                                  NT$ {(getCampaignSecondPaymentAmount(order, group.artist, group.campaign) + getCampaignArrivalFreightTotal(order, group.artist, group.campaign)).toLocaleString()}
                                  {getCampaignArrivalFreight(order, group.artist, group.campaign).length > 0 && <div className="max-w-40 text-[9px] font-normal leading-tight text-amber-700">{getCampaignArrivalFreightNote(order, group.artist, group.campaign)}</div>}
                                </div>
                              )}
                            </td>

                            <td className="py-3.5 px-4">
                              <span className={`px-2.5 py-1 rounded-full border text-[11px] inline-block ${badge.color}`}>
                                {badge.label}
                              </span>
                            </td>

                            <td className="py-3.5 px-2 whitespace-nowrap">
                              {/* EDIT BUTTON (後台需可以編輯，可以選狀態，僅管理員有權限) */}
                              {isAdmin ? groupIndex === 0 ? (
                                <div className="flex flex-col items-start gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditModal(order)}
                                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold text-[11px] transition-colors shadow-2xs inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Edit className="w-3 h-3 text-slate-600" />
                                    <span>編輯訂單</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleCancelOrderClick(order)}
                                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-semibold text-[11px] transition-colors inline-flex items-center gap-1"
                                  >
                                    <XCircle className="w-3 h-3" />取消整張訂單
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-400">同一主訂單</span>
                              ) : (
                                <span
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-400 text-[11px] inline-flex items-center gap-1 cursor-not-allowed"
                                  title="僅管理員有權限編輯訂單"
                                >
                                  <ShieldCheck className="w-3 h-3 text-slate-400" />
                                  <span>限管理員修改</span>
                                </span>
                              )}
                            </td>

                          </tr>
                        );
                        });
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'memberModules' && <ArtistMemberModulesPanel email={currentUser?.email} />}

        {activeTab === 'cancellations' && (
          <div className="space-y-6">
            {isAdmin && <section className="bg-white rounded-3xl border border-amber-200 shadow-xs overflow-hidden">
              <div className="p-5 border-b border-amber-100 bg-amber-50/70">
                <h2 className="text-lg font-bold text-slate-900">新增購物金異動</h2>
                <p className="text-xs text-slate-600 mt-1">選擇會員與異動類型，輸入整數金額和原因；退款不可超過會員可退款餘額。</p>
              </div>
              <form onSubmit={submitWalletTopUp} className="p-5 space-y-4">
                <div className="grid gap-4 md:grid-cols-4">
                  <div className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <label htmlFor="wallet-top-up-member-search">會員</label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="wallet-top-up-member-search"
                        type="search"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={showWalletTopUpMemberOptions}
                        aria-controls="wallet-top-up-member-options"
                        aria-required="true"
                        aria-invalid={!walletTopUpMemberId && Boolean(walletTopUpError)}
                        value={walletTopUpMemberSearch}
                        onFocus={() => setShowWalletTopUpMemberOptions(true)}
                        onBlur={() => setShowWalletTopUpMemberOptions(false)}
                        onChange={event => {
                          setWalletTopUpMemberSearch(event.target.value);
                          setWalletTopUpMemberId('');
                          setWalletTopUpRequestId(null);
                          setWalletTopUpError('');
                          setShowWalletTopUpMemberOptions(true);
                        }}
                        onKeyDown={event => {
                          if (event.key === 'Escape') setShowWalletTopUpMemberOptions(false);
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            const query = walletTopUpMemberSearch.trim().toLocaleLowerCase();
                            const matches = members.filter(member => `${member.social_nickname || ''} ${member.full_name || ''} ${member.email}`.toLocaleLowerCase().includes(query));
                            if (matches.length === 1) {
                              const member = matches[0];
                              setWalletTopUpMemberId(member.user_id);
                              setWalletTopUpMemberSearch(`${member.social_nickname || member.full_name || member.email} · ${member.email}`);
                              setShowWalletTopUpMemberOptions(false);
                            }
                          }
                        }}
                        placeholder="搜尋會員暱稱或信箱"
                        className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm font-normal"
                      />
                      {showWalletTopUpMemberOptions && (
                        <div id="wallet-top-up-member-options" role="listbox" aria-label="會員搜尋結果" className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                          {members
                            .filter(member => {
                              const query = walletTopUpMemberSearch.trim().toLocaleLowerCase();
                              return !query || `${member.social_nickname || ''} ${member.full_name || ''} ${member.email}`.toLocaleLowerCase().includes(query);
                            })
                            .slice(0, 50)
                            .map(member => {
                              const label = member.social_nickname || member.full_name || member.email;
                              return (
                                <button
                                  key={member.user_id}
                                  type="button"
                                  role="option"
                                  aria-selected={walletTopUpMemberId === member.user_id}
                                  onMouseDown={event => event.preventDefault()}
                                  onClick={() => {
                                    setWalletTopUpMemberId(member.user_id);
                                    setWalletTopUpMemberSearch(`${label} · ${member.email}`);
                                    setWalletTopUpRequestId(null);
                                    setWalletTopUpError('');
                                    setShowWalletTopUpMemberOptions(false);
                                  }}
                                  className={`flex w-full flex-col items-start rounded-lg px-3 py-2 text-left text-sm hover:bg-amber-50 ${walletTopUpMemberId === member.user_id ? 'bg-amber-50 text-amber-800' : 'text-slate-800'}`}
                                >
                                  <span className="font-semibold">{label}</span>
                                  <span className="text-xs font-normal text-slate-500">{member.email}</span>
                                </button>
                              );
                            })}
                          {members.filter(member => {
                            const query = walletTopUpMemberSearch.trim().toLocaleLowerCase();
                            return !query || `${member.social_nickname || ''} ${member.full_name || ''} ${member.email}`.toLocaleLowerCase().includes(query);
                          }).length === 0 && <p className="px-3 py-4 text-center text-xs font-normal text-slate-500">找不到符合的會員</p>}
                        </div>
                      )}
                    </div>
                  </div>
                  <label className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>異動類型</span>
                    <select
                      value={walletAdjustmentType}
                      onChange={event => {
                        setWalletAdjustmentType(event.target.value as typeof walletAdjustmentType);
                        setWalletTopUpRequestId(null);
                        setWalletTopUpError('');
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                    >
                      <option value="top_up">儲值（增加購物金）</option>
                      <option value="refund">購物金退款（扣除購物金）</option>
                    </select>
                    {walletAdjustmentType === 'refund' && walletTopUpMemberId && (() => {
                      const selectedMember = members.find(member => member.user_id === walletTopUpMemberId);
                      const refundableBalance = selectedMember
                        ? walletTransactions.filter(transaction => transaction.ownerEmail.trim().toLowerCase() === selectedMember.email.trim().toLowerCase()).reduce((total, transaction) => total + transaction.amount, 0)
                        : 0;
                      return <span className="block font-normal text-slate-500">可退款餘額：NT$ {Math.max(0, refundableBalance).toLocaleString()}</span>;
                    })()}
                  </label>
                  <label className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>異動金額（NT$）</span>
                    <input
                      type="number"
                      min="1"
                      max="1000000"
                      step="1"
                      inputMode="numeric"
                      value={walletTopUpAmount}
                      onChange={event => { setWalletTopUpAmount(event.target.value); setWalletTopUpRequestId(null); setWalletTopUpError(''); }}
                      required
                      placeholder="輸入整數金額"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                    />
                  </label>
                  <label className="space-y-1.5 text-xs font-semibold text-slate-700">
                    <span>異動原因</span>
                    <input
                      type="text"
                      maxLength={100}
                      value={walletTopUpNote}
                      onChange={event => { setWalletTopUpNote(event.target.value); setWalletTopUpRequestId(null); setWalletTopUpError(''); }}
                      required
                      placeholder="例如：會員儲值／退款原因"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                    />
                  </label>
                </div>
                {walletTopUpError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{walletTopUpError}</p>}
                {walletTopUpNotice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">{walletTopUpNotice}</p>}
                <button type="submit" disabled={isSavingWalletTopUp || members.length === 0} className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50">
                  <Wallet className="h-4 w-4" />{isSavingWalletTopUp ? '異動處理中…' : `確認${walletAdjustmentType === 'refund' ? '退款' : '儲值'}`}
                </button>
              </form>
            </section>}

            <details className="group bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">取消訂單後續處理 ({cancelledOrders.length})</h2>
                  <p className="text-xs text-slate-500 mt-1">整筆或部分商品在匯款核對階段取消，會員都可選擇轉購物金或自行聯繫官方退款；其他階段依原規則處理。點擊展開查看。</p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
              </summary>
              {cancelledOrders.length === 0 ? (
                <p className="p-10 text-center text-sm text-slate-500">目前沒有取消訂單。</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500"><tr>
                      <th className="p-4">訂單 / 時間</th><th className="p-4">訂購會員</th><th className="p-4">商品</th><th className="p-4">金額</th><th className="p-4">後續處理</th><th className="p-4">操作</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {cancelledOrders.map(order => (
                        <tr key={order.id}>
                          <td className="p-4 align-top"><div className="font-mono font-bold text-slate-900">{order.id}</div><div className="text-slate-500 mt-1">{formatTaipeiDateTime(order.cancelledItems?.[order.cancelledItems.length - 1]?.cancelledAt || order.cancelledAt || order.createdAt)}</div></td>
                          <td className="p-4 align-top"><div className="text-rose-600 font-semibold">社群暱稱：{getOrderNickname(order)}</div><div className="font-semibold text-slate-800">{order.customerName}</div><div className="text-slate-500">{order.phone}</div><div className="text-[10px] font-mono text-slate-400">{getOrderContactEmail(order)}</div></td>
                          <td className="p-4 align-top">
                            {order.items.map((item, index) => <div key={`${item.productId}-${index}`}>{findCurrentProductForOrderItem(item, order.campaign, products, productsById)?.title || item.title} × {item.quantity}</div>)}
                            {order.cancelledItems?.map((entry, index) => (
                              <div key={entry.requestId || `${entry.item.productId}-${index}`} className="mt-1 text-rose-700">
                                已取消：{findCurrentProductForOrderItem(entry.item, order.campaign, products, productsById)?.title || entry.item.title}{entry.item.selectedMember ? `・${entry.item.selectedMember}` : ''} × {entry.item.quantity}
                                {entry.walletCreditAmount > 0 && <span className="ml-1 font-semibold text-emerald-700">（已轉購物金 NT$ {entry.walletCreditAmount.toLocaleString()}）</span>}
                                {entry.resolutionStatus === 'awaiting_choice' && <span className="ml-1 font-semibold text-amber-700">（待會員選擇）</span>}
                                {entry.resolutionStatus === 'refund_contact_requested' && <span className="ml-1 font-semibold text-blue-700">（待退款 NT$ {(entry.refundAmount || 0).toLocaleString()}）</span>}
                                {entry.resolutionStatus === 'refund_completed' && <span className="ml-1 font-semibold text-emerald-700">（已退款 NT$ {(entry.refundAmount || 0).toLocaleString()}）</span>}
                              </div>
                            ))}
                          </td>
                          <td className="p-4 align-top font-mono font-bold">NT$ {(order.subtotal || order.totalAmount).toLocaleString()}<div className="font-normal text-slate-500 mt-1">原購物金折抵 NT$ {(order.walletCreditApplied || 0).toLocaleString()}</div><div className="mt-1 font-normal text-slate-600">匯款末五碼：{order.bankLastFive || '未填寫'}</div></td>
                          <td className="p-4 align-top">
                            <span className={`inline-flex px-2 py-1 rounded-full font-bold ${order.cancellationStatus === 'wallet_credited' || order.cancelledItems?.some(entry => entry.walletCreditAmount > 0 && entry.resolutionStatus !== 'refund_contact_requested' && entry.resolutionStatus !== 'refund_completed') ? 'bg-emerald-50 text-emerald-700' : order.cancellationStatus === 'refund_contact_requested' || order.cancellationStatus === 'refund_completed' || order.cancelledItems?.some(entry => entry.resolutionStatus === 'refund_contact_requested' || entry.resolutionStatus === 'refund_completed') ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-800'}`}>{getCancellationStatusLabel(order)}</span>
                            <div className="mt-1 text-slate-500">
                              {order.cancellationStatus === 'awaiting_choice'
                                ? '請原訂購會員到會員中心的歷史訂單選擇處理方式'
                                : `取消操作人：${order.cancelledBy || order.cancelledItems?.[order.cancelledItems.length - 1]?.cancelledBy || '管理員'}`}
                            </div>
                            {order.refundEligibleAtCancellation && order.cancellationStatus !== 'wallet_credited' && (
                              <div className="mt-2 text-[10px] font-semibold text-blue-700">
                                {order.cancellationStatus === 'refund_completed' ? '實退金額' : '已設定退款金額'}：NT$ {(order.refundAmount ?? order.totalAmount ?? 0).toLocaleString()}
                              </div>
                            )}
                          </td>
                          <td className="p-4 align-top">
                            {order.cancelledItems?.filter(entry => entry.resolutionStatus === 'refund_contact_requested').map(entry => <div key={entry.requestId} className="mb-2 flex flex-col items-start gap-1">
                              <span className="text-[10px] text-blue-700">{entry.item.title}・待退款 NT$ {(entry.refundAmount || 0).toLocaleString()}</span>
                              <button type="button" onClick={() => {
                                const amount = Number(entry.refundAmount || 0);
                                if (window.confirm(`確認已退款 NT$ ${amount.toLocaleString()} 給會員？`)) void onMarkCancelledItemRefundCompleted?.(order.id, entry.requestId, amount);
                              }} className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700">標記此品項退款完成</button>
                            </div>)}
                            {order.cancellationStatus === 'refund_contact_requested' && <button type="button" onClick={() => {
                              const refundAmount = Number(order.refundAmount ?? order.totalAmount ?? 0);
                              if (!Number.isFinite(refundAmount) || refundAmount < 0 || refundAmount > getOriginalOrderAmount(order)) {
                                window.alert('請輸入有效的退款金額。');
                                return;
                              }
                              if (window.confirm(`確認已退款 NT$ ${refundAmount.toLocaleString()} 給原訂購會員？`)) onMarkRefundCompleted(order.id, refundAmount);
                            }} className="px-3 py-2 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700">標記退款完成</button>}
                            {order.cancellationStatus === 'refund_completed' && <span className="text-emerald-700 font-bold">已完成退款 NT$ {(order.refundAmount ?? order.totalAmount ?? 0).toLocaleString()}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>

            <details className="group bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">購物金異動紀錄 ({walletGroups.length} 位會員)</h2>
                  <p className="text-xs text-slate-500 mt-1">依會員集中顯示所有異動；餘額為該會員所有購物金流水加總，負數異動代表已使用。點擊展開查看。</p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
              </summary>
              {walletGroups.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">目前沒有購物金異動。</p> : (
                <div className="divide-y divide-slate-200 border-t border-slate-100">
                  {walletGroups.map(group => (
                    <details key={group.ownerEmail.toLowerCase()} className="group">
                      <summary className="flex cursor-pointer list-none flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 px-5 py-4 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
                        <div>
                          <h3 className="font-bold text-slate-900">{group.ownerNickname}</h3>
                          <p className="mt-0.5 text-[10px] font-mono text-slate-400">{group.ownerEmail}</p>
                          <p className="text-xs text-slate-500 mt-1">共 {group.transactions.length} 筆異動・點擊查看明細</p>
                        </div>
                        <div className="flex items-center gap-3 sm:text-right">
                          <div>
                          <p className="text-xs text-slate-500">目前購物金餘額</p>
                          <p className={`font-mono font-bold text-base ${group.balance < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>NT$ {group.balance.toLocaleString()}</p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
                        </div>
                      </summary>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[700px] text-left text-xs">
                          <thead className="text-slate-500"><tr><th className="p-4">日期</th><th className="p-4">訂單編號</th><th className="p-4">說明</th><th className="p-4 text-right">異動金額</th></tr></thead>
                          <tbody className="divide-y divide-slate-100">{group.transactions.map(transaction => <tr key={transaction.id}><td className="p-4 text-slate-500">{formatTaipeiDateTime(transaction.createdAt)}</td><td className="p-4 font-mono">{transaction.orderId || '—'}</td><td className="p-4">{transaction.description}</td><td className={`p-4 text-right font-mono font-bold ${transaction.amount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{transaction.amount > 0 ? '+' : ''}NT$ {transaction.amount.toLocaleString()}</td></tr>)}</tbody>
                        </table>
                      </div>
                    </details>
                  ))}
                </div>
              )}
            </details>
          </div>
        )}

        {/* TAB 2: BATCH LOGISTICS CONTROLLER (各團批次物流狀態推進控制器要跟下單狀況選項一樣並同步) */}
        {activeTab === 'batches' && (
          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Truck className="w-5 h-5 text-rose-600" />
                  <span>各團批次物流狀態推進控制器（與下單狀況選項完全同步）</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  未完成批次會保留在此，直到標記出貨完畢；商品下架後仍會保留待處理物流。相同主題的多項商品共用一批，所以上架團數與物流批數不一定相同。
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('shipping')}
                className="text-xs text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1"
              >
                <span>查看前台出貨看板效果 →</span>
              </button>
            </div>

            <section className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">分批到貨／物流登記</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">先登記本次抵台到貨數量；確認抵台運費後，再到下方對應的到貨批次紀錄填寫總運費。系統會依這批實際分配給客人的數量計算每位會員的二補。</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select value={selectedArtist} onChange={event => { setSelectedArtist(event.target.value); setSelectedCampaign('all'); setPartialShipmentCountDrafts({}); }} className="rounded-lg border border-violet-200 bg-white px-3 py-2 text-xs font-bold text-slate-800">
                  <option value="all">選擇團體</option>
                  {activeArtistGroups.map(group => <option key={group.id} value={group.name}>{group.display_name}</option>)}
                </select>
                <select value={selectedCampaign} onChange={event => { setSelectedCampaign(event.target.value); setPartialShipmentCountDrafts({}); }} disabled={selectedArtist === 'all'} className="rounded-lg border border-violet-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 disabled:bg-slate-100">
                  <option value="all">選擇主題</option>
                  {availableCampaigns.map(campaign => <option key={campaign} value={campaign}>{campaign}</option>)}
                </select>
              </div>
              {selectedArtist === 'all' || selectedCampaign === 'all' ? (
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">請先在後台上方選定團體與主題，再登記分批到貨。</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-violet-800">
                    <span className="rounded-full border border-violet-200 bg-white px-3 py-1.5">{selectedArtist}・{selectedCampaign}</span>
                    <label className="inline-flex items-center gap-2">本批目前階段
                      <select value={partialShipmentStartStatus} onChange={event => setPartialShipmentStartStatus(event.target.value as OrderStatus)} className="rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                        {ORDER_STATUS_FLOW_STEPS.filter(step => ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed'].includes(step.status)).map(step => <option key={step.status} value={step.status}>{step.label}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {partialShipmentDisplayGroups.map(group => <section key={group.productId} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
                      <h4 className="whitespace-normal break-words text-xs font-bold leading-relaxed text-slate-800">{group.title}</h4>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {group.variants.map(row => <div key={row.variantKey} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-xs">
                          <span className="whitespace-nowrap font-semibold text-slate-700">{getOfficialOrderVariantLabel(row.selectedMember)}<span className="ml-1 font-normal text-slate-500">{row.customerRemainingToReceive > 0 && `訂單剩 ${row.customerRemainingToReceive}`}{row.customerRemainingToReceive > 0 && row.extraRemainingToReceive > 0 && '・'}{row.extraRemainingToReceive > 0 && `多買剩 ${row.extraRemainingToReceive}`}</span></span>
                          <label className="inline-flex items-center gap-1 text-slate-600">到貨<input type="number" min={0} max={row.remainingToReceive} step={1} inputMode="numeric" aria-label={`${row.title} ${getOfficialOrderVariantLabel(row.selectedMember)} 本批到貨數量`} placeholder="件數" value={partialShipmentCountDrafts[row.variantKey] || ''} onChange={event => setPartialShipmentCountDrafts(current => ({ ...current, [row.variantKey]: event.target.value }))} className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-2 text-center font-bold text-slate-900 outline-none focus:border-violet-400" /></label>
                        </div>)}
                      </div>
                    </section>)}
                    {partialShipmentDisplayGroups.length === 0 && <p className="rounded-xl bg-white px-3 py-4 text-xs text-slate-500 sm:col-span-2 xl:col-span-3">目前沒有已下單但尚未登記到貨的商品。先完成分批下單登記後，這裡就會出現可登記的數量。</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-bold text-violet-800">本次登記 {partialShipmentDraftTotal.toLocaleString()} 件</span>
                    <button type="button" onClick={savePartialShipment} disabled={!isAdmin || isSavingPartialShipment || partialShipmentDraftTotal <= 0} className="rounded-xl bg-violet-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50">{isSavingPartialShipment ? '儲存中…' : '登記本批到貨'}</button>
                  </div>
                  {partialShipmentNotice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{partialShipmentNotice}</p>}
                  {partialShipmentLots.length > 0 && <div className="space-y-2 border-t border-violet-100 pt-3">
                    <h4 className="text-xs font-bold text-slate-800">本主題到貨批次紀錄</h4>
                    {partialShipmentLots.map(lot => {
                      const currentIndex = ORDER_STATUS_FLOW_STEPS.findIndex(step => step.status === lot.statusCode);
                      const shipmentStages = ORDER_STATUS_FLOW_STEPS.filter(step => ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed'].includes(step.status));
                      const nextStep = shipmentStages.find(step => step.status === lot.statusCode) ? shipmentStages[shipmentStages.findIndex(step => step.status === lot.statusCode) + 1] : undefined;
                      const sortedLotVariants = Array.from(lot.variants.values()).sort((left, right) => compareOrderItemDisplay({ ...left, originalIndex: 0 }, { ...right, originalIndex: 0 }));
                      const lotProductGroups = Array.from(sortedLotVariants.reduce((groups, variant) => {
                        const group = groups.get(variant.productId) || { productId: variant.productId, title: variant.title, variants: [] as typeof sortedLotVariants };
                        group.variants.push(variant);
                        groups.set(variant.productId, group);
                        return groups;
                      }, new Map<string, { productId: string; title: string; variants: typeof sortedLotVariants }>()).values());
                      return <article key={lot.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0"><p className="text-xs font-bold text-slate-800">{lot.label}</p><p className="mt-0.5 text-[11px] text-slate-500">{new Date(lot.createdAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })}・共 {lot.quantity} 件・會員運費 NT$ {lot.freightTotal.toLocaleString()}・{ORDER_STATUS_FLOW_STEPS.find(step => step.status === lot.statusCode)?.label || lot.statusCode}</p></div>
                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <select value={lot.statusCode} disabled={!isAdmin} onChange={event => updatePartialShipmentStatus(lot.id, event.target.value as OrderStatus)} className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-[11px] font-bold text-slate-700">
                              {shipmentStages.map(step => <option key={step.status} value={step.status}>{step.label}</option>)}
                            </select>
                            <button type="button" disabled={!isAdmin} onClick={() => savePartialShipmentFreight(lot.id)} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50">儲存單件運費</button>
                            {nextStep && <button type="button" disabled={!isAdmin} onClick={() => updatePartialShipmentStatus(lot.id, nextStep.status)} className="rounded-lg bg-violet-700 px-3 py-2 text-[11px] font-bold text-white hover:bg-violet-800 disabled:opacity-50">推進到{nextStep.label.replace(/^\d+\.\s*/, '')}</button>}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{lotProductGroups.map(group => <div key={group.productId} className="min-w-0 rounded-lg bg-slate-50 px-2.5 py-2"><div className="flex flex-col items-start gap-1.5"><p className="w-full whitespace-normal break-words text-[10px] font-bold leading-relaxed text-slate-700">{group.title}</p><label className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[10px] font-semibold text-amber-800">單件運費 $<input type="number" min={0} step={1} inputMode="numeric" aria-label={`${lot.label} ${group.title} 單件國際運費`} value={partialShipmentSkuRateDrafts[getPartialShipmentProductRateKey(lot.id, group.productId)] ?? String(group.variants.find(variant => variant.skuShippingRate !== undefined)?.skuShippingRate ?? 0)} onChange={event => setPartialShipmentSkuRateDrafts(current => ({ ...current, [getPartialShipmentProductRateKey(lot.id, group.productId)]: event.target.value }))} className="w-16 rounded border border-amber-200 bg-amber-50 px-1 py-0.5 text-center font-bold text-slate-900" /></label></div><div className="mt-1 flex flex-wrap gap-1">{group.variants.map(variant => {
                          const editKey = getPartialShipmentEditKey(lot.id, variant.variantKey, variant.isExtraStock);
                          const isEditing = editingPartialShipmentKey === editKey;
                          return <div key={`${variant.variantKey}-${variant.isExtraStock ? 'extra' : 'order'}`} className="flex flex-wrap items-center gap-1 rounded bg-white px-1.5 py-1">
                            <span className={`whitespace-nowrap text-[10px] ${variant.isExtraStock ? 'font-semibold text-violet-700' : 'text-slate-600'}`}>{variant.isExtraStock ? `多買庫存・${getOfficialOrderVariantLabel(variant.selectedMember)}` : `會員分配・${getOfficialOrderVariantLabel(variant.selectedMember)}`} × {variant.quantity}{!variant.isExtraStock && `（剩餘 ${Math.max(0, variant.quantity - variant.shippedQuantity)} 件）`}{!variant.isExtraStock && variant.freightAmount > 0 && `・本批 $${variant.freightAmount.toLocaleString()}`}</span>
                            {isEditing ? <><input type="number" min={0} step={1} value={partialShipmentQuantityDrafts[editKey] ?? String(variant.quantity)} onChange={event => setPartialShipmentQuantityDrafts(current => ({ ...current, [editKey]: event.target.value }))} aria-label="調整本批到貨數量" className="w-14 rounded border border-slate-200 px-1 py-0.5 text-[10px]" /><button type="button" onClick={() => savePartialShipmentQuantity(lot.id, variant)} className="text-[10px] font-bold text-emerald-700">儲存</button><button type="button" onClick={() => { setEditingPartialShipmentKey(''); setPartialShipmentQuantityDrafts(current => { const next = { ...current }; delete next[editKey]; return next; }); }} className="text-[10px] text-slate-500">取消</button></> : <button type="button" disabled={!isAdmin} onClick={() => { setEditingPartialShipmentKey(editKey); setPartialShipmentQuantityDrafts(current => ({ ...current, [editKey]: String(variant.quantity) })); }} className="text-[10px] font-bold text-violet-700 disabled:opacity-50">調整</button>}
                          </div>;
                        })}</div></div>)}</div>
                      </article>;
                    })}
                  </div>}
                </>
              )}
            </section>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                <p className="text-sm font-bold text-slate-800">進行中的批次</p>
                <p className="text-xs text-slate-500 mt-0.5">下架後仍保留在後台；批次狀態設為「出貨完畢」後移入歷史區。歷史團務仍可在訂單管理篩選。</p>
              </div>
              <button type="button" onClick={() => setShowCompletedBatches(value => !value)} className={`px-3 py-2 rounded-xl text-xs font-bold border ${showCompletedBatches ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'}`}>
                {showCompletedBatches ? '隱藏' : '查看'}已完成出貨（{completedCurrentTopicBatches.length}）
              </button>
            </div>

            {showCompletedBatches && completedCurrentTopicBatches.length > 0 && (
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-700">已完成出貨紀錄</h4>
                <div className="space-y-2">
                  {completedCurrentTopicBatches.map(batch => (
                    <div key={batch.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-800 truncate">{batch.title}</p>
                        <p className="text-xs text-slate-600 mt-0.5">{batch.artist}・{batch.campaign || '未設定主題'}・{batch.lastUpdated}</p>
                      </div>
                      <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:ml-auto sm:w-auto">
                        <button type="button" disabled={!isAdmin} onClick={() => onMarkBatchShippingComplete(batch.id, false)} className="px-3 py-2 rounded-xl border border-emerald-300 bg-white text-emerald-800 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-50">移回進行中</button>
                        <button type="button" disabled={!isAdmin || !onDeleteBatch} onClick={() => onDeleteBatch?.(batch.id)} className="px-3 py-2 rounded-xl border border-rose-200 bg-white text-rose-700 text-xs font-semibold hover:bg-rose-50 disabled:opacity-50">刪除紀錄</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeControllerBatches.length === 0 && (
              <p className="py-8 text-center text-sm text-slate-500">目前沒有進行中的主題物流。</p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-2">
              {activeControllerBatches.map(batch => {
                const batchCampaignKey = normalizeBatchCampaign(batch.campaign);
                const matchesBatchArtist = (artist?: string) => batch.artist === 'ALL' || (artist || '').trim().toLowerCase() === batch.artist.toLowerCase();
                const batchOrdersCount = orders.filter(order => order.orderStatus !== 'cancelled' && (
                  order.items.some(item => normalizeBatchCampaign(item.campaign) === batchCampaignKey && matchesBatchArtist(item.artist))
                  || (normalizeBatchCampaign(order.campaign) === batchCampaignKey && order.items.some(item => matchesBatchArtist(item.artist)))
                )).length;
                const matchedStep = ORDER_STATUS_FLOW_STEPS.find(s => s.status === batch.statusCode) || ORDER_STATUS_FLOW_STEPS[0];
                const batchStatusFlow: OrderStatus[] = ['order_created', 'payment_verifying', 'ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed'];
                const currentBatchStatusIndex = batchStatusFlow.indexOf(batch.statusCode);
                const nextBatchStatus = currentBatchStatusIndex >= 0 && currentBatchStatusIndex < batchStatusFlow.length - 1
                  ? batchStatusFlow[currentBatchStatusIndex + 1]
                  : undefined;

                return (
                  <div key={batch.id} className="p-6 rounded-3xl border border-slate-200 bg-slate-50/70 space-y-4 shadow-2xs">
                    {/* Header */}
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="flex items-center gap-1 mt-1">
                          <span className="text-[10px] font-mono bg-rose-100 text-rose-700 px-1.5 py-0.2 rounded font-bold">
                            {batch.artist}
                          </span>
                          <span className="text-[10px] font-mono bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded">
                            {batch.campaign || 'Official_Campaign'}
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-full border border-slate-200">
                        {batchOrdersCount} 筆跟團訂單
                      </span>
                    </div>

                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{batch.title}</h4>
                      <p className="text-xs text-slate-600 mt-1 font-medium leading-snug">
                        當前貨態：<span className="text-rose-600 font-bold">{batch.statusText}</span>
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono mt-0.5">最後更新：{batch.lastUpdated}</p>
                    </div>

                    {/* Stage Selector (Synchronized with Order Status Options) */}
                    <div className="space-y-1.5 pt-1">
                      <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                        <span>跳轉至指定階段 (自動同步全團)：</span>
                        <span className="text-[10px] text-rose-600 font-mono">階段 {matchedStep.stepNum}/10</span>
                      </label>
                      <select
                        value={batch.statusCode}
                        disabled={!isAdmin}
                        onChange={e => handleBatchControllerChange(batch.id, e.target.value as OrderStatus)}
                        className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-400 focus:outline-rose-500 cursor-pointer text-slate-900"
                      >
                        {ORDER_STATUS_FLOW_STEPS.map(step => (
                          <option key={step.status} value={step.status} disabled={batchOrdersCount === 0 && step.status === 'shipment_completed'}>
                            {step.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Advance to next status button (Requirement 1: 僅限管理員) */}
                    <button
                      type="button"
                      disabled={!isAdmin || (batchOrdersCount === 0 && nextBatchStatus === 'shipment_completed')}
                      onClick={() => {
                        if (!isAdmin) {
                          alert('⚠️ 權限不足：推進物流狀態僅限管理員具備權限！');
                          return;
                        }
                        if (currentBatchStatusIndex >= 0 && currentBatchStatusIndex < batchStatusFlow.length - 1) handleBatchControllerChange(batch.id, batchStatusFlow[currentBatchStatusIndex + 1]);
                        else if (currentBatchStatusIndex < 0) onAdvanceBatchStatus(batch.id);
                      }}
                      title={batchOrdersCount === 0 && nextBatchStatus === 'shipment_completed' ? '沒有有效跟團訂單，不能標記為出貨完畢' : undefined}
                      className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5 shadow-xs"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{isAdmin ? '推進至下一物流階段 (同步全團)' : '推進物流階段 (限管理員)'}</span>
                    </button>

                    <div className="text-[11px] text-slate-500 bg-white p-2 rounded-xl border border-slate-200 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="leading-tight">
                        已與本團 <strong>{batchOrdersCount}</strong> 筆跟團訂單即時連動同步
                      </span>
                    </div>
                    {batchOrdersCount === 0 && (
                      <button
                        type="button"
                        disabled={!isAdmin || !onDeleteBatch}
                        onClick={() => onDeleteBatch?.(batch.id)}
                        className="w-full py-2 rounded-xl border border-rose-200 bg-white text-rose-700 text-xs font-semibold hover:bg-rose-50 disabled:opacity-50"
                      >
                        刪除紀錄
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'members' && isAdmin && (
          <section className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-5 h-5 text-rose-600" />
                  <span>會員資料管理</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">團長可編輯姓名與電話、管理黑名單；暱稱由會員自行修改。</p>
              </div>
              <label className="relative block w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="search"
                  value={memberSearchQuery}
                  onChange={event => setMemberSearchQuery(event.target.value)}
                  placeholder="搜尋暱稱、姓名、電話或信箱"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs focus:outline-rose-500"
                />
              </label>
            </div>

            {memberNotice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{memberNotice}</p>}
            {memberError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">{memberError}</p>}

            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full min-w-[940px] table-fixed text-left text-xs">
                <colgroup>
                  <col style={{ width: '18%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '19%' }} />
                </colgroup>
                <thead className="bg-slate-50 text-slate-500">
                  <tr><th className="px-2.5 py-2.5">會員暱稱 / 姓名</th><th className="px-2.5 py-2.5">手機號碼</th><th className="px-2.5 py-2.5">登入信箱</th><th className="px-2.5 py-2.5 text-right">累積消費</th><th className="px-2.5 py-2.5">註冊日期</th><th className="px-2.5 py-2.5">操作</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.filter(member => {
                    const query = memberSearchQuery.trim().toLowerCase();
                    return !query || [member.social_nickname, member.full_name, member.phone, member.email].some(value => value?.toLowerCase().includes(query));
                  }).map(member => (
                    <tr key={member.user_id}>
                      <td className="px-2 py-2.5"><div className="flex flex-wrap items-center gap-1"><span className="font-bold text-rose-700">{member.social_nickname || '未設定暱稱'}</span><span className={`rounded-full px-1 py-0.5 text-[10px] font-bold ${member.membership_status === 'blacklisted' ? 'bg-rose-100 text-rose-800' : member.membership_status === 'cancelled' ? 'bg-slate-200 text-slate-700' : member.email_verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{member.membership_status === 'blacklisted' ? '黑名單' : member.membership_status === 'cancelled' ? '已取消會員' : member.email_verified ? '正常' : '未驗證'}</span></div><div className="mt-0.5 font-semibold text-slate-800">{member.full_name || '未填姓名'}</div></td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 font-mono text-slate-600">{member.phone || '未填寫'}</td>
                      <td className="break-all px-2.5 py-2.5 font-mono text-slate-500">{member.email}</td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-bold text-slate-900">NT$ {Number(member.cumulative_spend || 0).toLocaleString('zh-TW')}</td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-slate-500">{new Date(member.created_at).toLocaleDateString('zh-TW')}</td>
                      <td className="px-2 py-2.5"><div className="flex flex-wrap justify-start gap-1"><button type="button" onClick={() => startEditingMember(member)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 font-bold text-slate-700 hover:border-rose-200 hover:text-rose-700"><Edit className="h-3 w-3" />編輯</button>{member.membership_status === 'blacklisted' ? <button type="button" onClick={() => void setMemberStatus(member, 'active')} className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 font-bold text-emerald-700 hover:bg-emerald-100">解除黑名單</button> : member.membership_status === 'cancelled' ? <><button type="button" onClick={() => void setMemberStatus(member, 'active')} className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 font-bold text-emerald-700 hover:bg-emerald-100">恢復會員</button><button type="button" onClick={() => void setMemberStatus(member, 'blacklisted')} className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 font-bold text-rose-700 hover:bg-rose-100">加入黑名單</button></> : <button type="button" onClick={() => void setMemberStatus(member, 'blacklisted')} className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 font-bold text-rose-700 hover:bg-rose-100">加入黑名單</button>}<button type="button" disabled={Boolean(deletingMemberId)} onClick={() => void deleteMemberAccount(member)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 font-bold text-red-700 hover:bg-red-100 disabled:cursor-wait disabled:opacity-50"><Trash2 className="h-3 w-3" />{deletingMemberId === member.user_id ? '刪除中…' : '刪除會員'}</button></div></td>
                    </tr>
                  ))}
                  {members.length === 0 && !memberError && <tr><td colSpan={6} className="p-8 text-center text-slate-500">正在載入會員資料，或目前尚無會員。</td></tr>}
                </tbody>
              </table>
            </div>

            {editingMember && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
                <form onSubmit={event => void saveMemberProfile(event)} className="w-full max-w-lg space-y-4 rounded-3xl border border-slate-100 bg-white p-6 shadow-xl">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                    <div><h4 className="font-bold text-slate-900">編輯會員資料</h4><p className="mt-1 text-xs font-mono text-slate-500">{editingMember.email}</p></div>
                    <button type="button" onClick={() => { setEditingMember(null); setMemberError(''); }} aria-label="關閉" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
                  </div>
                  <label className="block text-xs font-semibold text-slate-700">姓名 *<input required value={memberEditName} onChange={event => setMemberEditName(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-rose-500" /></label>
                  <label className="block text-xs font-semibold text-slate-700">手機號碼 *<input required type="tel" value={memberEditPhone} onChange={event => setMemberEditPhone(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-rose-500" /></label>
                  <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">社群暱稱：<strong className="text-rose-700">{editingMember.social_nickname || '未設定'}</strong>（由會員自行修改）</p>
                  {memberError && <p role="alert" className="text-xs font-semibold text-rose-700">{memberError}</p>}
                  <div className="flex justify-end gap-2 pt-1"><button type="button" onClick={() => { setEditingMember(null); setMemberError(''); }} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">取消</button><button type="submit" disabled={isSavingMember} className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{isSavingMember ? '儲存中…' : '儲存會員資料'}</button></div>
                </form>
              </div>
            )}
          </section>
        )}

        {activeTab === 'inquiries' && isAdmin && (
          <section className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-5">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-rose-600" />
                <span>線上團務諮詢紀錄</span>
              </h3>
              <p className="text-xs text-slate-500 mt-1">客人於「聯絡方式」頁面送出的表單會保存在這裡。</p>
            </div>

            {inquiryError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">{inquiryError}</p>}

            {isLoadingInquiries ? (
              <p className="rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">正在載入諮詢紀錄…</p>
            ) : contactInquiries.length === 0 ? (
              <p className="rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">目前還沒有收到諮詢表單。</p>
            ) : (
              <div className="space-y-3">
                {contactInquiries.map(inquiry => (
                  <article key={inquiry.id} className="rounded-2xl border border-slate-200 p-4 sm:p-5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-rose-50 px-2 py-1 text-xs font-bold text-rose-700">{inquiry.category}</span>
                          <span className={`rounded-full px-2 py-1 text-[11px] font-bold ${inquiry.status === 'resolved' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{inquiry.status === 'resolved' ? '已回覆' : '待回覆'}</span>
                        </div>
                        <p className="text-xs text-slate-500">{formatTaipeiDateTime(inquiry.created_at)}</p>
                        <p className="text-sm font-bold text-slate-900">{inquiry.name} <span className="ml-2 font-mono font-normal text-slate-600">{inquiry.phone}</span></p>
                        {inquiry.order_id && <p className="text-xs font-mono text-slate-600">{inquiry.order_id.startsWith('團次：') ? '關聯團次：' : '訂單編號：'}{inquiry.order_id.replace(/^團次：/, '')}</p>}
                        <button type="button" onClick={() => void navigator.clipboard?.writeText(inquiry.access_token)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-mono text-slate-500 hover:bg-slate-50"><Copy className="h-3 w-3" />客人查詢碼：{inquiry.access_token}</button>
                      </div>
                      <button type="button" onClick={() => void updateInquiryStatus(inquiry)} className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold ${inquiry.status === 'resolved' ? 'border-slate-200 text-slate-600 hover:bg-slate-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'}`}>
                        {inquiry.status === 'resolved' ? '改回待回覆' : '標記已處理'}
                      </button>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm leading-relaxed text-slate-700">{inquiry.message}</p>
                    {inquiry.admin_reply && (
                      <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                        <p className="text-xs font-bold text-emerald-800">已回覆客人{inquiry.replied_at ? `・${formatTaipeiDateTime(inquiry.replied_at)}` : ''}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{inquiry.admin_reply}</p>
                      </div>
                    )}
                    <div className="mt-3 space-y-2">
                      <textarea
                        rows={3}
                        value={inquiryReplyDrafts[inquiry.id] ?? inquiry.admin_reply ?? ''}
                        onChange={event => setInquiryReplyDrafts(current => ({ ...current, [inquiry.id]: event.target.value }))}
                        placeholder="輸入要回覆客人的內容；送出後客人可在聯絡方式頁輸入查詢碼查看。"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-rose-500"
                      />
                      <button type="button" disabled={savingInquiryReplyId === inquiry.id} onClick={() => void sendInquiryReply(inquiry)} className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50">
                        {savingInquiryReplyId === inquiry.id ? '送出中…' : inquiry.admin_reply ? '更新回覆' : '回覆客人'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: ADMIN TEAM MANAGEMENT */}
        {activeTab === 'admins' && (
          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-rose-600" />
                  <span>團務管理員與對帳小幫手權限名冊</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  新增或授權小幫手帳號協助處理每日大量後五碼對帳、理貨打包與客服發送
                </p>
              </div>
              <button
                type="button"
                disabled={!isAdmin}
                onClick={() => {
                  if (!isAdmin) {
                    alert('⚠️ 權限不足：管理團隊成員僅限管理員操作！');
                    return;
                  }
                  setShowAddAdminModal(true);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1.5 shadow-xs self-start sm:self-auto"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{isAdmin ? '+ 新增小幫手權限' : '新增小幫手 (限管理員)'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2">
              {admins.map(admin => (
                <div
                  key={admin.id}
                  className={`p-5 rounded-2xl border transition-all ${
                    admin.isActive ? 'bg-white border-slate-200 shadow-2xs' : 'bg-slate-50 border-slate-200 opacity-60'
                  }`}
                >
                  <div className="flex justify-between items-start">
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      admin.role.includes('Super') ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'
                    }`}>
                      {admin.role}
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded font-medium ${
                      admin.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-600'
                    }`}>
                      {admin.isActive ? '權限正常' : '已停用'}
                    </span>
                  </div>

                  <h4 className="text-sm font-bold text-slate-900 mt-3">{admin.name}</h4>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">{admin.email}</p>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">電話：{admin.phone}</p>
                  <p className="text-[11px] text-slate-400 mt-2">授權日：{admin.addedAt}</p>

                  <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => handleToggleAdminStatus(admin.id)}
                      className="text-xs text-slate-500 hover:text-rose-600 transition-colors"
                    >
                      {admin.isActive ? '暫時停用此帳號' : '恢復啟用'}
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => startEditingAdmin(admin)}
                        className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-rose-600 transition-colors"
                        aria-label={`編輯${admin.name}`}
                      >
                        <Edit className="w-3.5 h-3.5" />
                        編輯資料
                      </button>
                    )}
                    {isAdmin && !admin.role.includes('Super') && (
                      <button
                        type="button"
                        onClick={() => handleDeleteAdmin(admin)}
                        className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800 transition-colors"
                        aria-label={`刪除${admin.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        刪除小幫手
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* MODAL: EDIT SINGLE ORDER (去掉取件門市、門市 6 碼店號、7-11 賣貨便寄件代碼) */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs sm:p-6"
          onClick={event => { if (event.target === event.currentTarget) handleRequestClose(); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="edit-order-modal-title" className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-xl animate-in fade-in zoom-in-95">
            <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
              <div>
                <h3 id="edit-order-modal-title" className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Edit className="w-4 h-4 text-rose-600" />
                  <span>編輯跟團訂單資料與狀態</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  訂單編號：<strong className="font-mono text-slate-900">{editingOrder.id}</strong> ({editingOrder.batchCode})
                </p>
              </div>
              <button
                type="button"
                onClick={handleRequestClose}
                aria-label="關閉訂單編輯視窗"
                className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">

            {saveSuccessNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600" />
                <span>訂單資料與狀態已成功儲存！</span>
              </div>
            )}

            {editingOrder.bonusCardGroupChoices && <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">{(Object.entries(editingOrder.bonusCardGroupChoices) as [string, NonNullable<Order['bonusCardGroupChoices']>[string]][]).map(([groupId, choice]) => <div key={groupId}>{getAdminBonusCardGroupChoiceSummary(choice)}</div>)}</div>}
            {!editingOrder.bonusCardGroupChoices && (editingOrder.bonusCardPreference || editingOrder.bonusCardMode || editingOrder.pobPreference) && <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950"><strong>{getAdminBonusCardSummary(editingOrder)}</strong></div>}

            <section className="max-h-36 space-y-2 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-slate-50 p-3">
              <h4 className="text-[11px] font-bold text-slate-700">訂單商品明細</h4>
              {editingOrder.items.map((item, itemIndex) => {
                const itemProduct = findCurrentProductForOrderItem(item, editingOrder.campaign, products, productsById);
                return <div key={`${item.productId}-${itemIndex}`} className="text-[11px] text-slate-700">
                  <div className="font-semibold">{itemProduct?.title || item.title}（{item.selectedMember || '通版'} × {item.quantity}）</div>
                  {itemProduct?.is_random_item && <div className="mt-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-1 font-semibold text-violet-800">{getRandomItemPreferenceLabel(item, itemProduct)}</div>}
                </div>;
              })}
            </section>

            <div className="space-y-4 text-xs">
              {/* STATUS SELECTOR (與十階段完全同步) */}
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-1.5">
                <label className="text-xs font-bold text-slate-900 block">
                  調整訂單十階段物流狀態：
                </label>
                <select
                  value={editStatus}
                  onChange={e => setEditStatus(e.target.value as OrderStatus)}
                  className="w-full px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-300 bg-white focus:outline-rose-500 cursor-pointer text-slate-900"
                >
                  {ORDER_STATUS_FLOW_STEPS.map(step => (
                    <option key={step.status} value={step.status}>
                      {step.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Customer & Social Nickname */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-slate-600 block mb-1 font-medium">訂購人真實姓名</label>
                  <input
                    type="text"
                    value={editingOrder.customerName}
                    disabled
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-100 text-slate-600 font-medium"
                  />
                </div>
                <div>
                  <label className="text-slate-700 block mb-1 font-bold">社群暱稱 (Threads/IG)</label>
                  <input
                    type="text"
                    value={editSocialNickname}
                    onChange={e => setEditSocialNickname(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-rose-500 font-medium"
                  />
                </div>
              </div>

              {/* Bank Last 5 & single-campaign Second Payment Amount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-700 block mb-1 font-bold">匯款帳號後五碼 (查帳用)</label>
                  <input
                    type="text"
                    maxLength={5}
                    placeholder="例：48291"
                    value={editBankLastFive}
                    onChange={e => setEditBankLastFive(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-rose-500 font-bold text-slate-900"
                  />
                </div>

                {groupOrderItemsByCampaign(editingOrder.items, editingOrder.campaign).length === 1 && <>
                <div>
                  <label className="text-amber-800 block mb-1 font-bold flex items-center justify-between">
                    <span>二補金額 (NT$)</span>
                    <span className="text-[10px] text-amber-600 font-normal">賣貨便二補賣場</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-600">NT$</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editSecondPaymentAmount}
                      onChange={e => setEditSecondPaymentAmount(e.target.value.replace(/\D/g, ''))}
                      className="w-full pl-10 pr-3 py-2 text-xs font-mono rounded-xl border border-amber-300 bg-amber-50/40 focus:outline-rose-500 font-bold text-amber-950"
                      placeholder="0"
                    />
                  </div>
                </div>
                </>}
              </div>
              {groupOrderItemsByCampaign(editingOrder.items, editingOrder.campaign).length > 1 && <p className="text-[11px] text-slate-500">這筆訂單包含多個主題，請回訂單列表在各主題列分別設定二補金額。</p>}

              {/* Payment Account Selection */}
              <div>
                <label className="text-slate-700 block mb-1 font-bold">
                  指定收款帳戶 / 付款方式
                </label>
                <select
                  value={editPaymentAccount}
                  onChange={e => setEditPaymentAccount(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:outline-rose-500 font-medium text-slate-900"
                >
                  <option value="824 連線 111009346292">824 連線 111009346292</option>
                  <option value="391 一卡通 0000002518629057">391 一卡通 0000002518629057</option>
                  <option value="(396)街口901131004">(396)街口901131004</option>
                  {editPaymentAccount === '全支付(389)11016053741860' && <option value="全支付(389)11016053741860" disabled>既有訂單：全支付(389)11016053741860</option>}
                  {editPaymentAccount === '396 街口 901131004' && <option value="396 街口 901131004">舊資料：396 街口 901131004</option>}
                </select>
              </div>

              {/* Order Notes */}
              <div>
                <label className="text-slate-700 block mb-1 font-bold">團務小幫手備忘錄 / 訂單備註</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  placeholder="可在此備註如：已核對彰銀入帳、待補賣貨便 20 元賣場等"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-rose-500"
                />
              </div>
            </div>

            </div>

            <footer className="flex shrink-0 flex-col gap-3 border-t border-slate-100 bg-white px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              {orderEditCloseConfirmation && isOrderEditDirty ? (
                <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs font-semibold text-amber-900">有尚未儲存的修改，要放棄嗎？</p>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => setOrderEditCloseConfirmation(false)} className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-amber-100">繼續編輯</button>
                    <button type="button" onClick={() => { setOrderEditCloseConfirmation(false); setEditingOrder(null); }} className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700">放棄修改</button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleRequestClose}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  取消
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveOrderEdits}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-white text-xs font-bold shadow-md shadow-rose-200 flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>儲存訂單變更</span>
              </button>
            </footer>
          </div>
        </div>
      )}

      {sellerShippingOrders && sellerShippingOrders.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={event => { event.preventDefault(); void handleShareSellerShippingLink(); }} className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 space-y-5 shadow-xl border border-slate-100">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Link2 className="h-5 w-5 text-emerald-600" />分享賣貨便連結</h3>
                <p className="mt-1 text-sm text-slate-500">連結會套用到已選取訂單，並顯示在對應會員中心。</p>
              </div>
              <button type="button" onClick={() => setSellerShippingOrders(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="關閉"><X className="h-5 w-5" /></button>
            </div>
            <div className="max-h-44 overflow-y-auto rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4 text-sm">
              {sellerShippingOrders.length === 1 ? <>
                <div className="font-bold text-slate-900">會員暱稱：{getOrderNickname(sellerShippingOrders[0])}</div>
                <div className="mt-1 text-slate-600">訂購人 {sellerShippingOrders[0].customerName}</div>
                <div className="mt-0.5 text-slate-600">訂單 {sellerShippingOrders[0].id}</div>
                <div className="mt-0.5 text-xs text-slate-500">{sellerShippingOrders[0].email || sellerShippingOrders[0].phone}</div>
              </> : <>
                <div className="mb-2 font-bold text-slate-900">將套用至 {sellerShippingOrders.length} 筆已選取訂單，請核對會員暱稱：</div>
                <ul className="space-y-1 text-xs text-slate-700">
                  {sellerShippingOrders.map(order => <li key={order.id} className="flex flex-wrap justify-between gap-x-3"><span className="font-semibold">{getOrderNickname(order)}</span><span className="text-slate-500">{order.customerName}・{order.id}</span></li>)}
                </ul>
              </>}
            </div>
            <div>
              <label htmlFor="seller-shipping-url" className="mb-1.5 block text-sm font-bold text-slate-700">7-11 賣貨便賣場連結</label>
              <input id="seller-shipping-url" type="url" value={sellerShippingUrlDraft} onChange={event => setSellerShippingUrlDraft(event.target.value)} placeholder="https://myship.7-11.com.tw/..." className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              <p className="mt-1.5 text-xs text-slate-500">僅接受 https 網址。{sellerShippingOrders.length === 1 ? '清空欄位並儲存，可移除會員中心中的連結。' : '此連結會套用到清單中的每一筆訂單。'}</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" onClick={() => setSellerShippingOrders(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">取消</button>
              <button type="submit" disabled={sellerShippingSaving} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"><Link2 className="h-4 w-4" />{sellerShippingSaving ? '儲存中…' : '分享至會員中心'}</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD ADMIN */}
      {showAddAdminModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 space-y-4 shadow-xl border border-slate-100">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-rose-600" />
                <span>新增團務管理員 / 小幫手</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddAdminModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddAdmin} className="space-y-3.5 text-xs">
              <div>
                <label className="text-slate-700 block mb-1 font-bold">
                  管理員姓名 / 稱呼 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="例：小雅 (對帳小幫手)"
                  value={newAdminName}
                  onChange={e => setNewAdminName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-rose-500"
                />
              </div>

              <div>
                <label className="text-slate-700 block mb-1 font-bold">
                  權限職務身分 <span className="text-rose-500">*</span>
                </label>
                <select
                  value={newAdminRole}
                  onChange={e => setNewAdminRole(e.target.value as AdminMember['role'])}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:outline-rose-500"
                >
                  <option value="對帳小幫手">對帳小幫手 (核對後五碼與對帳單)</option>
                  <option value="出貨品檢小幫手">出貨品檢小幫手 (品檢理貨、出貨)</option>
                  <option value="客服小幫手">客服小幫手 (回答詢問與特典協調)</option>
                  <option value="主團長 (Super Admin)">主團長 (Super Admin 全權限)</option>
                </select>
              </div>

              <div>
                <label className="text-slate-700 block mb-1 font-bold">
                  管理員 Email <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="admin.helper@jypselect.com"
                  value={newAdminEmail}
                  onChange={e => setNewAdminEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-rose-500 font-mono"
                />
              </div>

              <div>
                <label className="text-slate-700 block mb-1 font-medium">聯絡電話</label>
                <input
                  type="tel"
                  placeholder="0911-222-333"
                  value={newAdminPhone}
                  onChange={e => setNewAdminPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-rose-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddAdminModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs"
                >
                  確認建立管理員
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {editingAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 space-y-4 shadow-xl border border-slate-100">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                <Edit className="w-4 h-4 text-rose-600" />
                <span>編輯團隊成員資料</span>
              </h3>
              <button type="button" onClick={() => setEditingAdmin(null)} className="p-1 text-slate-400 hover:text-slate-600" aria-label="關閉編輯視窗">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateAdmin} className="space-y-3.5 text-xs">
              <div>
                <label className="text-slate-700 block mb-1 font-bold">管理員姓名 / 稱呼 <span className="text-rose-500">*</span></label>
                <input type="text" required value={editAdminName} onChange={e => setEditAdminName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-rose-500" />
              </div>
              <div>
                <label className="text-slate-700 block mb-1 font-bold">權限職務身分 <span className="text-rose-500">*</span></label>
                <select value={editAdminRole} onChange={e => setEditAdminRole(e.target.value as AdminMember['role'])} className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-medium focus:outline-rose-500">
                  <option value="對帳小幫手">對帳小幫手 (核對後五碼與對帳單)</option>
                  <option value="出貨品檢小幫手">出貨品檢小幫手 (品檢理貨、出貨)</option>
                  <option value="客服小幫手">客服小幫手 (回答詢問與特典協調)</option>
                  <option value="主團長 (Super Admin)">主團長 (Super Admin 全權限)</option>
                </select>
              </div>
              <div>
                <label className="text-slate-700 block mb-1 font-bold">管理員 Email <span className="text-rose-500">*</span></label>
                <input type="email" required value={editAdminEmail} onChange={e => setEditAdminEmail(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-rose-500 font-mono" />
              </div>
              <div>
                <label className="text-slate-700 block mb-1 font-medium">聯絡電話</label>
                <input type="tel" value={editAdminPhone} onChange={e => setEditAdminPhone(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-rose-500" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setEditingAdmin(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50">取消</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs">儲存變更</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {orderItemChangeDraft && (() => {
        const order = orders.find(candidate => candidate.id === orderItemChangeDraft.orderId);
        const item = order?.items[orderItemChangeDraft.itemIndex];
        const product = order && item ? findCurrentProductForOrderItem(item, order.campaign, products, productsById) : undefined;
        const memberOptions = product?.memberOptions || [];
        const currentMember = item?.selectedMember || '';
        return order && item ? (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4" onMouseDown={event => { if (event.target === event.currentTarget) setOrderItemChangeDraft(null); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="order-item-change-title" className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-5 shadow-2xl sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 id="order-item-change-title" className="text-base font-bold text-slate-900">取消／更改品項</h3>
                  <p className="mt-1 text-xs text-slate-500">{item.title}・數量 {item.quantity} 件</p>
                </div>
                <button type="button" onClick={() => setOrderItemChangeDraft(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="關閉品項操作視窗"><X className="h-5 w-5" /></button>
              </div>
              <div className="mt-4 space-y-2">
                <label className="block text-xs font-bold text-slate-700" htmlFor="order-item-member-change">更改成同商品的其他成員款式</label>
                <select
                  id="order-item-member-change"
                  value={orderItemChangeDraft.selectedMember}
                  onChange={event => setOrderItemChangeDraft(current => current ? { ...current, selectedMember: event.target.value } : current)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-rose-400"
                >
                  <option value={currentMember} disabled>{currentMember || '通版'}（目前）</option>
                  {sortMembersForArtist(product?.artist, memberOptions).filter(member => member !== currentMember).map(member => <option key={member} value={member}>{member}</option>)}
                </select>
                <p className="text-[11px] leading-relaxed text-slate-500">只可更改成同一商品的其他成員款式；商品與數量不變。理貨完畢後不能再更改。</p>
                {memberOptions.filter(member => member !== currentMember).length === 0 && <p className="text-xs font-semibold text-amber-700">此商品沒有其他可選成員款式。</p>}
              </div>
              <div className="mt-5 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4">
                <button type="button" onClick={() => { setOrderItemChangeDraft(null); void handleCancelOrderItem(order, item); }} className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100">取消此品項</button>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setOrderItemChangeDraft(null)} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">返回</button>
                  <button type="button" disabled={!memberOptions.includes(orderItemChangeDraft.selectedMember) || orderItemChangeDraft.selectedMember === currentMember} onClick={saveOrderItemMemberChange} className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50">儲存更改</button>
                </div>
              </div>
            </section>
          </div>
        ) : null;
      })()}
      {cancellationOrderDraft && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">取消訂單並設定退款金額</h3>
                <p className="mt-1 text-xs text-slate-500">訂單 {cancellationOrderDraft.id}・退款資格限於帳款核對階段</p>
              </div>
              <button type="button" disabled={cancellationSaving} onClick={() => setCancellationOrderDraft(null)} className="text-slate-400 hover:text-slate-700" aria-label="關閉取消訂單視窗"><X className="h-5 w-5" /></button>
            </div>
            <label className="block text-sm font-semibold text-slate-700">
              預計退款金額（原訂單金額 NT$ {getOriginalOrderAmount(cancellationOrderDraft).toLocaleString()}）
              <input
                type="number"
                min={0}
                max={getOriginalOrderAmount(cancellationOrderDraft)}
                step={1}
                value={cancellationRefundAmount}
                onChange={event => setCancellationRefundAmount(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-base text-slate-900 focus:border-rose-400 focus:outline-none"
                autoFocus
              />
            </label>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">可在此先扣除退款手續費。確認取消後，金額會直接存入訂單；會員之後在會員中心選擇退款時即可沿用，不必再到「取消訂單與購物金」更正。</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" disabled={cancellationSaving} onClick={() => setCancellationOrderDraft(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">返回</button>
              <button type="button" disabled={cancellationSaving} onClick={() => void handleConfirmCancellationWithRefund()} className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50">{cancellationSaving ? '儲存中…' : '確認取消並儲存金額'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
