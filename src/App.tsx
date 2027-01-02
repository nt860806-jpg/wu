import React, { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ActivePage, Product, Order, ShippingBatch, CartItem, UserProfile, OrderStatus, WalletTransaction, BonusCardGroupChoice, BonusCardGroup } from './types';
import { 
  INITIAL_PRODUCTS, 
  INITIAL_SHIPPING_BATCHES, 
  INITIAL_ORDERS, 
  MOCK_USERS, 
  BRAND_CONFIG 
} from './data/mockData';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { SocialShareModal } from './components/SocialShareModal';
import { CartDrawer } from './components/CartDrawer';

// Pages
import { HomePage } from './pages/HomePage';
// Scope chunk retries to the currently served app bundle. A retry marker from a
// previous deployment must not prevent this browser from recovering after a new release.
const PAGE_CHUNK_RETRY_KEY = `jyp_select_page_chunk_retry:${document.querySelector('script[type="module"][src]')?.getAttribute('src') || 'entry'}`;
const lazyPage = <Props,>(loadPage: () => Promise<{ default: React.ComponentType<Props> }>) => lazy(async () => {
  try {
    const page = await loadPage();
    sessionStorage.removeItem(PAGE_CHUNK_RETRY_KEY);
    return page;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/dynamically imported|loading chunk|failed to fetch|fetch dynamically/i.test(message)
      && !sessionStorage.getItem(PAGE_CHUNK_RETRY_KEY)) {
      sessionStorage.setItem(PAGE_CHUNK_RETRY_KEY, '1');
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
    throw error;
  }
});

const ProductsPage = lazyPage(() => import('./pages/ProductsPage').then(module => ({ default: module.ProductsPage })));
const OrderStatusPage = lazyPage(() => import('./pages/OrderStatusPage').then(module => ({ default: module.OrderStatusPage })));
const ShippingPage = lazyPage(() => import('./pages/ShippingPage').then(module => ({ default: module.ShippingPage })));
const AdminPage = lazyPage(() => import('./pages/AdminPage').then(module => ({ default: module.AdminPage })));
const AddProductPage = lazyPage(() => import('./pages/AddProductPage').then(module => ({ default: module.AddProductPage })));
const LoginPage = lazyPage(() => import('./pages/LoginPage').then(module => ({ default: module.LoginPage })));
const ContactPage = lazyPage(() => import('./pages/ContactPage').then(module => ({ default: module.ContactPage })));

class PageErrorBoundary extends React.Component<React.PropsWithChildren, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[PageErrorBoundary] Page render failed', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <section role="alert" className="mx-auto my-12 max-w-3xl rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">這個頁面暫時載入失敗</h2>
          <p className="mt-2 text-sm text-slate-600">請重新載入頁面；您的購物車與會員資料會保留。</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-5 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white">重新載入頁面</button>
        </section>
      );
    }
    return this.props.children;
  }
}
import { supabase, ADMIN_EMAILS, isProductAvailable } from './lib/supabase';
import { getOrderCampaignStatus, groupOrderItemsByCampaign, isPaymentConfirmedByOrderStatus, normalizeOrderPaymentStatus, withAllCampaignStatuses, withCampaignStatus, isOrderInPaymentVerification, isOrderAwaitingPayment } from './utils/orderUtils';
import { BonusCardChoice, formatBonusCardChoice, getBonusCardGroups } from './utils/bonusCards';
import { appendBonusEntitlementReversal, recalculateBonusEntitlementsAfterItemCancellation } from './utils/bonusEntitlements';
import { getTopSellingProductIds } from './utils/productPopularity';
import { sortProductListingItems } from './utils/productImages';

const cleanBatchTopicName = (value: string) => value.trim().replace(/\s*(?:（免二補）|\(免二補\))\s*$/i, '').trim();
const normalizeBatchTopicName = (value: string) => cleanBatchTopicName(value).toLowerCase();
const getBatchTopicKey = (artist: string, campaign: string) => `${artist.trim().toLowerCase()}::${normalizeBatchTopicName(campaign)}`;
type SavedBonusAllocationBuyer = NonNullable<NonNullable<BonusCardGroup['allocation']>['buyers'][string]>;
const getOrderVariantInventoryKey = (artist: string, campaign: string, productId: string, selectedMember?: string) =>
  JSON.stringify([artist, campaign, productId, selectedMember?.trim() || '通版']);
const TWICE_11TH_MINA_REPAIR_BATCH_ID = 'repair-twice-11th-01-mina-five-v1';

/** Allocate previously recorded extra purchases to newly payment-confirmed orders. */
const allocateExistingExtraStock = (
  targetOrders: Order[],
  allOrders: Order[],
  campaignLimitByOrder?: Map<string, Set<string>>,
): Order[] => {
  const stockByVariant = new Map<string, number>();
  allOrders.forEach(order => (order.officialOrderBatchEntries || []).forEach(entry => {
    entry.items.forEach(item => {
      const key = getOrderVariantInventoryKey(entry.artist, entry.campaign, item.productId, item.selectedMember);
      stockByVariant.set(key, (stockByVariant.get(key) || 0) + (item.extraQuantity || 0));
    });
  }));
  stockByVariant.forEach((quantity, key) => stockByVariant.set(key, Math.max(0, quantity)));

  return [...targetOrders]
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
    .map(order => {
      const allowedCampaigns = campaignLimitByOrder?.get(order.id);
      if ((!allowedCampaigns && order.orderStatus !== 'payment_verifying') || (order.cancellationStatus && order.cancellationStatus !== 'none')) return order;
      const consumedByCampaign = new Map<string, {
        artist: string;
        campaign: string;
        items: Map<string, { productId: string; title: string; selectedMember?: string; quantity: number }>;
      }>();
      let itemsChanged = false;
      const items = order.items.map(item => {
        const campaign = item.campaign || order.campaign || 'Official_Campaign';
        const artist = item.artist || '其他團體';
        if (allowedCampaigns && !allowedCampaigns.has(JSON.stringify([artist, campaign]))) return item;
        const variantKey = getOrderVariantInventoryKey(artist, campaign, item.productId, item.selectedMember);
        const available = stockByVariant.get(variantKey) || 0;
        const previouslyOrdered = typeof item.orderedQuantity === 'number'
          ? Math.max(0, Math.min(item.quantity, item.orderedQuantity))
          : 0;
        const remaining = Math.max(0, item.quantity - previouslyOrdered);
        const consumed = Math.min(available, remaining);
        if (consumed <= 0) return item;

        stockByVariant.set(variantKey, available - consumed);
        itemsChanged = true;
        const campaignKey = JSON.stringify([artist, campaign]);
        const campaignEntry = consumedByCampaign.get(campaignKey) || { artist, campaign, items: new Map() };
        const itemKey = JSON.stringify([item.productId, item.selectedMember?.trim() || '通版']);
        const consumedItem = campaignEntry.items.get(itemKey) || {
          productId: item.productId,
          title: item.title,
          selectedMember: item.selectedMember,
          quantity: 0,
        };
        consumedItem.quantity += consumed;
        campaignEntry.items.set(itemKey, consumedItem);
        consumedByCampaign.set(campaignKey, campaignEntry);
        return { ...item, orderedQuantity: previouslyOrdered + consumed };
      });
      if (!itemsChanged) return order;

      const allocatedAt = new Date().toISOString();
      const ledgerEntries = Array.from(consumedByCampaign.values()).map((campaignEntry, index) => ({
        batchId: typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `stock-transfer-${Date.now()}-${index}`,
        artist: campaignEntry.artist,
        campaign: campaignEntry.campaign,
        createdAt: allocatedAt,
        // A positive order quantity paired with a negative extra quantity records
        // the transfer while keeping the actual purchased stock balance accurate.
        items: Array.from(campaignEntry.items.values()).map(item => ({
          ...item,
          extraQuantity: -item.quantity,
        })),
      }));
      let updatedOrder: Order = {
        ...order,
        items,
        officialOrderBatchEntries: [...(order.officialOrderBatchEntries || []), ...ledgerEntries],
      };
      groupOrderItemsByCampaign(items, order.campaign).forEach(group => {
        const fullyOrdered = group.items.length > 0 && group.items.every(item =>
          (typeof item.orderedQuantity === 'number' ? item.orderedQuantity : 0) >= item.quantity,
        );
        if (fullyOrdered && getOrderCampaignStatus(updatedOrder, group.artist, group.campaign) === 'payment_verifying') {
          updatedOrder = withCampaignStatus(updatedOrder, group.artist, group.campaign, 'ordered');
        }
      });
      return normalizeOrderPaymentStatus(updatedOrder);
    });
};

// One-time, narrowly scoped correction for the five TWICE 11th Mina units that
// were recorded as surplus even though customer order lines already exist.
const reconcileTwice11thMinaSurplus = (orders: Order[]): Order[] => {
  const isTarget = (artist: string, campaign: string, title: string, member?: string) =>
    artist.trim().toLocaleUpperCase() === 'TWICE'
    && /11th.*周邊/i.test(campaign)
    && /^\s*01\s*TDOONGZ\s*絨毛玩偶/i.test(title)
    && member?.trim().toLocaleLowerCase() === 'mina';
  const alreadyTransferred = orders.reduce((sum, order) => sum + (order.officialOrderBatchEntries || [])
    .filter(entry => entry.batchId === TWICE_11TH_MINA_REPAIR_BATCH_ID)
    .flatMap(entry => entry.items)
    .reduce((quantity, item) => quantity + Math.max(0, item.quantity || 0), 0), 0);
  let remainingLimit = Math.max(0, 5 - alreadyTransferred);
  if (remainingLimit <= 0) return orders;

  const stockByVariant = new Map<string, number>();
  orders.filter(order => order.orderStatus !== 'cancelled').forEach(order => (order.officialOrderBatchEntries || []).forEach(entry => {
    entry.items.forEach(item => {
      if (!isTarget(entry.artist, entry.campaign, item.title, item.selectedMember)) return;
      const key = getOrderVariantInventoryKey(entry.artist, entry.campaign, item.productId, item.selectedMember);
      stockByVariant.set(key, (stockByVariant.get(key) || 0) + (item.extraQuantity || 0));
    });
  }));
  stockByVariant.forEach((quantity, key) => stockByVariant.set(key, Math.max(0, quantity)));
  if (![...stockByVariant.values()].some(quantity => quantity > 0)) return orders;

  const now = new Date().toISOString();
  return [...orders].sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)).map(order => {
    if (remainingLimit <= 0 || order.orderStatus === 'cancelled' || (order.cancellationStatus && order.cancellationStatus !== 'none')) return order;
    const transferByVariant = new Map<string, { productId: string; title: string; selectedMember?: string; quantity: number; artist: string; campaign: string }>();
    let itemChanged = false;
    const items = order.items.map(item => {
      const artist = item.artist || '其他團體';
      const campaign = item.campaign || order.campaign || 'Official_Campaign';
      if (!isTarget(artist, campaign, item.title, item.selectedMember)) return item;
      const key = getOrderVariantInventoryKey(artist, campaign, item.productId, item.selectedMember);
      const available = stockByVariant.get(key) || 0;
      if (available <= 0 || remainingLimit <= 0) return item;
      const campaignStatus = getOrderCampaignStatus(order, artist, campaign);
      const legacyOrdered = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official', 'international_transit', 'domestic_sorting', 'shipped'].includes(campaignStatus);
      const previouslyOrdered = typeof item.orderedQuantity === 'number'
        ? Math.max(0, Math.min(item.quantity, item.orderedQuantity))
        : legacyOrdered ? item.quantity : 0;
      const assigned = Math.min(Math.max(0, item.quantity - previouslyOrdered), available, remainingLimit);
      if (assigned <= 0) return item;
      stockByVariant.set(key, available - assigned);
      remainingLimit -= assigned;
      itemChanged = true;
      const existing = transferByVariant.get(key) || { productId: item.productId, title: item.title, selectedMember: item.selectedMember, quantity: 0, artist, campaign };
      existing.quantity += assigned;
      transferByVariant.set(key, existing);
      return { ...item, orderedQuantity: previouslyOrdered + assigned };
    });
    if (!itemChanged) return order;
    let updated: Order = {
      ...order,
      items,
      officialOrderBatchEntries: [...(order.officialOrderBatchEntries || []), ...Array.from(transferByVariant.values()).reduce<NonNullable<Order['officialOrderBatchEntries']>>((entries, transfer) => {
        const existingEntry = entries.find(entry => entry.artist === transfer.artist && entry.campaign === transfer.campaign);
        const transferItem = { productId: transfer.productId, title: transfer.title, selectedMember: transfer.selectedMember, quantity: transfer.quantity, extraQuantity: -transfer.quantity };
        if (existingEntry) existingEntry.items.push(transferItem);
        else entries.push({ batchId: TWICE_11TH_MINA_REPAIR_BATCH_ID, artist: transfer.artist, campaign: transfer.campaign, createdAt: now, items: [transferItem] });
        return entries;
      }, [])],
    };
    groupOrderItemsByCampaign(items, order.campaign).forEach(group => {
      if (group.items.every(item => (item.orderedQuantity || 0) >= item.quantity)
        && ['order_created', 'pending_payment', 'payment_verifying', 'paid_verifying', 'confirmed', 'procuring'].includes(getOrderCampaignStatus(updated, group.artist, group.campaign))) {
        updated = withCampaignStatus(updated, group.artist, group.campaign, 'ordered');
      }
    });
    return normalizeOrderPaymentStatus(updated);
  });
};
const isNewOrderConfirmed = (previous: Order, next: Order) =>
  next.orderStatus === 'payment_verifying'
  && (previous.orderStatus === 'order_created' || previous.orderStatus === 'pending_payment' || previous.orderStatus === 'paid_verifying');

// Product IDs include the creation timestamp and, for products created together,
// a numeric position suffix. Compare them naturally so suffixes 1, 2, ... 10
// stay in their original creation order instead of lexicographic order.
const productCreationOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const sortProductsByCreationOrder = (items: Product[]) =>
  [...items].sort((a, b) => productCreationOrder.compare(a.id, b.id));

const keepRelevantBatchRecords = (existing: ShippingBatch[], _products: Product[], _orders: Order[]) => {
  const canonicalCampaignByTopic = new Map<string, string>();
  const addCanonicalCampaign = (artist: string, campaign: string, prefer = false) => {
    const name = campaign.trim();
    if (!name) return;
    const key = getBatchTopicKey(artist, name);
    const previous = canonicalCampaignByTopic.get(key);
    const hasNoSecondPaymentSuffix = /(?:（免二補）|\(免二補\))\s*$/i.test(name);
    const previousHasNoSecondPaymentSuffix = previous ? /(?:（免二補）|\(免二補\))\s*$/i.test(previous) : false;
    if (!previous || (prefer && hasNoSecondPaymentSuffix && !previousHasNoSecondPaymentSuffix) || (!prefer && !canonicalCampaignByTopic.has(key))) {
      canonicalCampaignByTopic.set(key, name);
    }
  };
  // Current product group names are authoritative. Orders provide a fallback
  // for historical topics whose products have already been removed.
  _products.forEach(product => addCanonicalCampaign(product.artist, product.campaign, true));
  _orders.forEach(order => groupOrderItemsByCampaign(order.items || [], order.campaign).forEach(group =>
    addCanonicalCampaign(group.artist, group.campaign)
  ));

  const mostRecentByTopic = new Map<string, ShippingBatch>();
  existing.forEach(batch => {
    const storedCampaign = (batch.campaign || '').trim();
    if (!storedCampaign) return;
    const key = getBatchTopicKey(batch.artist, storedCampaign);
    const campaign = canonicalCampaignByTopic.get(key) || storedCampaign;
    const previous = mostRecentByTopic.get(key);
    if (!previous || (Date.parse(batch.lastUpdated) || 0) >= (Date.parse(previous.lastUpdated) || 0)) {
      mostRecentByTopic.set(key, {
        ...batch,
        campaign,
        title: campaign,
      });
    }
  });
  return [...mostRecentByTopic.values()];
};

export default function App() {
  // Navigation State
  const [currentPage, setCurrentPage] = useState<ActivePage>(() => {
    const savedPage = sessionStorage.getItem('jyp_select_current_page') as ActivePage | null;
    const validPages: ActivePage[] = ['home', 'products', 'order-status', 'shipping', 'admin', 'add-product', 'login', 'contact'];
    return savedPage && validPages.includes(savedPage) ? savedPage : 'home';
  });

  // Persistence State
  const [products, setProducts] = useState<Product[]>(() => {
    const saved = localStorage.getItem('jyp_select_products');
    return sortProductsByCreationOrder(saved ? JSON.parse(saved) : INITIAL_PRODUCTS);
  });

  const [orders, setOrders] = useState<Order[]>(() => {
    const saved = localStorage.getItem('jyp_select_orders');
    return saved ? JSON.parse(saved) : INITIAL_ORDERS;
  });
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);

  const [batches, setBatches] = useState<ShippingBatch[]>(() => {
    const saved = localStorage.getItem('jyp_select_batches');
    return saved ? JSON.parse(saved) : INITIAL_SHIPPING_BATCHES;
  });
  const batchSyncReady = useRef(false);
  const lastSharedBatchSignature = useRef('');
  const pendingDeletedBatchIds = useRef(new Set<string>());
  const pendingDeletedBatchTopicKeys = useRef(new Set<string>());

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    const saved = localStorage.getItem('jyp_select_cart');
    if (!saved) return [];
    const savedItems = JSON.parse(saved) as CartItem[];
    // Older cart entries may not have persisted the member that the selector
    // displayed by default. Keep that displayed choice when restoring the cart.
    return savedItems.map(item => ({
      ...item,
      selectedMember: item.product.is_random_item ? undefined : item.selectedMember || item.product.memberOptions?.[0] || undefined,
    }));
  });

  const [currentUser, setCurrentUser] = useState<UserProfile>(() => {
    return { ...MOCK_USERS.fan, name: '訪客', email: '尚未登入', isLoggedIn: false };
  });
  const sharedBatchesRef = useRef(batches);
  const sharedProductsRef = useRef(products);
  const sharedOrdersRef = useRef(orders);
  const minaRepairSaveInFlight = useRef(false);
  sharedBatchesRef.current = batches;
  sharedProductsRef.current = products;
  sharedOrdersRef.current = orders;
  const productsWithPopularity = useMemo(() => {
    const topSellingIds = getTopSellingProductIds(products.filter(isProductAvailable), orders);
    return products.map(product => ({ ...product, isTopSelling: topSellingIds.has(product.id) }));
  }, [products, orders]);
  const [inquiryNotificationCounts, setInquiryNotificationCounts] = useState({ member: 0, admin: 0, adminTotal: 0, raffleWinnerUnread: 0 });
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [passwordRecoveryError, setPasswordRecoveryError] = useState('');
  const [, setDateCheck] = useState(0);

  useEffect(() => {
    sessionStorage.setItem('jyp_select_current_page', currentPage);
  }, [currentPage]);

  const refreshInquiryNotificationCounts = async () => {
    if (!currentUser.isLoggedIn) {
      setInquiryNotificationCounts({ member: 0, admin: 0, adminTotal: 0, raffleWinnerUnread: 0 });
      return;
    }
    const [{ data, error }, raffleResult] = await Promise.all([
      supabase.rpc('get_contact_inquiry_notification_counts'),
      supabase.from('raffle_winner_notifications').select('id', { count: 'exact', head: true }).eq('user_id', currentUser.id).is('read_at', null),
    ]);
    if (error) return;
    const row = Array.isArray(data) ? data[0] : data;
    setInquiryNotificationCounts({
      member: Number(row?.member_unread_count || 0),
      admin: Number(row?.admin_unread_count || 0),
      adminTotal: Number(row?.admin_total_count || 0),
      raffleWinnerUnread: raffleResult.error ? 0 : Number(raffleResult.count || 0),
    });
  };

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (!currentUser.isLoggedIn) {
        if (active) setInquiryNotificationCounts({ member: 0, admin: 0, adminTotal: 0, raffleWinnerUnread: 0 });
        return;
      }
      const [{ data, error }, raffleResult] = await Promise.all([
        supabase.rpc('get_contact_inquiry_notification_counts'),
        supabase.from('raffle_winner_notifications').select('id', { count: 'exact', head: true }).eq('user_id', currentUser.id).is('read_at', null),
      ]);
      if (!active || error) return;
      const row = Array.isArray(data) ? data[0] : data;
      setInquiryNotificationCounts({
        member: Number(row?.member_unread_count || 0),
        admin: Number(row?.admin_unread_count || 0),
        adminTotal: Number(row?.admin_total_count || 0),
        raffleWinnerUnread: raffleResult.error ? 0 : Number(raffleResult.count || 0),
      });
    };
    void refresh();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 120_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [currentUser.email, currentUser.isLoggedIn, currentUser.role]);

  useEffect(() => {
    const timer = window.setInterval(() => setDateCheck(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const queryParams = new URLSearchParams(window.location.search);
    const recoveryRedirect = /(?:[?#&])type=recovery(?:[&#]|$)/i.test(window.location.href);
    const authErrorCode = hashParams.get('error_code') || queryParams.get('error_code') || '';
    const authError = hashParams.get('error') || queryParams.get('error') || '';
    const authErrorDescription = hashParams.get('error_description') || queryParams.get('error_description') || '';
    const isExpiredRecoveryLink = authErrorCode === 'otp_expired'
      || (authError === 'access_denied' && /email\+link|email link|expired|invalid/i.test(authErrorDescription));

    if (recoveryRedirect) {
      setCurrentPage('login');
      void supabase.auth.getSession().then(({ data }) => {
        if (isMounted && data.session) setIsPasswordRecovery(true);
      });
    }

    if (isExpiredRecoveryLink) {
      setCurrentPage('login');
      setIsPasswordRecovery(false);
      setPasswordRecoveryError('這封密碼重設連結已過期或已使用。請在下方輸入信箱，點「忘記密碼」重新寄送，再使用最新一封信中的連結。');
      window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || (recoveryRedirect && event === 'INITIAL_SESSION' && session)) {
        setIsPasswordRecovery(true);
        setCurrentPage('login');
      }
      const email = session?.user.email;
      if (!email) {
        setCurrentUser({ ...MOCK_USERS.fan, name: '訪客', email: '尚未登入', isLoggedIn: false });
        return;
      }
      const role = ADMIN_EMAILS.includes(email.toLowerCase()) ? 'admin' : 'fan';
      const base = role === 'admin' ? MOCK_USERS.admin : MOCK_USERS.fan;
      const metadata = session.user.user_metadata || {};
      setCurrentUser({
        ...base,
        id: session.user.id,
        email,
        name: metadata.full_name || email.split('@')[0],
        phone: metadata.phone || '',
        socialNickname: metadata.social_nickname || '',
        avatarUrl: metadata.avatar_url || base.avatarUrl,
        role,
        isLoggedIn: true,
      });
    });
    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Modals & Search Queries
  const [selectedProductForModal, setSelectedProductForModal] = useState<Product | null>(null);
  const [productsToEdit, setProductsToEdit] = useState<Product[] | null>(null);
  const [orderSearchQuery, setOrderSearchQuery] = useState<string>('');
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);

  // Sync to local storage
  useEffect(() => {
    localStorage.setItem('jyp_select_products', JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    const loadProducts = async () => {
      const { data, error } = await supabase.from('products').select('id,data,unpublish_at,archived,deduct_shipping_to_second_payment');
      if (error || !data) return;
      setProducts(sortProductsByCreationOrder(data.map(row => ({ ...row.data, id: row.id, unpublishAt: row.unpublish_at, archived: row.archived, deductShippingToSecondPayment: row.deduct_shipping_to_second_payment ?? row.data.deductShippingToSecondPayment ?? false }) as Product)));
    };
    void loadProducts();
    let reloadTimer: number | undefined;
    const channel = supabase.channel('product-catalog-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        window.clearTimeout(reloadTimer);
        reloadTimer = window.setTimeout(() => { void loadProducts(); }, 500);
      })
      .subscribe();
    return () => {
      window.clearTimeout(reloadTimer);
      void supabase.removeChannel(channel);
    };
  }, []);

  // Cart items are persisted in the browser; refresh their product snapshot from the current catalog.
  useEffect(() => {
    if (!products.length || !cartItems.length) return;
    const productsById = new Map(products.map(product => [product.id, product]));
    setCartItems(previous => {
      let changed = false;
      const refreshed = previous.flatMap(item => {
        const latestProduct = productsById.get(item.product.id);
        if (latestProduct && !isProductAvailable(latestProduct)) {
          changed = true;
          return [];
        }
        if (!latestProduct || latestProduct === item.product) return [item];
        changed = true;
        return [{
          ...item,
          product: {
            ...latestProduct,
            stockRemaining: item.product.stockRemaining,
            memberStockRemaining: item.product.memberStockRemaining,
          },
        }];
      });
      return changed ? refreshed : previous;
    });
  }, [products, cartItems.length]);

  // Create logistics controllers only for topics that have at least one live
  // order. Product-only topics can be removed without being recreated here.
  useEffect(() => {
    const orderedTopics = new Map<string, { artist: string; campaign: string; statuses: OrderStatus[] }>();
    orders.filter(order => order.orderStatus !== 'cancelled').forEach(order => {
      groupOrderItemsByCampaign(order.items || [], order.campaign).forEach(group => {
        if (!group.campaign) return;
        const key = `${group.artist.trim().toLowerCase()}::${group.campaign.trim().toLowerCase()}`;
        const topic = orderedTopics.get(key) || { artist: group.artist.trim(), campaign: group.campaign.trim(), statuses: [] };
        topic.statuses.push(getOrderCampaignStatus(order, group.artist, group.campaign, batches));
        orderedTopics.set(key, topic);
      });
    });
    if (!orderedTopics.size) return;

    setBatches(existing => {
      const relevantBatches = keepRelevantBatchRecords(existing, products, orders);
      const missingTopics = Array.from(orderedTopics.entries()).filter(([, topic]) =>
        !relevantBatches.some(batch => {
          const sameCampaign = normalizeBatchTopicName(batch.campaign || '') === normalizeBatchTopicName(topic.campaign);
          return sameCampaign && batch.artist.trim().toLowerCase() === topic.artist.toLowerCase();
        })
      );
      if (!missingTopics.length && relevantBatches.length === existing.length && relevantBatches.every((batch, index) => batch === existing[index])) return existing;
      const now = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const newBatches: ShippingBatch[] = missingTopics.map(([key, topic]) => {
        const slug = `${topic.artist}-${topic.campaign}`.normalize('NFKD').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toUpperCase();
        // If a batch record was missing, reflect the least advanced live order
        // so the controller cannot accidentally move an order backwards.
        const flow: OrderStatus[] = ['order_created', 'payment_verifying', 'ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed'];
        const legacyStatusMap: Partial<Record<OrderStatus, OrderStatus>> = {
          pending_payment: 'order_created',
          paid_verifying: 'payment_verifying',
          confirmed: 'payment_verifying',
          procuring: 'payment_verifying',
          purchased_official: 'ordered',
          international_transit: 'flight_transit',
          domestic_sorting: 'taiwan_customs_sorting',
          shipped: 'shipment_completed',
          completed: 'shipment_completed',
        };
        const statusCode = topic.statuses
          .map(status => flow.indexOf(legacyStatusMap[status] || status))
          .filter(index => index >= 0)
          .sort((a, b) => a - b)
          .map(index => flow[index])[0] || 'order_created';
        return {
          id: `topic-${encodeURIComponent(key)}`,
          batchCode: `TOPIC-${slug}`,
          title: topic.campaign.trim(),
          artist: topic.artist,
          campaign: topic.campaign,
          statusText: statusCode === 'order_created' ? '目前開放跟團，等待團務物流更新' : '已依現有訂單物流進度同步',
          statusCode,
          totalParcels: 0,
          shippedParcels: 0,
          estimatedArrival: '待更新',
          lastUpdated: now,
          events: [],
        };
      });
      return [...relevantBatches, ...newBatches];
    });
  }, [products, orders, batches]);

  // Shared batch state is stored in Supabase so every admin and customer sees
  // the same logistics progress instead of each browser's stale local copy.
  useEffect(() => {
    let active = true;
    let reloadTimer: number | undefined;
    const isAdmin = currentUser.isLoggedIn && ADMIN_EMAILS.includes(currentUser.email.toLowerCase());
    const loadSharedBatches = async () => {
      const { data, error } = await supabase.from('shipping_batches').select('data').eq('id', 'global').maybeSingle();
      if (!active || error) return;
      if (Array.isArray(data?.data)) {
        const originalBatches = data.data as ShippingBatch[];
        const sharedBatches = originalBatches.map(batch => {
          if (batch.statusCode !== 'procuring' && batch.statusCode !== 'confirmed') return batch;
          return { ...batch, statusCode: 'payment_verifying' as OrderStatus, statusText: '款項已完成核對' };
        });
        lastSharedBatchSignature.current = JSON.stringify(originalBatches);
        batchSyncReady.current = true;
        setBatches(keepRelevantBatchRecords(sharedBatches, sharedProductsRef.current, sharedOrdersRef.current));
        return;
      }
      if (!isAdmin) return;
      const cleanedLocalBatches = keepRelevantBatchRecords(sharedBatchesRef.current, sharedProductsRef.current, sharedOrdersRef.current);
      lastSharedBatchSignature.current = '';
      batchSyncReady.current = true;
      setBatches(cleanedLocalBatches);
    };

    const refreshSharedBatches = () => {
      if (document.visibilityState === 'visible') void loadSharedBatches();
    };

    void loadSharedBatches();
    const syncInterval = window.setInterval(refreshSharedBatches, 12_000);
    const channel = supabase.channel('shared-shipping-batches')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shipping_batches', filter: 'id=eq.global' }, () => {
        window.clearTimeout(reloadTimer);
        reloadTimer = window.setTimeout(() => { void loadSharedBatches(); }, 250);
      })
      .subscribe();
    const refreshOnFocus = refreshSharedBatches;
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);
    return () => {
      active = false;
      window.clearInterval(syncInterval);
      window.clearTimeout(reloadTimer);
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
      void supabase.removeChannel(channel);
    };
  }, [currentUser.email, currentUser.isLoggedIn]);

  useEffect(() => {
    if (!batchSyncReady.current || !currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase())) return;
    let active = true;
    const persistMergedBatches = async () => {
      const { data, error } = await supabase.from('shipping_batches').select('data').eq('id', 'global').maybeSingle();
      if (!active || error) return;
      const deletedIds = pendingDeletedBatchIds.current;
      const deletedTopicKeys = pendingDeletedBatchTopicKeys.current;
      const isPendingDeleted = (batch: ShippingBatch) => deletedIds.has(batch.id) || deletedTopicKeys.has(getBatchTopicKey(batch.artist, batch.campaign));
      const remoteBatches = Array.isArray(data?.data) ? data.data as ShippingBatch[] : [];
      const localBatches = batches.filter(batch => !isPendingDeleted(batch));
      const merged = keepRelevantBatchRecords(
        [...remoteBatches.filter(batch => !isPendingDeleted(batch)), ...localBatches],
        sharedProductsRef.current,
        sharedOrdersRef.current,
      );
      const mergedSignature = JSON.stringify(merged);
      if (mergedSignature !== JSON.stringify(batches)) {
        setBatches(merged);
        return;
      }
      if (mergedSignature === JSON.stringify(remoteBatches)) {
        lastSharedBatchSignature.current = mergedSignature;
        deletedIds.clear();
        deletedTopicKeys.clear();
        return;
      }
      const { error: saveError } = await supabase.from('shipping_batches').upsert({ id: 'global', data: merged, updated_at: new Date().toISOString() });
      if (!active || saveError) return;
      lastSharedBatchSignature.current = mergedSignature;
      deletedIds.clear();
      deletedTopicKeys.clear();
    };
    const currentSignature = JSON.stringify(batches);
    if (currentSignature !== lastSharedBatchSignature.current) void persistMergedBatches();
    return () => { active = false; };
  }, [batches, currentUser.email, currentUser.isLoggedIn]);

  useEffect(() => {
    localStorage.setItem('jyp_select_orders', JSON.stringify(orders));
  }, [orders]);

  useEffect(() => {
    if (!currentUser.isLoggedIn || !currentUser.email || currentUser.email === '尚未登入') {
      setWalletTransactions([]);
      return;
    }
    let active = true;
    const email = currentUser.email.toLowerCase();
    const isAdmin = currentUser.role === 'admin';

    const mapOrderRows = (rows: { data: Order; cancellation_status: Order['cancellationStatus'] }[]) =>
      rows.map(row => {
        const legacyToAccountCheck = (status: OrderStatus): OrderStatus =>
          status === 'procuring' || status === 'confirmed' ? 'payment_verifying' : status;
        const campaignStatuses = row.data.campaignStatuses
          ? Object.fromEntries(Object.entries(row.data.campaignStatuses).map(([key, status]) => [key, legacyToAccountCheck(status)]))
          : undefined;
        return normalizeOrderPaymentStatus({
          ...row.data,
          orderStatus: legacyToAccountCheck(row.data.orderStatus),
          ...(campaignStatuses ? { campaignStatuses } : {}),
          cancellationStatus: row.cancellation_status && row.cancellation_status !== 'none' ? row.cancellation_status : row.data.cancellationStatus || 'none',
        });
      });
    const loadCloudOrders = async () => {
      let query = supabase.from('orders').select('id,data,cancellation_status,updated_at').order('created_at', { ascending: false });
      if (!isAdmin) query = query.eq('owner_email', email);
      const { data, error } = await query;
      if (!error && data && active) {
        const rows = data as { id: string; data: Order; cancellation_status: Order['cancellationStatus']; updated_at: string | null }[];
        if (isAdmin && minaRepairSaveInFlight.current) return;
        const cloudOrders = mapOrderRows(rows);
        // Correct only the confirmed five-unit TWICE 11th Mina discrepancy.
        const reconciledOrders = isAdmin
          ? reconcileTwice11thMinaSurplus(cloudOrders)
          : cloudOrders;
        const repairOrders = reconciledOrders.filter((order, index) =>
          JSON.stringify(order) !== JSON.stringify(rows[index].data)
          && (order.officialOrderBatchEntries || []).some(entry => entry.batchId === TWICE_11TH_MINA_REPAIR_BATCH_ID),
        );
        if (isAdmin && repairOrders.length) {
          minaRepairSaveInFlight.current = true;
          void (async () => {
            let savedAll = true;
            try {
              for (const order of repairOrders) {
                const row = rows.find(candidate => candidate.id === order.id);
                if (!row) continue;
                const update = supabase.from('orders').update({ data: order, cancellation_status: order.cancellationStatus || 'none', updated_at: new Date().toISOString() }).eq('id', order.id);
                const result = row.updated_at
                  ? await update.eq('updated_at', row.updated_at).select('id')
                  : await update.is('updated_at', null).select('id');
                if (result.error) {
                  console.error('[Mina surplus correction] Could not save order', order.id, result.error);
                  savedAll = false;
                  break;
                }
                if (!result.data?.length) {
                  console.info('[Mina surplus correction] Order changed elsewhere; will recalculate from latest data.', order.id);
                  savedAll = false;
                  break;
                }
              }
              if (savedAll) setOrders(reconciledOrders);
            } finally {
              minaRepairSaveInFlight.current = false;
              if (!savedAll) window.setTimeout(() => { void loadCloudOrders(); }, 1000);
            }
          })();
        } else setOrders(reconciledOrders);
      }
    };
    const loadWallet = async () => {
      let query = supabase.from('wallet_transactions').select('id,owner_email,order_id,amount,transaction_type,description,created_at').order('created_at', { ascending: false });
      if (!isAdmin) query = query.eq('owner_email', email);
      const { data, error } = await query;
      if (!error && data && active) {
        setWalletTransactions(data.map(row => ({
          id: row.id,
          ownerEmail: row.owner_email,
          orderId: row.order_id || undefined,
          amount: row.amount,
          transactionType: row.transaction_type,
          description: row.description,
          createdAt: row.created_at,
        })));
      }
    };

    // Cloud orders are authoritative. Never re-upload browser-local copies:
    // that would resurrect orders after an admin clears them from the database.
    void Promise.all([loadCloudOrders(), loadWallet()]);
    let ordersReloadTimer: number | undefined;
    let walletReloadTimer: number | undefined;
    const refreshOrdersWhenActive = () => {
      if (document.visibilityState === 'visible') void loadCloudOrders();
    };
    const ordersRefreshInterval = isAdmin ? window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadCloudOrders();
    }, 60_000) : undefined;
    window.addEventListener('focus', refreshOrdersWhenActive);
    document.addEventListener('visibilitychange', refreshOrdersWhenActive);
    const channel = supabase.channel(`member-orders-wallet-${email}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', ...(!isAdmin ? { filter: `owner_email=eq.${email}` } : {}) }, () => {
        window.clearTimeout(ordersReloadTimer);
        ordersReloadTimer = window.setTimeout(() => { void loadCloudOrders(); }, 500);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallet_transactions', ...(!isAdmin ? { filter: `owner_email=eq.${email}` } : {}) }, () => {
        window.clearTimeout(walletReloadTimer);
        walletReloadTimer = window.setTimeout(() => { void loadWallet(); }, 500);
      })
      .subscribe();
    return () => {
      active = false;
      window.clearTimeout(ordersReloadTimer);
      window.clearTimeout(walletReloadTimer);
      if (ordersRefreshInterval !== undefined) window.clearInterval(ordersRefreshInterval);
      window.removeEventListener('focus', refreshOrdersWhenActive);
      document.removeEventListener('visibilitychange', refreshOrdersWhenActive);
      void supabase.removeChannel(channel);
    };
  }, [currentUser.email, currentUser.isLoggedIn, currentUser.role]);

  useEffect(() => {
    localStorage.setItem('jyp_select_batches', JSON.stringify(batches));
  }, [batches]);

  useEffect(() => {
    localStorage.setItem('jyp_select_cart', JSON.stringify(cartItems));
  }, [cartItems]);

  useEffect(() => {
    if (currentUser.isLoggedIn) localStorage.setItem('jyp_select_user', JSON.stringify(currentUser));
    else localStorage.removeItem('jyp_select_user');
  }, [currentUser]);

  // Scroll to top on navigation
  const handleNavigate = (page: ActivePage) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Cart operations
  const handleAddToCart = (product: Product, member: string | undefined, qty: number) => {
    const selectedMember = member || (!product.is_random_item ? product.memberOptions?.[0] : undefined) || undefined;
    setCartItems(prev => {
      const productQuantity = prev.filter(item => item.product.id === product.id).reduce((sum, item) => sum + item.quantity, 0);
      const stockRemaining = product.stockRemaining === undefined ? Infinity : Math.max(0, product.stockRemaining - productQuantity);
      const purchaseRemaining = product.purchaseLimit ? Math.max(0, product.purchaseLimit - productQuantity) : Infinity;
      const memberQuantity = selectedMember
        ? prev.filter(item => item.product.id === product.id && item.selectedMember === selectedMember).reduce((sum, item) => sum + item.quantity, 0)
        : 0;
      const memberLimit = selectedMember ? product.memberStockLimits?.[selectedMember] : undefined;
      const currentMemberRemaining = selectedMember ? product.memberStockRemaining?.[selectedMember] : undefined;
      const memberRemaining = memberLimit === undefined
        ? Infinity
        : Math.max(0, (currentMemberRemaining ?? memberLimit) - memberQuantity);
      const allowedQuantity = Math.min(stockRemaining, purchaseRemaining, memberRemaining);
      const quantityToAdd = Math.min(qty, allowedQuantity);
      if (quantityToAdd < 1) return prev;
      const existingIdx = prev.findIndex(
        item => item.product.id === product.id && item.selectedMember === selectedMember
      );
      if (existingIdx > -1) {
        const updated = [...prev];
        updated[existingIdx].quantity += quantityToAdd;
        return updated;
      }
      return [
        ...prev,
        {
          cartItemId: `${product.id}-${selectedMember || 'default'}-${Date.now()}`,
          product,
          selectedMember,
          quantity: quantityToAdd,
        }
      ];
    });
  };

  const handleInstantBuy = (product: Product, member: string | undefined, qty: number) => {
    handleAddToCart(product, member, qty);
    setIsCartOpen(true);
  };

  const handleUpdateQuantity = (cartItemId: string, delta: number) => {
    setCartItems(prev =>
      prev.map(item => {
        if (item.cartItemId === cartItemId) {
          const productQuantity = prev.filter(cartItem => cartItem.product.id === item.product.id).reduce((sum, cartItem) => sum + cartItem.quantity, 0);
          const stockRemaining = item.product.stockRemaining === undefined ? Infinity : Math.max(0, item.product.stockRemaining - productQuantity);
          const purchaseRemaining = item.product.purchaseLimit ? Math.max(0, item.product.purchaseLimit - productQuantity) : Infinity;
          const memberQuantity = item.selectedMember
            ? prev.filter(cartItem => cartItem.product.id === item.product.id && cartItem.selectedMember === item.selectedMember).reduce((sum, cartItem) => sum + cartItem.quantity, 0)
            : 0;
          const memberLimit = item.selectedMember ? item.product.memberStockLimits?.[item.selectedMember] : undefined;
          const currentMemberRemaining = item.selectedMember ? item.product.memberStockRemaining?.[item.selectedMember] : undefined;
          const memberRemaining = memberLimit === undefined
            ? Infinity
            : Math.max(0, (currentMemberRemaining ?? memberLimit) - memberQuantity);
          const remaining = delta > 0 ? Math.min(stockRemaining, purchaseRemaining, memberRemaining) : Math.abs(delta);
          const newQty = item.quantity + (delta > 0 ? Math.min(delta, remaining) : delta);
          return newQty > 0 ? { ...item, quantity: newQty } : item;
        }
        return item;
      })
    );
  };

  const handleUpdateCartItem = (cartItemId: string, updates: Partial<CartItem>) => {
    setCartItems(prev => prev.map(item => item.cartItemId === cartItemId ? { ...item, ...updates } : item));
  };

  const handleRemoveCartItem = (cartItemId: string) => {
    setCartItems(prev => prev.filter(item => item.cartItemId !== cartItemId));
  };

  const handleClearCart = () => {
    setCartItems([]);
  };

  // Order operations
  const handleCreateOrders = async (newOrders: Order[], walletCreditApplied: number): Promise<Order[] | null> => {
    let { data: { session } } = await supabase.auth.getSession();
    if (!session || session.user.id !== currentUser.id) {
      const { data } = await supabase.auth.refreshSession();
      session = data.session;
    }

    if (!currentUser.isLoggedIn || !session || session.user.id !== currentUser.id) {
      window.alert('登入狀態尚未完成同步，請重新登入後再送出訂單。');
      return null;
    }

    const createOrders = () => supabase.rpc('create_member_orders', {
      p_orders: newOrders,
      p_wallet_apply: walletCreditApplied,
    });
    let result = await createOrders();
    if (result.error?.message.includes('請先登入會員')) {
      const { data } = await supabase.auth.refreshSession();
      if (data.session?.user.id === currentUser.id) result = await createOrders();
    }
    const { data, error } = result;
    if (error || !data) {
      window.alert(error?.message || '訂單建立失敗，請稍後再試。');
      return null;
    }
    const savedOrders = (data as Partial<Order>[]).map((savedOrder, index) => ({ ...newOrders[index], ...savedOrder }));
    setOrders(prev => [...savedOrders, ...prev.filter(order => !savedOrders.some(saved => saved.id === order.id))]);
    setCurrentUser(prev => ({
      ...prev,
      accumulatedOrders: (prev.accumulatedOrders || 0) + savedOrders.length,
    }));
    return savedOrders;
  };

  const handleUpdateOrderBankCode = async (orderId: string, bankLastFive: string) => {
    const { data, error } = await supabase.rpc('submit_order_bank_code', { p_order_id: orderId, p_bank_last_five: bankLastFive });
    if (error) { window.alert(error.message); return; }
    if (data) setOrders(prev => prev.map(order => order.id === orderId ? { ...order, ...(data as Partial<Order>) } : order));
  };

  const handleUpdateOrderStatus = (orderId: string, status: OrderStatus, trackingNumber?: string) => {
    const order = orders.find(item => item.id === orderId);
    if (order) {
      const statusUpdatedOrder = withAllCampaignStatuses({ ...order, trackingNumber: trackingNumber || order.trackingNumber }, status);
      let updated = normalizeOrderPaymentStatus({
        ...statusUpdatedOrder,
      });
      if (['taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed'].includes(status)) {
        const lockedAt = new Date().toISOString();
        updated = { ...updated, bonusCardGroupChoices: Object.fromEntries(Object.entries(updated.bonusCardGroupChoices || {}).map(([groupId, choice]) => [groupId, { ...choice, allocationLockedAt: choice.allocationLockedAt || lockedAt }])) };
      }
      if (isNewOrderConfirmed(order, updated)) updated = allocateExistingExtraStock([updated], orders)[0] || updated;
      setOrders(prev => prev.map(item => item.id === orderId ? updated : item));
      void supabase.from('orders').update({ data: updated, updated_at: new Date().toISOString() }).eq('id', orderId);
    }
  };

  const handleUpdateOrderDetails = async (orderId: string, updates: Partial<Order>): Promise<boolean> => {
    const existing = orders.find(order => order.id === orderId);
    if (!existing) return false;
    let updated = normalizeOrderPaymentStatus(updates.orderStatus && !updates.campaignStatuses
      ? withAllCampaignStatuses({ ...existing, ...updates }, updates.orderStatus)
      : { ...existing, ...updates });
    if (isNewOrderConfirmed(existing, updated)) updated = allocateExistingExtraStock([updated], orders)[0] || updated;
    setOrders(prev => prev.map(order => order.id === orderId ? updated : order));
    const { error } = await supabase.from('orders').update({
      data: updated,
      cancellation_status: updated.cancellationStatus || 'none',
      updated_at: new Date().toISOString(),
    }).eq('id', orderId);
    if (error) { window.alert(`訂單更新失敗：${error.message}`); return false; }
    return true;
  };

  const handleUpdateMemberOrderPreferences = async (orderId: string, notes: string, bonusChoice?: BonusCardChoice, randomChoices: Array<{ itemIndex: number; choice: 'open' | 'sealed'; preferenceOrder: string[]; tryFullSet: boolean }> = [], bonusGroupChoices?: Record<string, BonusCardGroupChoice>): Promise<true | string> => {
    const currentOrder = orders.find(order => order.id === orderId);
    const pobPreference = bonusChoice ? formatBonusCardChoice(bonusChoice) : currentOrder?.bonusCardPreference || currentOrder?.pobPreference || '';
    const { error } = await supabase.rpc('update_member_order_preferences', {
      p_order_id: orderId,
      p_notes: notes,
      p_pob_preference: pobPreference,
      p_bonus_card_mode: bonusChoice?.mode || null,
      p_bonus_card_member_order: bonusChoice?.memberOrder || null,
      p_bonus_card_notes: bonusChoice?.notes || null,
      p_random_preferences: randomChoices,
      p_bonus_card_group_choices: bonusGroupChoices || {},
    });
    if (error) {
      console.error('Member order note update failed', error);
      return [error.message, error.details, error.hint].filter(Boolean).join('；') || '資料庫未能儲存，請稍後重試。';
    }
    setOrders(prev => prev.map(order => order.id === orderId ? {
      ...order,
      notes: notes || undefined,
      pobPreference: pobPreference || undefined,
      ...(bonusChoice ? {
        bonusCardPreference: pobPreference,
        bonusCardMode: bonusChoice.mode,
        bonusCardMemberOrder: bonusChoice.memberOrder,
        bonusCardNotes: bonusChoice.notes || undefined,
      } : {}),
      ...(bonusGroupChoices ? { bonusCardGroupChoices: bonusGroupChoices } : {}),
      items: order.items.map((item, itemIndex) => {
        const choice = randomChoices.find(entry => entry.itemIndex === itemIndex);
        return choice ? { ...item, randomOpenChoice: choice.choice, randomPreferenceOrder: choice.preferenceOrder, randomTryFullSet: choice.tryFullSet } : item;
      }),
    } : order));
    return true;
  };

  const handleShareSellerShippingLinks = async (orderIds: string[], sellerShippingUrl?: string): Promise<{ updated: number; failed: number }> => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase())) return { updated: 0, failed: orderIds.length };
    const targets = orders.filter(order => orderIds.includes(order.id));
    const results = await Promise.all(targets.map(async order => {
      const updated = { ...order, sellerShippingUrl: sellerShippingUrl || undefined };
      const { data, error } = await supabase.from('orders').update({
        data: updated,
        updated_at: new Date().toISOString(),
      }).eq('id', order.id).select('id').maybeSingle();
      return { orderId: order.id, updated, succeeded: !error && Boolean(data?.id) };
    }));
    const successful = results.filter(result => result.succeeded);
    if (successful.length) {
      const updatedById = new Map(successful.map(result => [result.orderId, result.updated]));
      setOrders(prev => prev.map(order => updatedById.get(order.id) || order));
    }
    const failed = orderIds.length - successful.length;
    if (failed) window.alert(`賣貨便連結儲存失敗 ${failed} 筆，請稍後重試。`);
    return { updated: successful.length, failed };
  };

  const handleCancelOrderForNoStock = async (orderId: string, refundAmount?: number): Promise<boolean> => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase())) return false;
    const order = orders.find(item => item.id === orderId);
    if (!order) return false;
    const isUnpaid = isOrderAwaitingPayment(order);
    const refundEligibleAtCancellation = isOrderInPaymentVerification(order);
    const updated: Order = appendBonusEntitlementReversal({
      ...order,
      orderStatus: 'cancelled',
      cancellationStatus: isUnpaid ? 'cancelled_unpaid' : 'awaiting_choice',
      refundEligibleAtCancellation,
      ...(refundEligibleAtCancellation && Number.isFinite(refundAmount) ? { refundAmount } : {}),
      cancellationPreviousOrderStatus: order.orderStatus,
      cancellationReason: isUnpaid
        ? '此訂單在未付款時取消，無需退款或轉購物金。'
        : refundEligibleAtCancellation
          ? '商品未能向官方購得，請選擇轉為購物金或自行聯繫官方帳號退款。'
          : '商品未能向官方購得；此訂單不在匯款核對階段，僅提供轉為購物金。',
      cancelledAt: new Date().toISOString(),
      cancelledBy: currentUser.email,
    }, 'cancelled');
    const { error } = await supabase.from('orders').update({
      data: updated,
      cancellation_status: isUnpaid ? 'none' : updated.cancellationStatus,
      updated_at: new Date().toISOString(),
    }).eq('id', orderId);
    if (error) { window.alert(`取消訂單失敗：${error.message}`); return false; }
    for (const [groupId, choice] of Object.entries(updated.bonusCardGroupChoices || {})) {
      const allocationProduct = products.find(product => product.bonusCardGroups?.some(group => group.id === groupId));
      const bonusGroup = allocationProduct?.bonusCardGroups?.find(group => group.id === groupId);
      const allocation = bonusGroup?.allocation;
      const allocationEntry = allocation && (Object.entries(allocation.buyers) as [string, SavedBonusAllocationBuyer][]).find(([key, buyer]) => key === orderId || buyer.orderId === orderId);
      if (!allocationProduct || !bonusGroup || !allocation || !allocationEntry || allocationEntry[1].invalidatedAt) continue;
      const [allocationKey, buyer] = allocationEntry;
      const released = [...(buyer.received || [])];
      const remaining = { ...allocation.remaining };
      released.forEach(member => { remaining[member] = (remaining[member] || 0) + 1; });
      const invalidatedAt = updated.cancelledAt || new Date().toISOString();
      const invalidatedBuyer = { ...buyer, received: [], invalidatedAt, invalidationReason: 'cancelled' };
      const updatedAllocation = {
        ...allocation,
        buyers: { ...allocation.buyers, [allocationKey]: invalidatedBuyer },
        remaining,
        accounting: allocation.accounting ? { ...allocation.accounting, invalidated: allocation.accounting.invalidated + (buyer.entitledQuota ?? buyer.quota) } : undefined,
      };
      const saved = await handleUpdateProduct({ ...allocationProduct, bonusCardGroups: allocationProduct.bonusCardGroups?.map(group => group.id === groupId ? { ...group, allocation: updatedAllocation, updatedAt: invalidatedAt } : group) });
      if (!saved) window.alert(`訂單已取消，但「${choice.groupName || '特典組'}」庫存釋回未同步；請重新執行分配。`);
    }
    setOrders(prev => prev.map(item => item.id === orderId ? updated : item));
    return true;
  };

  const handleCancelOrderItemToWallet = async (
    orderId: string,
    itemIndex: number,
    item: Order['items'][number],
    requestId: string,
  ): Promise<{ order: Order; walletCreditAmount: number } | null> => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase())) return null;
    const { data, error } = await supabase.rpc('admin_cancel_order_item_to_wallet', {
      p_order_id: orderId,
      p_item_index: itemIndex,
      p_expected_item: item,
      p_request_id: requestId,
    });
    if (error) {
      window.alert(`取消品項失敗：${error.message}`);
      return null;
    }
    const result = data as { order_data?: Order; wallet_credit_amount?: number } | null;
    if (!result?.order_data) {
      window.alert('取消品項失敗：伺服器沒有回傳更新後的訂單。');
      return null;
    }
    let updatedOrder = normalizeOrderPaymentStatus(result.order_data);
    const previousOrder = orders.find(order => order.id === orderId);
    if (previousOrder) {
      updatedOrder = { ...previousOrder, ...updatedOrder };
      const campaignScopes = new Map<string, { artist: string; campaign: string }>();
      [...previousOrder.items, ...updatedOrder.items].forEach(line => campaignScopes.set(`${line.artist}::${line.campaign}`, { artist: line.artist, campaign: line.campaign }));
      const activeGroups = [...campaignScopes.values()].flatMap(scope => getBonusCardGroups(products, scope.artist, scope.campaign).map(group => ({ ...scope, group })));
      const proposedOrders = orders.map(order => order.id === orderId ? updatedOrder : order);
      const recalculation = recalculateBonusEntitlementsAfterItemCancellation(orders, proposedOrders, activeGroups);
      const updatedById = new Map(recalculation.orders.map(order => [order.id, order]));
      const now = new Date().toISOString();

      // Whole-order cancellation releases its allocations. Partial cancellation never
      // changes allocated cards or stock until the administrator confirms a review.
      if (updatedOrder.orderStatus === 'cancelled') {
        for (const { group } of activeGroups) {
          const allocationProduct = products.find(product => product.bonusCardGroups?.some(entry => entry.id === group.id));
          const allocationGroup = allocationProduct?.bonusCardGroups?.find(entry => entry.id === group.id);
          const allocation = allocationGroup?.allocation;
          const allocationEntry = allocation && (Object.entries(allocation.buyers) as [string, SavedBonusAllocationBuyer][]).find(([key, buyer]) => key === orderId || buyer.orderId === orderId);
          if (!allocationProduct || !allocationGroup || !allocation || !allocationEntry || allocationEntry[1].invalidatedAt) continue;
          const [allocationKey, buyer] = allocationEntry;
          const remaining = { ...allocation.remaining };
          (buyer.received || []).forEach(member => { remaining[member] = (remaining[member] || 0) + 1; });
          const updatedAllocation = { ...allocation, buyers: { ...allocation.buyers, [allocationKey]: { ...buyer, received: [], invalidatedAt: now, invalidationReason: 'cancelled' } }, remaining, accounting: allocation.accounting ? { ...allocation.accounting, invalidated: allocation.accounting.invalidated + (buyer.entitledQuota ?? buyer.quota) } : undefined };
          const saved = await handleUpdateProduct({ ...allocationProduct, bonusCardGroups: allocationProduct.bonusCardGroups?.map(entry => entry.id === group.id ? { ...entry, allocation: updatedAllocation, updatedAt: now } : entry) });
          if (!saved) window.alert(`訂單已取消，但「${group.name}」庫存釋回未同步；請檢查此特典組庫存。`);
        }
      }
      const writes = await Promise.all(recalculation.changedOrderIds.map(async changedId => {
        const candidate = updatedById.get(changedId);
        if (!candidate) return { id: changedId, error: null };
        const { error: saveError } = await supabase.from('orders').update({ data: candidate, cancellation_status: candidate.cancellationStatus || 'none', updated_at: now }).eq('id', changedId);
        return { id: changedId, error: saveError };
      }));
      const failed = writes.filter(write => write.error);
      setOrders(recalculation.orders);
      if (failed.length) window.alert(`品項取消已完成，但 ${failed.length} 筆特典累計紀錄未儲存，請重新整理並檢查。`);
      else if (recalculation.pendingReviewOrderIds.length || recalculation.frozenReviewOrderIds.length) window.alert(`累計已重算。${recalculation.pendingReviewOrderIds.length ? `${recalculation.pendingReviewOrderIds.length} 筆已配卡訂單等待你確認差異。` : ''}${recalculation.frozenReviewOrderIds.length ? `${recalculation.frozenReviewOrderIds.length} 筆已凍結訂單標記為人工處理。` : ''}`);
      updatedOrder = updatedById.get(orderId) || updatedOrder;
    } else {
      setOrders(previous => previous.map(order => order.id === orderId ? updatedOrder : order));
    }
    const { data: walletRows, error: walletError } = await supabase
      .from('wallet_transactions')
      .select('id,owner_email,order_id,amount,transaction_type,description,created_at')
      .order('created_at', { ascending: false });
    if (!walletError && walletRows) {
      setWalletTransactions(walletRows.map(row => ({
        id: row.id,
        ownerEmail: row.owner_email,
        orderId: row.order_id || undefined,
        amount: row.amount,
        transactionType: row.transaction_type as WalletTransaction['transactionType'],
        description: row.description,
        createdAt: row.created_at,
      })));
    }
    return { order: updatedOrder, walletCreditAmount: result.wallet_credit_amount || 0 };
  };

  const handleChooseCancelledItemResolution = async (
    orderId: string,
    requestId: string,
    resolution: 'store_credit' | 'refund_contact',
  ): Promise<boolean> => {
    const { error } = await supabase.rpc('choose_cancelled_item_resolution', {
      p_order_id: orderId,
      p_request_id: requestId,
      p_resolution: resolution,
    });
    if (error) {
      window.alert(`處理取消品項失敗：${error.message}`);
      return false;
    }
    await handleRefreshCancellationData();
    return true;
  };

  const handleMarkCancelledItemRefundCompleted = async (orderId: string, requestId: string, refundAmount: number) => {
    const { error } = await supabase.rpc('admin_mark_cancelled_item_refund_completed', {
      p_order_id: orderId,
      p_request_id: requestId,
      p_refund_amount: refundAmount,
    });
    if (error) {
      window.alert(`標記部分退款完成失敗：${error.message}`);
      return false;
    }
    await handleRefreshCancellationData();
    return true;
  };

  const handleRefreshCancellationData = useCallback(async () => {
    const [ordersResult, walletResult] = await Promise.all([
      supabase.from('orders').select('data,cancellation_status').order('created_at', { ascending: false }),
      supabase.from('wallet_transactions').select('id,owner_email,order_id,amount,transaction_type,description,created_at').order('created_at', { ascending: false }),
    ]);
    if (ordersResult.data) {
      setOrders(ordersResult.data.map(row => {
        const order = row.data as Order;
        const normalizeLegacyStatus = (status: OrderStatus): OrderStatus =>
          status === 'procuring' || status === 'confirmed' ? 'payment_verifying' : status;
        const campaignStatuses = order.campaignStatuses
          ? Object.fromEntries(Object.entries(order.campaignStatuses).map(([key, status]) => [key, normalizeLegacyStatus(status)]))
          : undefined;
        return normalizeOrderPaymentStatus({
          ...order,
          orderStatus: normalizeLegacyStatus(order.orderStatus),
          ...(campaignStatuses ? { campaignStatuses } : {}),
          cancellationStatus: row.cancellation_status && row.cancellation_status !== 'none'
            ? row.cancellation_status
            : order.cancellationStatus || 'none',
        });
      }));
    }
    if (walletResult.data) {
      setWalletTransactions(walletResult.data.map(row => ({
        id: row.id,
        ownerEmail: row.owner_email,
        orderId: row.order_id || undefined,
        amount: row.amount,
        transactionType: row.transaction_type as WalletTransaction['transactionType'],
        description: row.description,
        createdAt: row.created_at,
      })));
    }
  }, []);

  const handleCancellationResolution = async (orderId: string, resolution: 'store_credit' | 'refund_contact'): Promise<boolean> => {
    const { error } = await supabase.rpc('choose_order_cancellation_resolution', { p_order_id: orderId, p_resolution: resolution });
    if (error) { window.alert(error.message); return false; }
    await handleRefreshCancellationData();
    return true;
  };

  const handleMarkRefundCompleted = (orderId: string, refundAmount: number) => {
    const order = orders.find(item => item.id === orderId);
    if (!order || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase())) return;
    handleUpdateOrderDetails(orderId, {
      cancellationStatus: 'refund_completed',
      refundAmount,
      refundCompletedAt: new Date().toISOString(),
      cancellationResolvedAt: new Date().toISOString(),
    });
  };

  // Batch Multi-Order Update
  const handleBatchUpdateOrders = (orderIds: string[], updates: Partial<Order>) => {
    const affected = orders.filter(order => orderIds.includes(order.id));
    const updatedById = new Map(affected.map(order => {
      const shipmentStatusValues: OrderStatus[] = ['ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed', 'domestic_shipping', 'shipment_completed', 'completed'];
      const syncShipmentProgress = updates.orderStatus && shipmentStatusValues.includes(updates.orderStatus);
      const items = syncShipmentProgress
        ? order.items.map(item => item.shipmentProgress?.length
          ? { ...item, shipmentProgress: item.shipmentProgress.map(progress => ({ ...progress, statusCode: updates.orderStatus!, updatedAt: new Date().toISOString() })) }
          : item)
        : order.items;
      const combined = { ...order, ...updates, ...(syncShipmentProgress ? { items } : {}) };
      const updated = normalizeOrderPaymentStatus(updates.orderStatus
        ? withAllCampaignStatuses(combined, updates.orderStatus)
        : combined);
      return [order.id, updated] as const;
    }));
    const newlyConfirmed = affected
      .map(order => ({ previous: order, next: updatedById.get(order.id)! }))
      .filter(pair => isNewOrderConfirmed(pair.previous, pair.next))
      .map(pair => pair.next);
    allocateExistingExtraStock(newlyConfirmed, orders).forEach(order => updatedById.set(order.id, order));
    const updatedAffected = affected.map(order => updatedById.get(order.id)!);
    setOrders(prev => prev.map(order => updatedById.get(order.id) || order));
    void Promise.all(updatedAffected.map(updated => supabase.from('orders').update({
      data: updated,
      cancellation_status: updates.cancellationStatus || updated.cancellationStatus || 'none',
      updated_at: new Date().toISOString(),
    }).eq('id', updated.id)));
  };

  // Synchronized Batch & Orders Status Update
  const getStatusTextFromCode = (status: OrderStatus): string => {
    switch (status) {
      case 'order_created': return '官方團務開單，訂單成立中';
      case 'payment_verifying': return '款項已完成核對';
      case 'procuring': return '款項已完成核對';
      case 'ordered': return '韓國官網正式下單成功';
      case 'shipped_kr': return '韓國官方倉庫發貨出庫';
      case 'warehouse': return '抵達韓國集運倉庫裝箱';
      case 'flight_transit': return '國際航班空運飛行在途中';
      case 'taiwan_customs_sorting': return '海關放行，新北理貨中心品檢理貨中';
      case 'taiwan_sorting_completed': return '台灣端理貨完畢，可依訂單安排配送';
      case 'domestic_shipping': return '已開立 7-11 賣貨便二補專屬賣場並陸續寄送中';
      case 'shipment_completed': return '本團已出貨完畢，團務已移至歷史區';
      default: return '團務圓滿完成';
    }
  };

  const handleUpdateBatchStatus = (batchId: string, newStatus: OrderStatus) => {
    const targetBatch = batches.find(b => b.id === batchId);
    if (!targetBatch) return;

    const belongsToBatch = (order: Order) => targetBatch.campaign
      ? order.items.some(item => item.campaign === targetBatch.campaign && item.artist === targetBatch.artist)
        || (order.campaign === targetBatch.campaign && order.items.some(item => item.artist === targetBatch.artist))
        || (!order.items.length && order.campaign === targetBatch.campaign)
      : order.batchCode === targetBatch.batchCode;
    const batchOrders = orders.filter(order => belongsToBatch(order) && order.orderStatus !== 'cancelled');
    if (newStatus === 'shipment_completed' && batchOrders.length === 0) {
      window.alert('這個主題目前沒有有效跟團訂單，不能標記為出貨完畢。');
      return;
    }
    const updateOrderForBatch = (order: Order): Order => {
      if (!belongsToBatch(order) || order.orderStatus === 'cancelled') return order;
      const groups = groupOrderItemsByCampaign(order.items, order.campaign);
      let updated: Order = order;
      if (newStatus === 'shipment_completed') {
        const isTargetCampaign = (artist: string, campaign: string) => targetBatch.campaign
          ? artist === targetBatch.artist && campaign === targetBatch.campaign
          : true;
        updated = {
          ...order,
          items: order.items.map(item => {
            const campaign = item.campaign || order.campaign || 'Official_Campaign';
            if (!isTargetCampaign(item.artist, campaign) || !item.shipmentProgress?.length) return item;
            return { ...item, shipmentProgress: item.shipmentProgress.filter(progress => !isTargetCampaign(progress.artist, progress.campaign)) };
          }),
          officialOrderBatchEntries: (order.officialOrderBatchEntries || []).filter(entry => !isTargetCampaign(entry.artist, entry.campaign)),
          archivedOfficialOrderBatchEntries: [
            ...(order.archivedOfficialOrderBatchEntries || []),
            ...(order.officialOrderBatchEntries || []).filter(entry => isTargetCampaign(entry.artist, entry.campaign)),
          ],
        };
      }
      if (targetBatch.campaign) {
        const matchingGroups = groups.filter(group => group.campaign === targetBatch.campaign && group.artist === targetBatch.artist);
        matchingGroups.forEach(group => {
          updated = withCampaignStatus(updated, group.artist, group.campaign, newStatus);
        });
      } else {
        updated = withAllCampaignStatuses(updated, newStatus);
      }
      if (!groups.length) updated = { ...updated, orderStatus: newStatus };
      return normalizeOrderPaymentStatus(updated);
    };

    const statusText = getStatusTextFromCode(newStatus);
    const newEvent = {
      date: new Date().toISOString().replace('T', ' ').slice(0, 16),
      title: `全團貨態同步推進：${statusText}`,
      description: `團長已更新批次【${targetBatch.batchCode}】狀態，並自動同步推進全團跟團粉絲訂單。`,
      location: '官方團務物流部',
      done: true,
    };

    // 1. Update Batch
    setBatches(prev =>
      prev.map(b => {
        if (b.id !== batchId) return b;
        return {
          ...b,
          statusCode: newStatus,
          isShippingComplete: newStatus === 'shipment_completed',
          statusText,
          lastUpdated: new Date().toISOString(),
          events: [newEvent, ...b.events]
        };
      })
    );

    const updatedById = new Map<string, Order>(batchOrders.map(order => [order.id, updateOrderForBatch(order)] as const));
    const pendingConfirmationStatuses = new Set<OrderStatus>(['order_created', 'pending_payment', 'paid_verifying']);
    const campaignLimitByOrder = new Map<string, Set<string>>();
    batchOrders.forEach(previous => {
      const next = updatedById.get(previous.id)!;
      groupOrderItemsByCampaign(previous.items, previous.campaign).forEach(group => {
        const previousStatus = getOrderCampaignStatus(previous, group.artist, group.campaign, batches);
        const nextStatus = getOrderCampaignStatus(next, group.artist, group.campaign, batches);
        if (nextStatus !== 'payment_verifying' || !pendingConfirmationStatuses.has(previousStatus)) return;
        const campaigns = campaignLimitByOrder.get(previous.id) || new Set<string>();
        campaigns.add(JSON.stringify([group.artist, group.campaign]));
        campaignLimitByOrder.set(previous.id, campaigns);
      });
    });
    const newlyConfirmed = batchOrders.filter(order => campaignLimitByOrder.has(order.id)).map(order => updatedById.get(order.id)!);
    allocateExistingExtraStock(newlyConfirmed, orders, campaignLimitByOrder).forEach(order => updatedById.set(order.id, order));
    const updatedBatchOrders = batchOrders.map(order => updatedById.get(order.id)!);
    setOrders(prev => prev.map(order => updatedById.get(order.id) || order));
    void Promise.all(updatedBatchOrders.map(order => supabase.from('orders').update({ data: order, updated_at: new Date().toISOString() }).eq('id', order.id)));
  };

  const handleAdvanceBatchStatus = (batchId: string) => {
    const targetBatch = batches.find(b => b.id === batchId);
    if (!targetBatch) return;

    const statusFlow: OrderStatus[] = [
      'order_created',
      'payment_verifying',
      'ordered',
      'shipped_kr',
      'warehouse',
      'flight_transit',
      'taiwan_customs_sorting',
      'taiwan_sorting_completed',
      'domestic_shipping',
      'shipment_completed'
    ];

    const currentIdx = statusFlow.indexOf(targetBatch.statusCode as OrderStatus);
    const nextStatus = currentIdx >= 0 && currentIdx < statusFlow.length - 1
      ? statusFlow[currentIdx + 1]
      : currentIdx === statusFlow.length - 1 ? statusFlow[currentIdx] : 'domestic_shipping';

    handleUpdateBatchStatus(batchId, nextStatus);
  };

  const handleMarkBatchShippingComplete = (batchId: string, complete: boolean) => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase())) return;
    handleUpdateBatchStatus(batchId, complete ? 'shipment_completed' : 'domestic_shipping');
  };

  const handleDeleteBatch = (batchId: string) => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase())) return;
    const batch = batches.find(item => item.id === batchId);
    if (!batch || !window.confirm(`確定刪除物流紀錄「${batch.title}」？此操作只刪除批次紀錄，不會刪除訂單。`)) return;
    pendingDeletedBatchIds.current.add(batchId);
    const topicKey = getBatchTopicKey(batch.artist, batch.campaign);
    pendingDeletedBatchTopicKeys.current.add(topicKey);
    setBatches(prev => prev.filter(item => getBatchTopicKey(item.artist, item.campaign) !== topicKey));
  };

  // User Profile Role Switch
  const handleSwitchUserRole = async () => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase())) return;
    const role = currentUser.role === 'admin' ? 'fan' : 'admin';
    setCurrentUser(prev => ({ ...prev, role }));
  };

  // Add Product
  const handleAddProduct = async (newProduct: Product): Promise<boolean> => {
    const { error } = await supabase.from('products').insert({ id: newProduct.id, data: newProduct, unpublish_at: newProduct.unpublishAt || null, archived: false, deduct_shipping_to_second_payment: !!newProduct.deductShippingToSecondPayment });
    if (error) return false;
    setProducts(prev => sortProductsByCreationOrder([newProduct, ...prev]));
    return true;
  };

  const handleUpdateProduct = async (updated: Product): Promise<boolean> => {
    const existing = products.find(product => product.id === updated.id);
    const { data: savedProduct, error } = await supabase.from('products')
      .update({ data: updated, unpublish_at: updated.unpublishAt || null, archived: !!updated.archived, deduct_shipping_to_second_payment: !!updated.deductShippingToSecondPayment })
      .eq('id', updated.id)
      .select('id')
      .maybeSingle();
    if (error || !savedProduct) return false;
    setProducts(prev => prev.map(product => product.id === updated.id ? updated : product));
    if (existing) {
      const shouldRenameCampaign = existing.artist === updated.artist && existing.campaign !== updated.campaign;
      const oldCampaign = existing.campaign;
      const newCampaign = updated.campaign;
      const normalizeItemTitle = (title: string) => title.trim().replace(/^\s*\d+\s*[.、．:：-]\s*/, '').trim().toLocaleLowerCase();
      const oldTitleKey = normalizeItemTitle(existing.title);
      // A few legacy order snapshots no longer carry the current product id.
      // Only fall back to title matching when artist, campaign and normalized
      // title identify this catalog product uniquely.
      const legacyTitleProducts = products.filter(product =>
        product.artist.trim().toLocaleLowerCase() === existing.artist.trim().toLocaleLowerCase() &&
        product.campaign.trim().toLocaleLowerCase() === existing.campaign.trim().toLocaleLowerCase() &&
        normalizeItemTitle(product.title) === oldTitleKey
      );
      const canMatchLegacyTitle = legacyTitleProducts.length === 1 && legacyTitleProducts[0].id === updated.id;
      const isThisProductOrderItem = (item: Order['items'][number]) =>
        item.productId === updated.id || (
          canMatchLegacyTitle &&
          item.artist.trim().toLocaleLowerCase() === existing.artist.trim().toLocaleLowerCase() &&
          (item.campaign || '').trim().toLocaleLowerCase() === existing.campaign.trim().toLocaleLowerCase() &&
          normalizeItemTitle(item.title) === oldTitleKey
        );
      const oldKey = `${existing.artist.trim().toLowerCase()}::${oldCampaign.trim().toLowerCase()}`;
      const newKey = `${updated.artist.trim().toLowerCase()}::${newCampaign.trim().toLowerCase()}`;
      const renameKey = <T extends Record<string, unknown> | undefined>(record: T): T => {
        if (!record || !(oldKey in record)) return record;
        const { [oldKey]: oldValue, ...rest } = record;
        return { ...rest, [newKey]: rest[newKey] ?? oldValue } as T;
      };
      // Read from the database instead of React state: state can be stale or
      // incomplete when an admin edits an old product after a long session.
      const orderRows: { id: string; data: Order }[] = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data: page, error: pageError } = await supabase.from('orders')
          .select('id,data')
          .order('created_at', { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (pageError) {
          window.alert(`商品已更新，但讀取舊訂單失敗：${pageError.message}`);
          return false;
        }
        orderRows.push(...(page || []) as { id: string; data: Order }[]);
        if (!page || page.length < pageSize) break;
      }

      const updatedOrders: { rowId: string; order: Order }[] = [];
      orderRows.forEach(({ id: rowId, data: order }) => {
        if (!order) return;
        let changed = false;
        const items = (order.items || []).map(item => {
          const matchesProduct = isThisProductOrderItem(item);
          const titleMatchesProduct = matchesProduct && item.title !== updated.title;
          const releaseDateMatchesProduct = matchesProduct && item.releaseDateText !== updated.releaseDateText;
          const campaignMatchesProduct = shouldRenameCampaign && item.artist === existing.artist && item.campaign === oldCampaign;
          if (!titleMatchesProduct && !releaseDateMatchesProduct && !campaignMatchesProduct) return item;
          changed = true;
          return {
            ...item,
            ...(titleMatchesProduct ? { title: updated.title } : {}),
            ...(releaseDateMatchesProduct ? { releaseDateText: updated.releaseDateText } : {}),
            ...(campaignMatchesProduct ? { campaign: newCampaign } : {}),
          };
        });
        const cancelledItems = order.cancelledItems?.map(cancelled => {
          const item = cancelled.item;
          const matchesProduct = isThisProductOrderItem(item);
          const titleMatchesProduct = matchesProduct && item.title !== updated.title;
          const releaseDateMatchesProduct = matchesProduct && item.releaseDateText !== updated.releaseDateText;
          const campaignMatchesProduct = shouldRenameCampaign && item.artist === existing.artist && item.campaign === oldCampaign;
          if (!titleMatchesProduct && !releaseDateMatchesProduct && !campaignMatchesProduct) return cancelled;
          changed = true;
          return {
            ...cancelled,
            item: {
              ...item,
              ...(titleMatchesProduct ? { title: updated.title } : {}),
              ...(releaseDateMatchesProduct ? { releaseDateText: updated.releaseDateText } : {}),
              ...(campaignMatchesProduct ? { campaign: newCampaign } : {}),
            },
          };
        });
        const hasMatchingCampaignItems = shouldRenameCampaign && order.items.some(item => item.artist === existing.artist && item.campaign === oldCampaign);
        if (!changed && !hasMatchingCampaignItems) return;
        updatedOrders.push({ rowId, order: {
          ...order,
          ...(shouldRenameCampaign && order.campaign === oldCampaign ? { campaign: newCampaign } : {}),
          items,
          ...(cancelledItems ? { cancelledItems } : {}),
          ...(shouldRenameCampaign && hasMatchingCampaignItems ? {
            campaignStatuses: renameKey(order.campaignStatuses),
            campaignSecondPaymentAmounts: renameKey(order.campaignSecondPaymentAmounts),
          } : {}),
        }});
      });
      if (updatedOrders.length > 0) {
        const syncResults = await Promise.all(updatedOrders.map(({ rowId, order }) =>
          supabase.from('orders')
            .update({ data: order, updated_at: new Date().toISOString() })
            .eq('id', rowId)
            .select('id')
            .maybeSingle()
        ));
        const successfulRows = new Set(updatedOrders.filter((entry, index) =>
          !syncResults[index].error && syncResults[index].data?.id === entry.rowId
        ).map(entry => entry.rowId));
        if (successfulRows.size > 0) {
          const savedOrders = new Map(updatedOrders.filter(entry => successfulRows.has(entry.rowId)).map(entry => [entry.rowId, entry.order]));
          setOrders(prev => prev.map(order => savedOrders.get(order.id) || order));
        }
        if (successfulRows.size !== updatedOrders.length) {
          const failure = syncResults.find((result, index) => !result.error && !result.data && !successfulRows.has(updatedOrders[index].rowId));
          window.alert(`商品已更新，但 ${updatedOrders.length - successfulRows.size} 筆舊訂單沒有成功寫入${failure?.error ? `：${failure.error.message}` : '，請重新儲存或聯絡管理員'}。`);
          return false;
        }
      }
      if (shouldRenameCampaign) {
        const oldCampaignKey = normalizeBatchTopicName(oldCampaign);
        setBatches(prev => keepRelevantBatchRecords(prev.map(batch => {
          if (batch.artist.trim().toLowerCase() !== existing.artist.trim().toLowerCase()
            || normalizeBatchTopicName(batch.campaign || '') !== oldCampaignKey) return batch;
          return {
            ...batch,
            campaign: newCampaign.trim(),
            title: newCampaign.trim(),
          };
        }), products.map(product => product.id === updated.id ? updated : product), orders));
      }
    }
    return true;
  };

  const handleArchiveProducts = async (productIds: string[]): Promise<boolean> => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase()) || productIds.length === 0) return false;
    const { error } = await supabase.from('products').update({ archived: true }).in('id', productIds);
    if (error) { window.alert('下架失敗，請稍後重試。'); return false; }
    const selectedIds = new Set(productIds);
    setProducts(prev => prev.map(product => selectedIds.has(product.id) ? { ...product, archived: true } : product));
    return true;
  };

  const handleReopenProducts = async (productIds: string[]) => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase()) || productIds.length === 0) return;
    const selected = products.filter(product => productIds.includes(product.id));
    if (selected.length !== productIds.length) return;
    const reopened = selected.map(product => ({ ...product, archived: false, unpublishAt: null, status: 'active' as const }));
    const results = await Promise.all(reopened.map(product =>
      supabase.from('products').update({ data: product, unpublish_at: null, archived: false }).eq('id', product.id)
    ));
    if (results.some(({ error }) => error)) { window.alert('重新上架失敗，請稍後重試。'); return; }
    const reopenedById = new Map(reopened.map(product => [product.id, product]));
    setProducts(prev => prev.map(product => reopenedById.get(product.id) || product));
  };

  const handleDeleteOfflineProducts = async (productIds: string[]) => {
    if (!currentUser.isLoggedIn || !ADMIN_EMAILS.includes(currentUser.email.toLowerCase()) || productIds.length === 0) return;
    const selectedIds = new Set(productIds);
    const selectedProducts = products.filter(product => selectedIds.has(product.id));
    if (selectedProducts.length !== productIds.length || selectedProducts.some(isProductAvailable)) return;
    const { error } = await supabase.from('products').delete().in('id', productIds);
    if (error) { window.alert('刪除失敗，請稍後重試。'); return; }
    setProducts(prev => prev.filter(product => !selectedIds.has(product.id)));
  };

  // Dynamic share metadata based on current page
  const getShareInfo = () => {
    switch (currentPage) {
      case 'products':
        return {
          title: '官方藝人周邊目錄與限定跟團專區 | 追星便利店',
          desc: 'TWICE 10週年棒球外套、CANDYBONG ∞ 手燈與最新回歸特典通路專輯熱烈預購中！100% 官方正品直購。',
          image: 'https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?q=80&w=1200&auto=format&fit=crop'
        };
      case 'order-status':
        return {
          title: '會員中心即時對帳與進度查詢 | 追星便利店',
          desc: '輸入手機號碼或訂單編號，即時查驗匯款入帳、提交後五碼與超商物流進度。',
          image: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?q=80&w=1200&auto=format&fit=crop'
        };
      case 'shipping':
        return {
          title: '國際物流進度與批次出貨看板 | 追星便利店',
          desc: '全程公開透明！即時追蹤韓國提單、EMS 航空班機與台灣海關清關放行時間。',
          image: 'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?q=80&w=1200&auto=format&fit=crop'
        };
      case 'admin':
        return {
          title: '追星便利店 團務管理後台工作站',
          desc: '管理目前進行中團務、核對粉絲轉帳後五碼與門市出貨編號。',
          image: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?q=80&w=1200&auto=format&fit=crop'
        };
      case 'contact':
        return {
          title: '聯絡團長客服與常見問題解答 (FAQ) | 追星便利店',
          desc: '提供 LINE 官方帳號、Threads 社群與客服表單，專人協助對帳與門市變更。',
          image: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=1200&auto=format&fit=crop'
        };
      default:
        return {
          title: '追星便利店 | 官方藝人周邊集單所',
          desc: '專為 TWICE 與 K-POP 藝人粉絲打造的專業代購品牌。官方正品直購、榜單計入、批次海關透明追蹤與加厚防撞包裝。',
          image: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?q=80&w=1200&auto=format&fit=crop'
        };
    }
  };

  const shareInfo = getShareInfo();
  const totalCartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const walletBalance = currentUser.isLoggedIn
    ? walletTransactions
        .filter(transaction => transaction.ownerEmail.toLowerCase() === currentUser.email.toLowerCase())
        .reduce((sum, transaction) => sum + transaction.amount, 0)
    : 0;

  return (
    <div className="min-h-screen flex flex-col bg-[#FBFBFB] text-slate-900 font-sans">
      {/* Top Sticky Navigation */}
      <Navbar
        currentPage={currentPage}
        onNavigate={handleNavigate}
        cartCount={totalCartCount}
        onOpenCart={() => setIsCartOpen(true)}
        currentUser={currentUser}
        onSwitchUserRole={handleSwitchUserRole}
        memberInquiryUnreadCount={inquiryNotificationCounts.member + inquiryNotificationCounts.raffleWinnerUnread}
        adminInquiryUnreadCount={inquiryNotificationCounts.admin}
      />

      {/* Main View Router */}
      <main className="flex-1 pb-12">
        <PageErrorBoundary>
        <Suspense fallback={<div role="status" className="mx-auto flex min-h-[50vh] max-w-7xl items-center justify-center px-6 py-16 text-center text-sm font-medium text-slate-500">頁面載入中…</div>}>
        {currentPage === 'home' && (
          <HomePage
            products={productsWithPopularity}
            onNavigate={handleNavigate}
            onSelectProduct={(p) => {
              setSelectedProductForModal(p);
              handleNavigate('products');
            }}
            onSearchOrder={(q) => {
              setOrderSearchQuery(q);
              handleNavigate('order-status');
            }}
          />
        )}

        {currentPage === 'products' && (
          <ProductsPage
            products={productsWithPopularity}
            selectedProduct={selectedProductForModal}
            onSelectProduct={setSelectedProductForModal}
            onAddToCart={handleAddToCart}
            onInstantBuy={handleInstantBuy}
          />
        )}

        {currentPage === 'order-status' && (
          <OrderStatusPage
            orders={orders}
            batches={batches}
            initialSearchQuery={orderSearchQuery}
            onUpdateOrderBankCode={handleUpdateOrderBankCode}
          />
        )}

        {currentPage === 'shipping' && (
          <ShippingPage
            batches={batches}
            onNavigate={handleNavigate}
            isPasswordRecovery={isPasswordRecovery}
            onPasswordRecoveryHandled={() => setIsPasswordRecovery(false)}
            onRaffleWinnerNotificationsRead={() => void refreshInquiryNotificationCounts()}
          />
        )}

        {currentPage === 'admin' && (
          <AdminPage
            products={products}
            orders={orders}
            batches={batches}
            walletTransactions={walletTransactions}
            onNavigate={handleNavigate}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onUpdateOrderDetails={handleUpdateOrderDetails}
            onShareSellerShippingLinks={handleShareSellerShippingLinks}
            onCancelOrder={handleCancelOrderForNoStock}
            onCancelOrderItem={handleCancelOrderItemToWallet}
            onMarkCancelledItemRefundCompleted={handleMarkCancelledItemRefundCompleted}
            onRefreshCancellationData={handleRefreshCancellationData}
            onMarkRefundCompleted={handleMarkRefundCompleted}
            onBatchUpdateOrders={handleBatchUpdateOrders}
            onAdvanceBatchStatus={handleAdvanceBatchStatus}
            onMarkBatchShippingComplete={handleMarkBatchShippingComplete}
            onDeleteBatch={handleDeleteBatch}
            onUpdateBatchStatus={handleUpdateBatchStatus}
            onOpenShare={() => setIsShareModalOpen(true)}
            onEditProductGroup={(groupProducts) => { setProductsToEdit(sortProductListingItems(groupProducts)); handleNavigate('add-product'); }}
            onUpdateProduct={handleUpdateProduct}
            onArchiveProducts={handleArchiveProducts}
            onReopenProducts={handleReopenProducts}
            onDeleteOfflineProducts={handleDeleteOfflineProducts}
            currentUser={currentUser}
            onSwitchUserRole={handleSwitchUserRole}
            adminInquiryUnreadCount={inquiryNotificationCounts.admin}
            adminInquiryTotalCount={inquiryNotificationCounts.adminTotal}
            onInquiryNotificationsRead={() => void refreshInquiryNotificationCounts()}
          />
        )}

        {currentPage === 'add-product' && (
          <AddProductPage
            onAddProduct={handleAddProduct}
            editingProduct={productsToEdit?.[0] || null}
            editingProducts={productsToEdit || undefined}
            onUpdateProduct={handleUpdateProduct}
            onArchiveProducts={handleArchiveProducts}
            onNavigate={(page) => { if (page !== 'add-product') setProductsToEdit(null); handleNavigate(page); }}
            currentUser={currentUser}
            onSwitchUserRole={handleSwitchUserRole}
          />
        )}

        {currentPage === 'login' && (
          <LoginPage
            currentUser={currentUser}
            orders={orders}
            products={products}
            batches={batches}
            walletTransactions={walletTransactions}
            walletBalance={walletBalance}
            onChooseCancellationResolution={handleCancellationResolution}
            onChooseCancelledItemResolution={handleChooseCancelledItemResolution}
            onUpdateOrderPreferences={handleUpdateMemberOrderPreferences}
            onSetUser={setCurrentUser}
            onNavigate={handleNavigate}
            isPasswordRecovery={isPasswordRecovery}
            passwordRecoveryError={passwordRecoveryError}
            onPasswordRecoveryStarted={() => { setIsPasswordRecovery(true); setCurrentPage('login'); }}
            onPasswordRecoveryHandled={() => setIsPasswordRecovery(false)}
            onRaffleWinnerNotificationsRead={() => void refreshInquiryNotificationCounts()}
          />
        )}

        {currentPage === 'contact' && (
          <ContactPage
            onNavigate={handleNavigate}
            products={products}
            currentUser={currentUser}
            onInquiryNotificationsRead={() => void refreshInquiryNotificationCounts()}
          />
        )}
        </Suspense>
        </PageErrorBoundary>
      </main>

      {/* Footer */}
      <Footer
        onNavigate={handleNavigate}
      />

      {/* Cart Drawer / Slide-out Checkout */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cartItems={cartItems}
        onUpdateQuantity={handleUpdateQuantity}
        onUpdateCartItem={handleUpdateCartItem}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={handleClearCart}
        onCreateOrders={handleCreateOrders}
        onNavigateToLogin={() => { setIsCartOpen(false); handleNavigate('login'); }}
        currentUser={currentUser}
        accountOrders={orders}
        walletBalance={walletBalance}
      />

      {/* Social Share Preview Modal (Threads & Facebook) */}
      <SocialShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        pageTitle={shareInfo.title}
        pageDescription={shareInfo.desc}
        imageUrl={shareInfo.image}
      />
    </div>
  );
}
