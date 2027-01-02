export type Artist = string;

export type ProductCategory = 
  | 'ALL' 
  | '手燈/應援物' 
  | '演唱會/巡迴周邊' 
  | '回歸專輯與特典' 
  | '年曆與會員禮' 
  | '快閃店限定' 
  | '服飾生活周邊';

export type GroupBuyStatus = 'active' | 'closing_soon' | 'purchased' | 'arrived' | 'sold_out';

export type OfficialPaymentAccount = 
  | '全支付(389)11016053741860'
  | '824 連線 111009346292'
  | '391 一卡通 0000002518629057'
  | '(396)街口901131004'
  | '396 街口 901131004'; // 舊資料相容

export const OFFICIAL_PAYMENT_ACCOUNTS: OfficialPaymentAccount[] = [
  '824 連線 111009346292',
  '391 一卡通 0000002518629057',
  '(396)街口901131004'
];

export function normalizeOfficialPaymentAccount(value?: string): OfficialPaymentAccount | '' {
  if (value === '396 街口 901131004') return '(396)街口901131004';
  if (value === '全支付(389)11016053741860') return '391 一卡通 0000002518629057';
  return OFFICIAL_PAYMENT_ACCOUNTS.includes(value as OfficialPaymentAccount)
    ? value as OfficialPaymentAccount
    : '';
}

export interface Product {
  id: string;
  /** Products published together under one group-buy listing share a single storefront card. */
  listingGroupId?: string;
  /** Position of this SKU within its listing, set from the group editor. */
  listingOrder?: number;
  title: string;
  artist: Artist; // 第一層（根目錄/團體）
  campaign: string; // 第二層（分類主題/批號，例：10th_Anniversary、WorldTour_MD、FanMeeting_3rd）
  category: ProductCategory;
  price: number;
  depositPrice?: number;
  originalPrice?: number;
  krwPrice?: number; // 韓幣原價 ₩
  jpyPrice?: number; // 日圓原價 ¥
  /** Maximum quantity a customer may purchase in one order. */
  purchaseLimit?: number;
  /** Total quantity available across all customers. */
  stockLimit?: number;
  /** Runtime-only quantity left, supplied by the inventory RPC. */
  stockRemaining?: number;
  /** Optional quantity limits per selectable member/variant. */
  memberStockLimits?: Record<string, number>;
  /** Runtime-only remaining quantities per selectable member/variant. */
  memberStockRemaining?: Record<string, number>;
  /** Stored in products.data JSONB and scoped to this campaign's bonus-card rules. */
  bonusCardTriggerMode?: 'none' | 'spend' | 'quantity';
  /** Independent official bonus-card series within this Artist + Campaign. */
  bonusCardGroups?: BonusCardGroup[];
  bonusCardThreshold?: number;
  bonusCardThresholdCurrency?: 'TWD' | 'KRW' | 'JPY';
  bonusCardQuantityStep?: number;
  bonusCardQuantityAward?: number;
  bonusCardRewardProductIds?: string[];
  bonusCardSetSize?: number;
  bonusCardMembers?: string[];
  bonusCardReserveSets?: number;
  bonusCardEligible?: boolean;
  bonusCardInventory?: Record<string, number>;
  bonusCardAllocation?: { createdAt: string; lockedAt?: string; buyers: Record<string, { email: string; nickname: string; orderId?: string; /** Total cards earned by spend, including sealed cards. */ entitledQuota?: number; /** Cards that require assignment; retained as quota for older allocation readers. */ quota: number; mode?: 'preference' | 'all_members' | 'sealed'; memberOrder?: string[]; sealedQuantity?: number; received: string[] }>; remaining: Record<string, number>; shortfall?: string };
  /** Random-item settings are stored per SKU in products.data JSONB. */
  is_random_item?: boolean;
  set_size?: number;
  randomMemberInventory?: Record<string, number>;
  randomAllocationLockedAt?: string;
  paymentMethod?: OfficialPaymentAccount; // 官方周邊付款方式
  status: GroupBuyStatus;
  deadline?: string | null; // legacy-only; availability uses unpublishAt
  currentUnits: number;
  targetUnits: number;
  imageUrl: string;
  gallery?: string[]; // 多張圖片支援
  /** Listing-level hero/detail images shared by the products in a group-buy listing. */
  listingImageUrl?: string;
  listingGallery?: string[];
  /** @deprecated Legacy data only. Images are bound to the sellable product, not member specs. */
  variantImages?: Record<string, string>;
  pobDetail: string; // 特典說明 (e.g. 送 JYP SHOP 獨家自拍小卡乙張)
  memberOptions?: string[]; // 可選成員
  description: string;
  releaseDateText: string; // 預計韓國發行/到台時間
  features: string[];
  isHot?: boolean;
  /** Runtime storefront badge for the three best sellers in campaigns with more than five active products. */
  isTopSelling?: boolean;
  isOfficialLicense: boolean;
  /** Date after which the item is automatically hidden from the shop. */
  unpublishAt?: string | null;
  /** Soft delete flag; archived items stay available to restore in admin. */
  archived?: boolean;
  /** Campaign-wide checkout reserve: deduct NT$20 from first payment and add it to second payment. */
  deductShippingToSecondPayment?: boolean;
}

export interface BonusCardGroup {
  id: string;
  artist?: string;
  campaign?: string;
  name: string;
  /** Most recent settings or allocation mutation, used to select one authoritative copy. */
  updatedAt?: string;
  /** Stable order within one Artist + Campaign. */
  displayOrder?: number;
  /** Preference groups allocate member cards; random/fixed groups count as gifts without entering that queue. */
  fulfillmentMode?: 'preference' | 'random' | 'fixed';
  triggerMode: 'spend' | 'quantity';
  threshold?: number;
  thresholdCurrency?: 'TWD' | 'KRW' | 'JPY';
  quantityStep?: number;
  quantityAward?: number;
  eligibleProductIds: string[];
  setSize: number;
  reserveSets: number;
  members: string[];
  cards?: BonusCardMemberCard[];
  preferenceRequired?: boolean;
  allowAllMembers?: boolean;
  allowSealed?: boolean;
  /** Whether the sealed package exposes the member printed on the enclosed card. */
  sealedCardVisibility?: 'visible' | 'opaque';
  /** Set when reserved stock is released back into the assignable pool. */
  reserveReleasedAt?: string;
  /** Optional deadline after which missing preferences enter the random fallback queue. */
  preferenceDeadlineAt?: string;
  description?: string;
  imageUrl?: string;
  inventory?: Record<string, number>;
  allocation?: {
    createdAt: string;
    lockedAt?: string;
    buyers: Record<string, { email: string; nickname: string; orderId?: string; entitledQuota?: number; quota: number; mode?: 'preference' | 'all_members' | 'sealed'; memberOrder?: string[]; sealedQuantity?: number; sealedVisibleQuantity?: number; sealedOpaqueQuantity?: number; randomFallback?: boolean; invalidatedAt?: string; invalidationReason?: string; received: string[]; lockedAt?: string; allocationSource?: 'system' | 'manual'; manualAdjustedAt?: string }>;
    remaining: Record<string, number>;
    shortfall?: string;
    accounting?: { entitled: number; assignedOpen: number; assignedSealedVisible: number; sealedOpaqueRandom: number; randomOrFixedGift: number; unassigned: number; invalidated: number };
  };
}

export interface BonusCardMemberCard {
  member: string;
  imageUrl?: string;
  note?: string;
}

export interface BonusCardGroupChoice {
  groupName?: string;
  artist?: string;
  campaign?: string;
  entitledQuantity: number;
  accumulatedEntitledQuantity?: number;
  mode: 'preference' | 'all_members' | 'sealed';
  memberOrder?: string[];
  notes?: string;
  receivedMembers?: string[];
  allocationHistory?: BonusCardAllocationHistoryEntry[];
  pendingEntitlementReview?: BonusCardEntitlementReview;
  unassignedQuantity?: number;
  allocationAt?: string;
  allocationLockedAt?: string;
  allocationSource?: 'system' | 'manual';
  manualAdjustedAt?: string;
  entitlementAnomaly?: boolean;
  entitlementAnomalyReason?: string;
  entitlementSnapshot?: BonusCardGroupEntitlementSnapshot;
  backfillStatus?: 'not_required' | 'pending' | 'submitted' | 'expired_random' | 'locked';
  submittedAt?: string;
  invalidatedAt?: string;
  invalidationReason?: string;
}

export interface BonusCardEntitlementReview {
  id: string;
  createdAt: string;
  previousEntitledQuantity: number;
  proposedEntitledQuantity: number;
  previousReceivedMembers: string[];
  proposedSnapshot?: BonusCardGroupEntitlementSnapshot;
  requiresManualReview?: boolean;
  reason: 'item_cancellation';
}

export interface BonusCardAllocationHistoryEntry {
  id: string;
  kind: 'system' | 'manual';
  createdAt: string;
  previousMembers: string[];
  nextMembers: string[];
}

/** Immutable order-local copy of the qualification calculation at the trigger order. */
export interface BonusCardGroupEntitlementSnapshot {
  eventId: string;
  groupId: string;
  groupName?: string;
  fulfillmentMode?: 'preference' | 'random' | 'fixed';
  triggerOrderId?: string;
  triggerOrderCreatedAt: string;
  triggerMode: 'spend' | 'quantity';
  eligibleAmount: number;
  eligibleQuantity: number;
  cumulativeAmountSnapshot: number;
  cumulativeQuantitySnapshot: number;
  previousEarnedQuantitySnapshot: number;
  earnedQuantitySnapshot: number;
  newlyEntitledQuantity: number;
  ruleSnapshot: { threshold?: number; thresholdCurrency?: 'TWD' | 'KRW' | 'JPY'; quantityStep?: number; quantityAward?: number };
  paymentConfirmedAt?: string;
}

export interface BonusCardGroupEntitlementReversal {
  eventId: string;
  groupId: string;
  sourceOrderId: string;
  reversedEntitlementQuantity: number;
  reversedAmount: number;
  reversedEligibleQuantity: number;
  reason: 'cancelled' | 'refund' | 'return' | 'quantity_changed';
  createdAt: string;
}

export interface CartItem {
  cartItemId: string;
  product: Product;
  selectedMember?: string;
  pobPreference?: string; // 特典順序排卡
  quantity: number;
  customNote?: string;
  randomOpenChoice?: 'open' | 'sealed';
  randomPreferenceOrder?: string[];
  randomTryFullSet?: boolean;
}

export type OrderStatus = 
  | 'order_created'           // 訂單成立
  | 'payment_verifying'        // 帳款核對
  | 'procuring'                // 舊狀態，載入時相容並轉為帳款核對
  | 'ordered'                  // 已下單
  | 'shipped_kr'               // 已出貨 (韓國官方出貨)
  | 'warehouse'                // 集運倉 (抵達韓國/集貨倉)
  | 'flight_transit'           // 國際航班在途中
  | 'taiwan_customs_sorting'   // 抵台品檢理貨
  | 'taiwan_sorting_completed' // 理貨完畢
  | 'domestic_shipping'        // 超商寄送
  | 'shipment_completed'      // 團務已完成出貨
  | 'completed'                // 取件完成
  | 'cancelled'                // 商品未買到，訂單取消
  // Legacy compatibility
  | 'pending_payment'
  | 'paid_verifying'
  | 'confirmed'
  | 'purchased_official'
  | 'international_transit'
  | 'domestic_sorting'
  | 'shipped';

export interface OrderItem {
  productId: string;
  title: string;
  artist: string;
  campaign?: string; // 第二層（分類主題/批號）
  selectedMember?: string;
  pobPreference?: string; // 特典順序
  bonusCardEligible?: boolean;
  randomOpenChoice?: 'open' | 'sealed';
  randomPreferenceOrder?: string[];
  randomTryFullSet?: boolean;
  randomAssignedMembers?: string[];
  randomUnassignedQuantity?: number;
  randomSetIncomplete?: boolean;
  quantity: number;
  /** Units from this line item that have been purchased in an official partial order. */
  orderedQuantity?: number;
  /** Ordered units assigned to independent physical-arrival/logistics batches. */
  shipmentProgress?: {
    shipmentId: string;
    shipmentLabel: string;
    artist: string;
    campaign: string;
    quantity: number;
    /** This arrival batch's freight allocated to the customer units on this line. */
    freightAmount?: number;
    /** Per-unit international freight rate entered for this SKU in this arrival batch. */
    skuShippingRate?: number;
    /** Total Taiwan-arrival freight entered for this shipment batch. */
    shipmentFreightTotal?: number;
    statusCode: OrderStatus;
    createdAt: string;
    updatedAt: string;
  }[];
  /** Per-item final delivery stage, selectable after the campaign reaches sorting complete. */
  deliveryStatus?: OrderStatus;
  price: number;
  /** Currency list-price snapshots for historical order totals. */
  krwPrice?: number;
  jpyPrice?: number;
  /** Official shipping date text saved when the order is placed. */
  releaseDateText?: string;
  imageUrl: string;
}

export interface CancelledOrderItem {
  requestId: string;
  item: OrderItem;
  walletCreditAmount: number;
  cancelledAt: string;
  cancelledBy: string;
  itemAmount?: number;
  refundAmount?: number;
  restoredWalletAmount?: number;
  refundEligibleAtCancellation?: boolean;
  resolutionStatus?: 'awaiting_choice' | 'wallet_credited' | 'refund_contact_requested' | 'refund_completed' | 'cancelled_unpaid';
  resolvedAt?: string;
  refundCompletedAt?: string;
  refundCompletedBy?: string;
}

export interface OfficialOrderBatchItem {
  productId: string;
  title: string;
  selectedMember?: string;
  /** Net change to unassigned purchased stock; negative values reclassify surplus to orders. */
  extraQuantity?: number;
  /** Logistics progress for purchased surplus kept in unassigned stock. */
  shipmentProgress?: {
    shipmentId: string;
    shipmentLabel: string;
    quantity: number;
    /** Per-unit international freight rate entered for this SKU in this arrival batch. */
    skuShippingRate?: number;
    freightAmount?: number;
    shipmentFreightTotal?: number;
    statusCode: OrderStatus;
    createdAt: string;
    updatedAt: string;
  }[];
  quantity: number;
}

/** A shared purchase-batch record is copied onto each affected customer order. */
export interface OfficialOrderBatchEntry {
  batchId: string;
  artist: string;
  campaign: string;
  createdAt: string;
  items: OfficialOrderBatchItem[];
}

export interface Order {
  id: string;
  createdAt: string;
  customerName: string;
  phone: string;
  socialNickname: string; // 訂購人社群暱稱 (IG / Threads / LINE)
  email?: string; // 登入會員信箱，用於會員與訂單連動
  contactEmail?: string; // 訂單聯絡信箱（選填）
  campaign?: string; // 第二層（分類主題/批號）
  items: OrderItem[];
  cancelledItems?: CancelledOrderItem[];
  subtotal: number;
  shippingFee: number;
  totalAmount: number;
  isDepositOnly: boolean;
  depositAmountPaid: number;
  remainingAmount: number;
  paymentMethod: 'pxpay' | 'atm' | 'linepay' | 'credit_card' | 'cash_on_delivery';
  paymentChoice?: 'transfer' | 'cash_on_delivery';
  paymentStatus: 'unpaid' | 'verifying' | 'paid';
  bankLastFive?: string;
  shippingMethod: 'convenience_store' | '7-11' | 'familymart' | 'home_delivery' | 'other';
  shippingMethodOther?: string;
  storeName?: string;
  storeCode?: string;
  address?: string;
  orderStatus: OrderStatus;
  /** Separate progress per artist/theme when one checkout contains multiple group-buys. */
  campaignStatuses?: Record<string, OrderStatus>;
  /** Per-customer quantities included in each official partial-order batch. */
  officialOrderBatchEntries?: OfficialOrderBatchEntry[];
  /** Archived purchase-batch history retained after a campaign is marked shipped. */
  archivedOfficialOrderBatchEntries?: OfficialOrderBatchEntry[];
  /** Separate second-payment amounts per artist/theme for independently created top-up listings. */
  campaignSecondPaymentAmounts?: Record<string, number>;
  /** Per-order share of Taiwan-arrival freight, retained after logistics history is archived. */
  campaignArrivalFreight?: Record<string, { shipmentId: string; shipmentLabel: string; shipmentDate?: string; amount: number; shipmentFreightTotal?: number }[]>;
  /** Editable per-campaign note overriding the generated arrival-freight breakdown. */
  campaignArrivalFreightNotes?: Record<string, string>;
  trackingNumber?: string;
  /** Private 7-Eleven MyShip listing link shared with this order's member. */
  sellerShippingUrl?: string;
  batchCode: string;
  notes?: string;
  pobPreference?: string; // 整筆訂單之特典順序
  bonusCardPreference?: string;
  /** Per-series choices. Legacy single-series orders continue to use the fields below. */
  bonusCardGroupChoices?: Record<string, BonusCardGroupChoice>;
  bonusCardGroupEntitlementSnapshots?: Record<string, BonusCardGroupEntitlementSnapshot>;
  bonusCardGroupEntitlementReversals?: BonusCardGroupEntitlementReversal[];
  /** Cumulative earned quantity shown at checkout for this Artist + Campaign. */
  bonusCardEntitledQuantity?: number;
  bonusCardMode?: 'preference' | 'all_members' | 'sealed';
  bonusCardMemberOrder?: string[];
  bonusCardNotes?: string;
  bonusCardAssignedMembers?: string[];
  secondPaymentAmount?: number; // 二補金額 (NT$)
  /** Shipping reserve deducted from the first payment and added to second payment. */
  shippingDeductionAmount?: number;
  /** Cart-level optional packing reinforcement; the fee is stored on one order only when a checkout is split by campaign. */
  shippingEnhancementLevel?: 'none' | 'small' | 'medium' | 'large';
  shippingEnhancementFee?: number;
  paymentAccount?: string; // 實際付款帳號名稱 (如 全支付(389)11016053741860 等)
  cancellationStatus?: 'none' | 'cancelled_unpaid' | 'awaiting_choice' | 'wallet_credited' | 'refund_contact_requested' | 'refund_completed';
  refundEligibleAtCancellation?: boolean;
  cancellationPreviousOrderStatus?: OrderStatus;
  cancellationReason?: string;
  cancelledAt?: string;
  cancellationResolvedAt?: string;
  walletCreditAmount?: number;
  walletCreditApplied?: number;
  restoredWalletAmount?: number;
  refundAmount?: number;
  refundCompletedAt?: string;
  cancelledBy?: string;
}

export interface WalletTransaction {
  id: string;
  ownerEmail: string;
  orderId?: string;
  amount: number;
  transactionType: 'cancellation_credit' | 'purchase_redemption' | 'refund_wallet_restore' | 'admin_top_up' | 'admin_wallet_refund' | 'admin_manual_add' | 'admin_manual_deduct' | `item_cancellation_credit:${string}` | `item_refund_wallet_restore:${string}`;
  description: string;
  createdAt: string;
}

export interface ShippingBatch {
  id: string;
  batchCode: string; // e.g. 2409-TWICE-A
  title: string;
  artist: string;
  campaign?: string; // 對應之主題活動
  statusText: string;
  statusCode: OrderStatus;
  /** Keep completed dispatches out of the active admin controller without deleting their history. */
  isShippingComplete?: boolean;
  flightOrContainer?: string; // 不在前端顯示
  totalParcels: number;
  shippedParcels: number;
  estimatedArrival: string;
  lastUpdated: string;
  events: {
    date: string;
    title: string;
    description: string;
    location: string;
    done: boolean;
  }[];
}

export interface AdminMember {
  id: string;
  name: string;
  role: '主團長 (Super Admin)' | '對帳小幫手' | '出貨品檢小幫手' | '客服小幫手';
  email: string;
  phone: string;
  addedAt: string;
  isActive: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: 'fan' | 'admin';
  favoriteArtist?: string;
  phone?: string;
  socialNickname?: string;
  password?: string;
  isLoggedIn?: boolean;
  avatarUrl?: string;
  accumulatedOrders: number;
  memberPoints?: number;
}

export type ActivePage = 
  | 'home'
  | 'products'
  | 'order-status'
  | 'shipping'
  | 'admin'
  | 'add-product'
  | 'login'
  | 'contact';
