import React, { useState, useEffect } from 'react';
import { X, Trash2, Plus, Minus, ShoppingBag, ArrowRight, ShieldCheck, Check, AlertCircle, Sparkles } from 'lucide-react';
import { BonusCardGroup, BonusCardGroupEntitlementSnapshot, CartItem, Order, OrderItem, Product, UserProfile, normalizeOfficialPaymentAccount } from '../types';
import { BRAND_CONFIG } from '../data/mockData';
import { groupOrderItemsByCampaign } from '../utils/orderUtils';
import { getProductImageForSelection, getProductThumbnailUrl } from '../utils/productImages';
import { isProductAvailable } from '../lib/supabase';
import { BonusCardMode, formatBonusCardChoice, getBonusCardChoice, getBonusCardGroups } from '../utils/bonusCards';
import { calculateBonusEntitlementEvents, hasCompleteBonusCardRanking, isBonusOrderEligible } from '../utils/bonusEntitlements';
import { sortMembersForArtist } from '../utils/memberOrdering';

const SHIPPING_ENHANCEMENT_OPTIONS = [
  { value: 'none', label: '不需加購', fee: 0 },
  { value: 'small', label: '加強－小', fee: 5 },
  { value: 'medium', label: '加強－中', fee: 15 },
  { value: 'large', label: '加強－大', fee: 20 },
] as const;

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cartItems: CartItem[];
  onUpdateQuantity: (cartItemId: string, delta: number) => void;
  onUpdateCartItem: (cartItemId: string, updates: Partial<CartItem>) => void;
  onRemoveItem: (cartItemId: string) => void;
  onClearCart: () => void;
  onCreateOrders: (orders: Order[], walletCreditApplied: number) => Promise<Order[] | null>;
  onNavigateToLogin: () => void;
  currentUser?: UserProfile;
  accountOrders?: Order[];
  walletBalance?: number;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  cartItems,
  onUpdateQuantity,
  onUpdateCartItem,
  onRemoveItem,
  onClearCart,
  onCreateOrders,
  onNavigateToLogin,
  currentUser,
  accountOrders = [],
  walletBalance = 0,
}) => {
  const [step, setStep] = useState<'cart' | 'checkout' | 'success'>('cart');

  // Form Fields - 自動帶入會員資料 (Requirement 8)
  const [customerName, setCustomerName] = useState('');
  const [socialNickname, setSocialNickname] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  
  const [bonusCardPreferences, setBonusCardPreferences] = useState<Record<string, string[]>>({});
  const [bonusCardModes, setBonusCardModes] = useState<Record<string, BonusCardMode>>({});
  const [bonusCardNotes, setBonusCardNotes] = useState<Record<string, string>>({});
  
  const [paymentChoice, setPaymentChoice] = useState<'transfer' | 'cash_on_delivery'>('transfer');
  const [shippingMethod, setShippingMethod] = useState<Order['shippingMethod'] | ''>('');
  const [shippingEnhancementLevel, setShippingEnhancementLevel] = useState<(typeof SHIPPING_ENHANCEMENT_OPTIONS)[number]['value']>('none');
  const [otherShippingMethod, setOtherShippingMethod] = useState('');
  const [bankLastFive, setBankLastFive] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [agreedTerms, setAgreedTerms] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [createdOrders, setCreatedOrders] = useState<Order[]>([]);
  const [useWalletCredit, setUseWalletCredit] = useState(false);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);

  // The drawer mounts while the app is still resolving the saved login session.
  // Hydrate checkout fields when the actual signed-in member becomes available.
  useEffect(() => {
    if (!currentUser?.isLoggedIn) return;
    setCustomerName(currentUser.name || '');
    setSocialNickname(currentUser.socialNickname || '');
    setPhone(currentUser.phone || '');
    setEmail(currentUser.email || '');
  }, [
    currentUser?.id,
    currentUser?.isLoggedIn,
    currentUser?.name,
    currentUser?.socialNickname,
    currentUser?.phone,
    currentUser?.email,
  ]);

  // Requirement 6: 確保重新開啟購物車或加選商品時，不卡在 success 頁面，正常顯示購物車品項
  useEffect(() => {
    if (isOpen) {
      if (cartItems.length > 0 && step === 'success') {
        setStep('cart');
      }
    }
  }, [isOpen, cartItems.length]);

  if (!isOpen) return null;

  // Calculations: 下單介面不需運費，只有全額付清 (Requirement 3)
  const subtotal = cartItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const cartKrwTotal = cartItems.reduce((sum, item) => sum + (item.product.krwPrice || 0) * item.quantity, 0);
  const cartJpyTotal = cartItems.reduce((sum, item) => sum + (item.product.jpyPrice || 0) * item.quantity, 0);
  const shippingFee = 0; // 不需運費
  const campaignKey = (artist: string, campaign: string) => `${artist.trim().toLocaleLowerCase()}::${campaign.trim().toLocaleLowerCase()}`;
  const shippingDeductionCampaignKeys = new Set(cartItems
    .filter(item => item.product.deductShippingToSecondPayment)
    .map(item => campaignKey(item.product.artist, item.product.campaign)));
  const shippingDeductionTotal = shippingDeductionCampaignKeys.size * 20;
  const shippingEnhancement = SHIPPING_ENHANCEMENT_OPTIONS.find(option => option.value === shippingEnhancementLevel) || SHIPPING_ENHANCEMENT_OPTIONS[0];
  const shippingEnhancementFee = shippingEnhancement.fee;
  const walletCreditApplied = useWalletCredit ? Math.min(Math.max(walletBalance, 0), Math.max(0, subtotal - shippingDeductionTotal + shippingEnhancementFee)) : 0;
  const finalTotal = Math.max(0, subtotal - shippingDeductionTotal + shippingEnhancementFee - walletCreditApplied);
  const hasUnavailableMemberOption = cartItems.some(item =>
    Boolean(item.selectedMember && !item.product.memberOptions?.includes(item.selectedMember))
  );
  const hasClosedProduct = cartItems.some(item => !isProductAvailable(item.product));

  const currentPaymentAccount = normalizeOfficialPaymentAccount(cartItems[0]?.product.paymentMethod) || '391 一卡通 0000002518629057';
  const memberOrders = accountOrders.filter(order =>
    (currentUser?.email && order.email?.trim().toLowerCase() === currentUser.email.trim().toLowerCase())
    || (currentUser?.phone && order.phone.replace(/\D/g, '') === currentUser.phone.replace(/\D/g, ''))
  );
  type BonusCampaignConfig = { key: string; group: BonusCardGroup; groupId: string; name: string; fulfillmentMode: 'preference' | 'random' | 'fixed'; artist: string; campaign: string; triggerMode: 'spend' | 'quantity'; threshold?: number; thresholdCurrency: NonNullable<Product['bonusCardThresholdCurrency']>; quantityStep: number; quantityAward: number; rewardProductIds: string[]; setSize: number; members: string[]; cards: NonNullable<NonNullable<Product['bonusCardGroups']>[number]['cards']>; preferenceRequired: boolean; allowAllMembers: boolean; allowSealed: boolean; sealedCardVisibility: 'visible' | 'opaque'; preferenceDeadlineAt?: string; description: string; imageUrl?: string; displayOrder: number; legacy: boolean };
  const bonusCampaignMap = new Map<string, BonusCampaignConfig>();
  cartItems.forEach(cartItem => {
    const product = cartItem.product;
    getBonusCardGroups(cartItems.filter(item => item.product.artist === product.artist && item.product.campaign === product.campaign).map(item => item.product), product.artist, product.campaign).forEach(group => {
      const key = `${campaignKey(product.artist, product.campaign)}::${group.id}`;
      if (!bonusCampaignMap.has(key)) bonusCampaignMap.set(key, {
        key, group, groupId: group.id, name: group.name, fulfillmentMode: group.fulfillmentMode ?? 'preference', artist: product.artist, campaign: product.campaign,
        triggerMode: group.triggerMode, threshold: group.threshold, thresholdCurrency: group.thresholdCurrency || 'TWD',
        quantityStep: group.quantityStep || 1, quantityAward: group.quantityAward || 1,
        rewardProductIds: group.eligibleProductIds, setSize: group.setSize, members: group.members,
        cards: group.cards || [],
        preferenceRequired: group.preferenceRequired ?? true, allowAllMembers: group.allowAllMembers ?? true,
        allowSealed: group.allowSealed ?? true, sealedCardVisibility: group.sealedCardVisibility ?? 'opaque', preferenceDeadlineAt: group.preferenceDeadlineAt, description: group.description || '', imageUrl: group.imageUrl,
        displayOrder: group.displayOrder ?? 0,
        legacy: group.id.startsWith('legacy-'),
      });
    });
  });
  const bonusCampaigns = Array.from(bonusCampaignMap.values()).map(config => {
      const eligibleAmount = (item: { price: number; krwPrice?: number; jpyPrice?: number }) => {
        if (config.thresholdCurrency === 'KRW') return item.krwPrice || 0;
        if (config.thresholdCurrency === 'JPY') return item.jpyPrice || 0;
        return item.price || 0;
      };
      const cartCampaignItems = cartItems.filter(item => item.product.artist === config.artist && item.product.campaign === config.campaign);
      const priorCampaignItems = memberOrders.filter(order => isBonusOrderEligible(order, config.artist, config.campaign))
        .flatMap(order => order.items.filter(item => item.artist === config.artist && item.campaign === config.campaign));
      const cartEligible = config.triggerMode === 'spend'
        ? cartCampaignItems.filter(item => config.legacy ? item.product.bonusCardEligible !== false : config.rewardProductIds.includes(item.product.id)).reduce((sum, item) => sum + eligibleAmount(item.product) * item.quantity, 0)
        : cartCampaignItems.filter(item => config.rewardProductIds.includes(item.product.id)).reduce((sum, item) => sum + item.quantity, 0);
      const priorEligible = config.triggerMode === 'spend'
        ? priorCampaignItems.filter(item => config.legacy ? item.bonusCardEligible !== false : config.rewardProductIds.includes(item.productId)).reduce((sum, item) => sum + eligibleAmount(item) * item.quantity, 0)
        : priorCampaignItems.filter(item => config.rewardProductIds.includes(item.productId)).reduce((sum, item) => sum + item.quantity, 0);
      const priorPreferenceOrder = memberOrders.filter(order => order.items.some(item => item.artist === config.artist && item.campaign === config.campaign) && (order.bonusCardGroupChoices?.[config.groupId] || (config.legacy && (order.bonusCardPreference?.trim() || order.bonusCardMode || order.pobPreference?.trim()))))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      const calculatedPriorEntitled = config.triggerMode === 'spend'
        ? Math.floor(priorEligible / Math.max(1, config.threshold || 0))
        : Math.floor(priorEligible / Math.max(1, config.quantityStep)) * config.quantityAward;
      const priorEvents = calculateBonusEntitlementEvents(memberOrders, config.group, config.artist, config.campaign);
      const savedSnapshots = priorEvents.map(event => event.snapshot).sort((a, b) => a.triggerOrderCreatedAt.localeCompare(b.triggerOrderCreatedAt));
      const latestSnapshot = savedSnapshots[savedSnapshots.length - 1];
      const priorAmount = latestSnapshot ? latestSnapshot.cumulativeAmountSnapshot : priorEligible;
      const priorQuantity = latestSnapshot ? latestSnapshot.cumulativeQuantitySnapshot : priorEligible;
      const priorEntitled = priorEvents.length ? priorEvents.reduce((sum, event) => sum + event.newlyEntitledQuantity, 0) : calculatedPriorEntitled;
      const required = config.triggerMode === 'spend'
        ? Math.floor((priorAmount + cartEligible) / Math.max(1, config.threshold || 0))
        : Math.floor((priorQuantity + cartEligible) / Math.max(1, config.quantityStep)) * config.quantityAward;
      const savedChoice = priorPreferenceOrder?.bonusCardGroupChoices?.[config.groupId];
      const choice = savedChoice ? { mode: savedChoice.mode, memberOrder: savedChoice.memberOrder || [], notes: savedChoice.notes || '' } : priorPreferenceOrder && config.legacy ? getBonusCardChoice(priorPreferenceOrder) : { mode: 'preference' as BonusCardMode, memberOrder: [], notes: '' };
      const allowedMode = choice.mode === 'all_members' ? config.allowAllMembers : choice.mode !== 'sealed' || config.allowSealed;
      return { ...config, required, priorEligible: config.triggerMode === 'spend' ? priorAmount : priorQuantity, cartEligible, orderEntitled: Math.max(0, required - priorEntitled), preference: Boolean(priorPreferenceOrder), saved: choice.memberOrder, mode: allowedMode ? choice.mode : 'preference' as BonusCardMode, savedNotes: choice.notes, maxSelection: config.members.length };
    });

  const handleStartCheckout = () => {
    if (cartItems.length === 0) return;
    if (hasUnavailableMemberOption) {
      setErrorMessage('購物車有已下架的團員選項，請移除該商品後重新選購。');
      return;
    }
    if (hasClosedProduct) {
      setErrorMessage('購物車有已下架的商品，請移除後重新選購。');
      return;
    }
    if (!currentUser?.isLoggedIn) {
      onClose();
      onNavigateToLogin();
      return;
    }
    setStep('checkout');
  };

  const handleCloseAndReset = () => {
    setStep('cart');
    setCreatedOrders([]);
    onClose();
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (hasUnavailableMemberOption) {
      setStep('cart');
      setErrorMessage('購物車有已下架的團員選項，請移除該商品後重新選購。');
      return;
    }
    if (hasClosedProduct) {
      setStep('cart');
      setErrorMessage('購物車有已下架的商品，請移除後重新選購。');
      return;
    }

    if (!currentUser?.isLoggedIn) {
      setErrorMessage('請先登入會員，才能建立可同步的訂單並使用購物金。');
      return;
    }

    if (!customerName.trim()) {
      setErrorMessage('請填寫訂購人姓名 (與證件相符以便超商核對)');
      return;
    }
    if (!socialNickname.trim()) {
      setErrorMessage('請填寫您的社群暱稱 (Threads / IG / LINE 暱稱以便核對名單與排卡)');
      return;
    }
    if (!phone.trim() || phone.length < 9) {
      setErrorMessage('請填寫正確的手機號碼 (接收出貨與二補通知)');
      return;
    }
    if (paymentChoice === 'transfer' && !/^[0-9]{5}$/.test(bankLastFive.trim())) {
      setErrorMessage('請填寫正確的 5 位數帳號後五碼');
      return;
    }
    if (!shippingMethod) {
      setErrorMessage('請選擇寄送方式');
      return;
    }
    if (shippingMethod === 'other' && !otherShippingMethod.trim()) {
      setErrorMessage('請填寫其他寄送方式');
      return;
    }
    const incompleteRandom = cartItems.find(item => item.product.is_random_item && (
      !item.randomOpenChoice || (item.randomOpenChoice === 'open' && (item.randomPreferenceOrder?.length !== (item.product.set_size || item.product.memberOptions?.length || 0)
        || new Set(item.randomPreferenceOrder || []).size !== (item.randomPreferenceOrder || []).length))
    ));
    if (incompleteRandom) {
      setErrorMessage(incompleteRandom.randomOpenChoice === 'sealed'
        ? `請確認「${incompleteRandom.product.title}」已選擇是否代拆。`
        : `請完成「${incompleteRandom.product.title}」的完整志願排序。`);
      return;
    }
    const incompleteBonus = bonusCampaigns.find(config => {
      if (config.fulfillmentMode !== 'preference') return false;
      if (config.orderEntitled <= 0) return false;
      const mode = bonusCardModes[config.key] || config.mode || 'preference';
      if (mode === 'all_members') return false;
      return !hasCompleteBonusCardRanking(bonusCardPreferences[config.key] ?? config.saved, config.members);
    });
    if (incompleteBonus) {
      setErrorMessage('請依所選滿額卡模式完成成員志願排序。');
      return;
    }
    if (!agreedTerms) {
      setErrorMessage('請閱讀並勾選同意跟團配送重要守則後再送出表單');
      return;
    }

    const orderItems: OrderItem[] = cartItems.map(item => ({
      productId: item.product.id,
      title: item.product.title,
      artist: item.product.artist,
      campaign: item.product.campaign || '10th_Anniversary',
      selectedMember: item.selectedMember,
      bonusCardEligible: item.product.bonusCardEligible !== false,
      randomOpenChoice: item.randomOpenChoice,
      randomPreferenceOrder: item.randomPreferenceOrder,
      randomTryFullSet: item.randomTryFullSet,
      quantity: item.quantity,
      price: item.product.price,
      krwPrice: item.product.krwPrice,
      jpyPrice: item.product.jpyPrice,
      releaseDateText: item.product.releaseDateText,
      imageUrl: getProductImageForSelection(item.product)
    }));

    const groupedOrderItems = groupOrderItemsByCampaign(orderItems, 'Official_Campaign');
    const createdAt = new Date().toISOString();
    let walletRemaining = walletCreditApplied;
    const newOrders: Order[] = groupedOrderItems.map((group, groupIndex) => {
      const groupSubtotal = group.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const groupShippingDeduction = group.items.some(item => cartItems.some(cartItem => cartItem.product.id === item.productId && cartItem.product.deductShippingToSecondPayment)) ? 20 : 0;
      // One cart checkout produces multiple campaign orders; charge the chosen
      // packing add-on once and persist it on the first order only.
      const groupShippingEnhancementFee = groupIndex === 0 ? shippingEnhancementFee : 0;
      const groupFirstPaymentTotal = groupSubtotal - groupShippingDeduction + groupShippingEnhancementFee;
      const groupWalletCredit = Math.min(walletRemaining, Math.max(0, groupFirstPaymentTotal));
      walletRemaining -= groupWalletCredit;
      const allCampaignBonusConfigs = bonusCampaigns.filter(config => config.artist === group.artist && config.campaign === group.campaign);
      const campaignBonusConfigs = allCampaignBonusConfigs.filter(config => config.fulfillmentMode === 'preference' && config.orderEntitled > 0);
      const bonusChoices: NonNullable<Order['bonusCardGroupChoices']> = Object.fromEntries(campaignBonusConfigs.map(config => {
        const mode = bonusCardModes[config.key] || config.mode;
        return [config.groupId, {
          groupName: config.name,
          artist: config.artist,
          campaign: config.campaign,
          entitledQuantity: config.orderEntitled,
          accumulatedEntitledQuantity: config.required,
          mode,
          memberOrder: bonusCardPreferences[config.key] ?? config.saved,
          notes: mode === 'sealed' ? bonusCardNotes[config.key] ?? config.savedNotes : '',
        }];
      }));
      const bonusSnapshots: NonNullable<Order['bonusCardGroupEntitlementSnapshots']> = Object.fromEntries(allCampaignBonusConfigs.filter(config => group.items.some(item => item.artist === config.artist && item.campaign === config.campaign && config.rewardProductIds.includes(item.productId) && (config.triggerMode !== 'spend' || !config.legacy || item.bonusCardEligible !== false))).map(config => {
        const qualifyingItems = group.items.filter(item => item.artist === config.artist && item.campaign === config.campaign && config.rewardProductIds.includes(item.productId) && (config.triggerMode !== 'spend' || !config.legacy || item.bonusCardEligible !== false));
        const eligibleAmount = config.triggerMode === 'spend' ? qualifyingItems.reduce((sum, item) => {
          const unit = config.thresholdCurrency === 'KRW' ? item.krwPrice || 0 : config.thresholdCurrency === 'JPY' ? item.jpyPrice || 0 : item.price || 0;
          return sum + unit * item.quantity;
        }, 0) : 0;
        const eligibleQuantity = config.triggerMode === 'quantity' ? qualifyingItems.reduce((sum, item) => sum + item.quantity, 0) : 0;
        const priorAmount = config.triggerMode === 'spend' ? config.priorEligible : 0;
        const priorQuantity = config.triggerMode === 'quantity' ? config.priorEligible : 0;
        const newlyEntitledQuantity = config.orderEntitled;
        const snapshot: BonusCardGroupEntitlementSnapshot = {
          eventId: `checkout:${createdAt}:${config.groupId}`, groupId: config.groupId, groupName: config.name, fulfillmentMode: config.fulfillmentMode, triggerOrderCreatedAt: createdAt,
          triggerMode: config.triggerMode, eligibleAmount, eligibleQuantity,
          cumulativeAmountSnapshot: priorAmount + eligibleAmount,
          cumulativeQuantitySnapshot: priorQuantity + eligibleQuantity,
          previousEarnedQuantitySnapshot: Math.max(0, config.required - newlyEntitledQuantity),
          earnedQuantitySnapshot: config.required, newlyEntitledQuantity,
          ruleSnapshot: { threshold: config.threshold, thresholdCurrency: config.thresholdCurrency, quantityStep: config.quantityStep, quantityAward: config.quantityAward },
        };
        return [config.groupId, snapshot];
      }));
      const legacyBonus = campaignBonusConfigs.length === 1 && campaignBonusConfigs[0].legacy ? campaignBonusConfigs[0] : undefined;
      const legacyValue = legacyBonus ? bonusChoices[legacyBonus.groupId] : undefined;
      const legacyChoice = legacyValue ? { mode: legacyValue.mode, memberOrder: legacyValue.memberOrder || [], notes: legacyValue.notes || '' } : undefined;
      const newOrder: Order = {
        // The database assigns the real order number atomically when it saves.
        // Keep this blank placeholder in the request; it is replaced by the RPC result.
        id: '',
        createdAt,
        customerName: customerName.trim(),
        socialNickname: socialNickname.trim(),
        phone: phone.trim(),
        email: currentUser.email,
        contactEmail: email.trim() || undefined,
        items: group.items,
        subtotal: groupSubtotal,
        shippingFee: 0,
        totalAmount: Math.max(0, groupFirstPaymentTotal - groupWalletCredit),
        isDepositOnly: false,
        depositAmountPaid: Math.max(0, groupFirstPaymentTotal - groupWalletCredit),
        remainingAmount: 0,
        paymentMethod: paymentChoice === 'transfer' ? 'atm' : 'cash_on_delivery',
        paymentChoice,
        paymentStatus: paymentChoice === 'transfer' && bankLastFive ? 'verifying' : 'unpaid',
        bankLastFive: paymentChoice === 'transfer' ? bankLastFive.trim() || undefined : undefined,
        shippingMethod,
        ...(shippingMethod === 'other' ? { shippingMethodOther: otherShippingMethod.trim() } : {}),
        // Every new order starts at the first campaign step. Bank details can
        // mark the payment as submitted, but only the admin's target status
        // action advances the campaign workflow.
        orderStatus: 'order_created',
        batchCode: `2409-${group.artist.replace(/[^a-z0-9]/gi, '').toUpperCase()}-A`,
        campaign: group.campaign,
        notes: orderNotes.trim(),
        bonusCardGroupChoices: Object.keys(bonusChoices).length ? bonusChoices : undefined,
        bonusCardGroupEntitlementSnapshots: Object.keys(bonusSnapshots).length ? bonusSnapshots : undefined,
        bonusCardPreference: legacyChoice ? formatBonusCardChoice(legacyChoice) : undefined,
        bonusCardEntitledQuantity: legacyValue?.entitledQuantity,
        bonusCardMode: legacyChoice?.mode,
        bonusCardMemberOrder: legacyChoice?.mode !== 'all_members' ? legacyChoice?.memberOrder : undefined,
        bonusCardNotes: legacyChoice?.mode === 'sealed' ? legacyChoice.notes : undefined,
        secondPaymentAmount: groupShippingDeduction,
        shippingDeductionAmount: groupShippingDeduction,
        shippingEnhancementLevel: groupShippingEnhancementFee > 0 ? shippingEnhancementLevel : 'none',
        shippingEnhancementFee: groupShippingEnhancementFee,
        paymentAccount: paymentChoice === 'transfer' ? currentPaymentAccount : undefined,
        walletCreditApplied: groupWalletCredit,
      };
      return newOrder;
    });

    setIsSubmittingOrder(true);
    const savedOrders = await onCreateOrders(newOrders, walletCreditApplied);
    setIsSubmittingOrder(false);
    if (!savedOrders?.length) {
      setErrorMessage('訂單尚未成功儲存，請稍後再試；購物金尚未扣除。');
      return;
    }
    setCreatedOrders(savedOrders);
    onClearCart();
    setStep('success');
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/60 backdrop-blur-xs flex justify-end animate-in fade-in duration-200">
      <div 
        className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col justify-between overflow-hidden"
        role="dialog"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center font-bold">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {step === 'cart' && '跟團購物車'}
                {step === 'checkout' && '填寫收件與跟團結帳資訊'}
                {step === 'success' && '團務訂單已成功建立！'}
              </h3>
              <p className="text-xs text-slate-500">
                {step === 'cart' && `共 ${cartItems.length} 項官方周邊商品（商品金額全額付清）`}
                {step === 'checkout' && '已自動帶入會員資料，請選擇轉帳或貨付'}
                {step === 'success' && '請保存專屬訂單編號，可於會員中心追蹤'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseAndReset}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* STEP 1: CART ITEMS LIST */}
          {step === 'cart' && (
            <>
              {cartItems.length === 0 ? (
                <div className="py-20 text-center space-y-4">
                  <div className="w-16 h-16 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <ShoppingBag className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-base font-semibold text-slate-800">目前購物車是空的</h4>
                    <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                      商品下架前皆可重複下單！去周邊專區挑選官方手燈、專輯或限定外套吧！
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCloseAndReset}
                    className="px-5 py-2.5 bg-rose-500 hover:bg-rose-600 text-white rounded-xl text-xs font-semibold shadow-xs"
                  >
                    立即瀏覽周邊 →
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Items list */}
                  <div className="divide-y divide-slate-100">
                    {cartItems.map(item => (
                      <div key={item.cartItemId} className="py-4 flex gap-4 items-start">
                        <img
                          src={getProductThumbnailUrl(getProductImageForSelection(item.product))}
                          alt={item.product.title}
                          className="w-20 h-20 rounded-xl object-cover bg-slate-100 border border-slate-200 shrink-0"
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                        />
                        <div className="flex-1 min-w-0">
                          <span className="text-[10px] font-semibold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                            {item.product.artist}
                          </span>
                          <h4 className="text-sm font-semibold text-slate-900 leading-snug mt-1 line-clamp-2">
                            {item.product.title}
                          </h4>
                          {item.product.memberOptions?.length && !item.product.is_random_item ? (
                            <p className="text-xs text-slate-500 mt-0.5">
                              團員：<strong className="text-slate-800">{item.selectedMember || item.product.memberOptions[0]}</strong>
                            </p>
                          ) : item.selectedMember ? (
                            <p className="text-xs text-slate-500 mt-0.5">
                              規格：<strong className="text-slate-800">{item.selectedMember}</strong>
                            </p>
                          ) : null}
                          {item.selectedMember && !item.product.memberOptions?.includes(item.selectedMember) && (
                            <p className="mt-2 text-xs font-semibold text-rose-600">此選項已下架，請移除此商品後重新選購。</p>
                          )}
                          {item.product.is_random_item && <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50/50 p-3 space-y-2">
                            <p className="text-[11px] font-bold text-violet-900">隨機商品代拆方式</p>
                            <div className="flex flex-wrap gap-2">
                              <button type="button" onClick={() => onUpdateCartItem(item.cartItemId, { randomOpenChoice: 'open', randomPreferenceOrder: item.randomPreferenceOrder || [] })} className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-bold ${item.randomOpenChoice === 'open' ? 'border-violet-500 bg-violet-600 text-white' : 'border-slate-200 bg-white text-slate-700'}`}>需要代拆（依志願配給）</button>
                              <button type="button" onClick={() => onUpdateCartItem(item.cartItemId, { randomOpenChoice: 'sealed', randomPreferenceOrder: [], randomTryFullSet: false })} className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-bold ${item.randomOpenChoice === 'sealed' ? 'border-violet-500 bg-violet-600 text-white' : 'border-slate-200 bg-white text-slate-700'}`}>不代拆（原封寄出）</button>
                            </div>
                            {item.randomOpenChoice === 'open' && <>
                              <p className="text-[10px] text-slate-600">請按順序選滿 {item.product.set_size || item.product.memberOptions?.length || 0} 位成員，不可重複。</p>
                              <div className="grid grid-cols-3 gap-1.5">
                                {sortMembersForArtist(item.product.artist, item.product.memberOptions || []).map(member => {
                                  const rank = (item.randomPreferenceOrder || []).indexOf(member);
                                  const selected = rank >= 0;
                                  return <button key={member} type="button" onClick={() => {
                                    const current = item.randomPreferenceOrder || [];
                                    const next = selected ? current.filter(value => value !== member) : current.length < (item.product.set_size || current.length + 1) ? [...current, member] : current;
                                    onUpdateCartItem(item.cartItemId, { randomPreferenceOrder: next });
                                  }} className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-2 text-[10px] font-bold ${selected ? 'border-violet-500 bg-white text-violet-800' : 'border-slate-200 bg-white text-slate-600'}`}><span className="truncate">{member}</span><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] ${selected ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-400'}`}>{selected ? rank + 1 : ''}</span></button>;
                                })}
                              </div>
                              {item.quantity >= (item.product.set_size || 9) && <label className="flex items-start gap-2 text-[10px] leading-relaxed text-violet-900"><input type="checkbox" checked={Boolean(item.randomTryFullSet)} onChange={event => onUpdateCartItem(item.cartItemId, { randomTryFullSet: event.target.checked })} className="mt-0.5 rounded border-violet-300 text-violet-600" />購買整套；系統會盡力配成一套，若有缺員再依志願與庫存補齊。</label>}
                              <p className="text-[10px] text-slate-500">目前排序：{(item.randomPreferenceOrder || []).join(' ＞ ') || '尚未選擇'}</p>
                            </>}
                          </div>}
                          {item.selectedMember && item.product.memberStockRemaining?.[item.selectedMember] !== undefined && <p className="mt-1 text-[11px] font-semibold text-slate-500">目前剩餘 {Math.max(0, item.product.memberStockRemaining[item.selectedMember] - cartItems.filter(cartItem => cartItem.product.id === item.product.id && cartItem.selectedMember === item.selectedMember).reduce((sum, cartItem) => sum + cartItem.quantity, 0))} 件</p>}
                          <div className="flex items-center justify-between mt-3">
                            <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
                              <button
                                type="button"
                                onClick={() => onUpdateQuantity(item.cartItemId, -1)}
                                className="p-1 hover:bg-slate-100 text-slate-600"
                                disabled={item.quantity <= 1}
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-3 text-xs font-semibold text-slate-900 font-mono">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => onUpdateQuantity(item.cartItemId, 1)}
                                className="p-1 hover:bg-slate-100 text-slate-600"
                                disabled={Boolean((item.product.purchaseLimit && cartItems.filter(cartItem => cartItem.product.id === item.product.id).reduce((sum, cartItem) => sum + cartItem.quantity, 0) >= item.product.purchaseLimit) || (item.product.stockRemaining !== undefined && cartItems.filter(cartItem => cartItem.product.id === item.product.id).reduce((sum, cartItem) => sum + cartItem.quantity, 0) >= item.product.stockRemaining) || (item.selectedMember && item.product.memberStockLimits?.[item.selectedMember] !== undefined && cartItems.filter(cartItem => cartItem.product.id === item.product.id && cartItem.selectedMember === item.selectedMember).reduce((sum, cartItem) => sum + cartItem.quantity, 0) >= (item.product.memberStockRemaining?.[item.selectedMember] ?? item.product.memberStockLimits[item.selectedMember])))}
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="text-right">
                              <div className="text-sm font-bold text-slate-900 font-mono">
                                NT$ {(item.product.price * item.quantity).toLocaleString()}
                              </div>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.cartItemId)}
                          className="text-slate-400 hover:text-rose-600 p-1 transition-colors"
                          title="移除商品"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Payment and shipping notice */}
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-700 space-y-1">
                    <div className="flex items-center justify-between font-bold text-slate-900">
                      <span>跟團付款方式：全額付清，需二補</span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      跟團時先付清商品金額；商品抵台理貨完成後，依您選擇的寄送方式安排寄送，運費另行通知。
                    </p>
                  </div>
                </div>
              )}
            </>
          )}

          {/* STEP 2: CHECKOUT FORM */}
          {step === 'checkout' && (
            <form onSubmit={handleSubmitOrder} className="space-y-5">
              {errorMessage && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {!currentUser?.isLoggedIn && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
                  <span>請先登入會員，確保訂單、取消通知和購物金能同步保存。</span>
                  <button type="button" onClick={onNavigateToLogin} className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold">前往登入</button>
                </div>
              )}

              {/* 1. Recipient Information (會員自動帶入) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                    1. 訂購與收件人資料 (已自動帶入會員資料)
                  </h4>
                  {currentUser && (
                    <span className="text-[11px] text-emerald-600 font-semibold flex items-center gap-1">
                      <Check className="w-3 h-3" /> 會員資料已連動
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-600 block mb-1">
                      真實姓名 <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="例：林佩儀 (超商取件核對證件)"
                      value={customerName}
                      onChange={e => setCustomerName(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 focus:outline-rose-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-600 block mb-1">
                      社群暱稱 (Threads / IG / LINE) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="例：@once_mina97 或佩儀"
                      value={socialNickname}
                      onChange={e => setSocialNickname(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 focus:outline-rose-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-600 block mb-1">
                      手機號碼 <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="例：0912345678 (取件簡訊通知)"
                      value={phone}
                      onChange={e => setPhone(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 focus:outline-rose-500"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-600 block mb-1">電子郵件（選填）</label>
                    <input
                      type="email"
                      placeholder="請輸入電子郵件"
                      value={email}
                      onChange={event => setEmail(event.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 focus:outline-rose-500"
                    />
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useWalletCredit}
                      disabled={walletBalance <= 0}
                      onChange={e => setUseWalletCredit(e.target.checked)}
                      className="rounded text-rose-600 focus:ring-rose-500 w-4 h-4"
                    />
                    使用購物金折抵
                  </label>
                  <span className="font-mono font-bold text-amber-800">可用 NT$ {walletBalance.toLocaleString()}</span>
                </div>
                {walletCreditApplied > 0 && <p className="text-emerald-700">本次折抵 NT$ {walletCreditApplied.toLocaleString()}</p>}
                {walletBalance <= 0 && <p className="text-[11px] text-slate-500">目前沒有可用購物金。</p>}
              </div>

              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />寄送方式 <span className="text-rose-500">*</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {([
                    ['7-11', '賣貨便'],
                    ['convenience_store', '交貨便'],
                    ['other', '其他'],
                  ] as const).map(([method, label]) => (
                    <button key={method} type="button" onClick={() => setShippingMethod(method)} aria-pressed={shippingMethod === method} className={`p-4 rounded-2xl border text-left transition-colors ${shippingMethod === method ? 'border-rose-400 bg-rose-50 ring-1 ring-rose-200' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                      <span className="block text-sm font-bold text-slate-900">{label}</span>
                    </button>
                  ))}
                </div>
                {shippingMethod === 'other' && (
                  <label className="block text-xs font-semibold text-slate-700">
                    請填寫寄送方式 <span className="text-rose-500">*</span>
                    <input
                      type="text"
                      required
                      value={otherShippingMethod}
                      onChange={event => setOtherShippingMethod(event.target.value)}
                      placeholder="例如：郵局、黑貓宅急便"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-rose-500"
                    />
                  </label>
                )}
                <p className="text-[11px] text-slate-500">商品抵台後會依照所選方式安排寄送，運費另行通知。</p>
              </div>

              <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-800">加強出貨（紙箱＋加厚緩衝）</h4>
                  <p className="mt-1 text-[10px] leading-relaxed text-slate-500">一般商品皆含基本防護；易壓損商品或極度在意盒況者，請依商品本身最長邊尺寸加購紙箱（超商單邊上限 45 cm）：</p>
                  <p className="mt-1 text-[10px] leading-relaxed text-slate-500">小：單邊 22 cm 以內（單張專輯／立牌／小盒裝）；中：單邊 22–30 cm（公仔盒／A4 雜誌）；大：單邊 30–40 cm（大型年曆禮盒／多件大型周邊）。</p>
                  <p className="mt-1 text-[10px] leading-relaxed text-amber-700">※ 包裝提醒：若加購的紙箱尺寸裝不下實際訂單商品，將另行通知補差額升級箱型，或改以合適包材出貨，下單前請留意商品尺寸喔！</p>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {SHIPPING_ENHANCEMENT_OPTIONS.map(option => (
                    <button key={option.value} type="button" onClick={() => setShippingEnhancementLevel(option.value)} aria-pressed={shippingEnhancementLevel === option.value} className={`min-h-12 rounded-xl border px-2 py-2 text-center text-[11px] font-bold transition-colors ${shippingEnhancementLevel === option.value ? 'border-rose-400 bg-rose-50 text-rose-700 ring-1 ring-rose-200' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                      <span className="block">{option.label}</span>
                      <span className="mt-0.5 block font-mono">{option.fee === 0 ? '$0' : `+$${option.fee}`}</span>
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500">加購費每次結帳收取一次，會列入本次首波應付金額。</p>
              </section>

              {bonusCampaigns.filter(config => config.fulfillmentMode === 'preference' && config.orderEntitled > 0).map(config => {
                const mode = bonusCardModes[config.key] || config.mode;
                const current = bonusCardPreferences[config.key] ?? config.saved;
                const setOrder = (next: string[]) => setBonusCardPreferences(previous => ({ ...previous, [config.key]: next }));
                return <section key={config.key} className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-amber-950">官方特典／滿額小卡許願區・{config.name}</h4>
                    {!config.preference && <button type="button" onClick={() => setOrder([])} className="text-[10px] font-bold text-amber-800 underline">全部重來</button>}
                  </div>
                  {config.imageUrl && <img src={config.imageUrl} alt={`${config.name}特典`} className="max-h-44 w-full rounded-lg border border-amber-100 bg-white object-contain" />}
                  {config.description && <p className="whitespace-pre-wrap rounded-lg bg-white/70 p-2 text-[11px] leading-relaxed text-slate-700">{config.description}</p>}
                  <p className="text-[10px] text-amber-900/80">{config.artist}・{config.campaign}・{config.triggerMode === 'spend' ? `每滿 ${config.thresholdCurrency === 'KRW' ? '₩' : config.thresholdCurrency === 'JPY' ? '¥' : 'NT$'} ${(config.threshold || 0).toLocaleString()}` : `指定商品每滿 ${config.quantityStep} 件送 ${config.quantityAward} 張`}；歷史累計 {config.priorEligible.toLocaleString()} + 本次 {config.cartEligible.toLocaleString()} = 累計符合 {config.required} 張，本次新增 {config.orderEntitled} 張；再累計 {Math.max(1, (config.triggerMode === 'spend' ? config.threshold || 1 : config.quantityStep) - ((config.priorEligible + config.cartEligible) % Math.max(1, config.triggerMode === 'spend' ? config.threshold || 1 : config.quantityStep))).toLocaleString()} 可再多得一張。</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {([
                      ['preference', '排志願序', '一般分配'],
                      ...(config.allowAllMembers ? [['all_members', '全成員', '全本命'] as const] : []),
                      ...(config.allowSealed ? [['sealed', '不代拆', '原封寄出，可排志願'] as const] : []),
                    ] as const).map(([value, title, subtitle]) => <button key={value} type="button" onClick={() => setBonusCardModes(previous => ({ ...previous, [config.key]: value }))} className={`rounded-xl border px-2 py-2 text-center text-[11px] font-bold ${mode === value ? 'border-rose-400 bg-white text-rose-700 ring-1 ring-rose-200' : 'border-slate-200 bg-white/80 text-slate-600'}`}>
                      <span className="block">{title}</span><span className="mt-0.5 block text-[10px] font-normal text-slate-500">{subtitle}</span>
                    </button>)}
                  </div>
                  {mode === 'all_members' && <p className="rounded-lg bg-white/80 p-2 text-[10px] leading-relaxed text-slate-600">系統依各成員剩餘庫存由多到少分配，先避免同一買家拿到重複成員；只有其他成員無庫存時才重複。</p>}
                  {mode !== 'all_members' && <>
                    <p className="text-[10px] text-amber-900/80">{mode === 'sealed' ? `保留原包裝不拆；仍請排滿 ${config.members.length} 位成員。${config.sealedCardVisibility === 'visible' ? '透明包裝會依順位分配卡面。' : '不透明包裝隨機拿取、不扣拆卡庫存。'}` : `請依志願順序排列全部 ${config.members.length} 位成員（不可重複）。`}</p>
                    {config.members.length !== config.setSize && <p className="text-[10px] font-bold text-rose-600">團務設定的成員數與整套張數不一致，請聯絡團長修正。</p>}
                    <div className="grid grid-cols-3 gap-1.5">
                      {sortMembersForArtist(config.artist, config.members).map(member => {
                        const index = current.indexOf(member);
                        const selected = index >= 0;
                        const card = config.cards.find(item => item.member === member);
                        return <button key={`${config.key}-${member}`} type="button" onClick={() => setOrder(current.includes(member) ? current.filter(value => value !== member) : current.length < config.maxSelection ? [...current, member] : current)} className={`flex min-w-0 items-center gap-1 rounded-lg border px-2 py-2 text-left text-[10px] font-bold ${selected ? 'border-amber-400 bg-white text-amber-900' : 'border-slate-200 bg-white text-slate-600'}`}><span className="min-w-0 flex-1 truncate">{card?.imageUrl && <img src={card.imageUrl} alt="" className="mb-1 h-12 w-full rounded object-cover" />}{member}{card?.note && <small className="mt-0.5 block truncate font-normal text-slate-500">{card.note}</small>}</span><span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] ${selected ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-400'}`}>{selected ? index + 1 : ''}</span></button>;
                      })}
                    </div>
                    <p className="text-[10px] text-slate-600">目前志願：{current.join(' ＞ ') || '尚未選擇'}</p>
                  </>
                  }
                  {mode === 'sealed' && <label className="block text-[10px] font-semibold text-slate-700">包裝備註（選填）<input type="text" maxLength={500} value={bonusCardNotes[config.key] ?? config.savedNotes} onChange={event => setBonusCardNotes(previous => ({ ...previous, [config.key]: event.target.value }))} placeholder="例如：請保留外包裝" className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs" /></label>}
                </section>;
              })}

              {/* 4. Payment Method */}
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                  4. 付款方式
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button type="button" onClick={() => setPaymentChoice('transfer')} className={`p-4 rounded-2xl border text-left transition-colors ${paymentChoice === 'transfer' ? 'border-rose-400 bg-rose-50 ring-1 ring-rose-200' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                    <span className="block text-sm font-bold text-slate-900">轉帳</span>
                    <span className="block mt-1 text-xs text-slate-500">匯款帳號會顯示在會員中心的訂單內</span>
                  </button>
                  <button type="button" onClick={() => setPaymentChoice('cash_on_delivery')} className={`p-4 rounded-2xl border text-left transition-colors ${paymentChoice === 'cash_on_delivery' ? 'border-rose-400 bg-rose-50 ring-1 ring-rose-200' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                    <span className="block text-sm font-bold text-slate-900">貨付</span>
                    <span className="block mt-1 text-xs text-slate-500">請敲官賴確認可貨付再選</span>
                  </button>
                </div>
                {paymentChoice === 'transfer' ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <label className="block text-slate-700 font-medium">
                      帳號後五碼 <span className="text-rose-600">*</span>
                      <input type="text" required inputMode="numeric" pattern="[0-9]{5}" maxLength={5} placeholder="請輸入 5 位數字" value={bankLastFive} onChange={e => setBankLastFive(e.target.value.replace(/\D/g, '').slice(0, 5))} className="mt-1 w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white font-mono" />
                    </label>
                  </div>
                ) : (
                  <p className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">貨付訂單不會顯示匯款帳號，也不需要填寫匯款後五碼。</p>
                )}
              </div>

              {/* 4. Order Notes */}
              <div>
                <label className="text-xs text-slate-600 block mb-1">跟團備註留言 (選填)</label>
                <textarea
                  rows={2}
                  placeholder="有任何其他特殊需求或疑問皆可在此留言"
                  value={orderNotes}
                  onChange={e => setOrderNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-rose-500"
                />
              </div>

              {/* 5. Terms & Notice Box: 跟團配送重要守則 (Requirement 7) */}
              <div className="p-4 bg-slate-900 text-slate-200 rounded-2xl text-xs space-y-2.5 border border-slate-800">
                <div className="font-bold flex items-center gap-1.5 text-amber-400">
                  <ShieldCheck className="w-4 h-4 text-amber-400" />
                  <span>跟團配送重要守則 (同意以下事項再填單)</span>
                </div>
                <div className="text-[11px] text-slate-300 space-y-1 leading-relaxed border-t border-slate-800 pt-2 font-sans">
                  <p>•已成立訂單不提供一般取消；若官方未能購得商品，團長會通知您選擇轉購物金或聯繫官方帳號退款。</p>
                  <p>•購物金可於下次消費折抵；選擇退款請自行聯繫官方帳號辦理。</p>
                  <p>•先匯總金額，二補開賣貨便</p>
                  <p>•默認廠損及運輸瑕</p>
                  <p>•物流不保證速度，請耐心等候</p>
                  <p>•海外下單，風險須共同承擔，若 國內和國外 寄送過程中不慎包裹遺失、損， 僅以物流方提供之賠償金額按比例補償</p>
                  <p>•商品到貨後會通知買家，若通知後30日內無法聯絡或未完成賣場下單，本賣場將無法繼續保管商品，並保留轉售權利，日後若重新聯絡，將扣除運費與處理成本後退款</p>
                  <p>•開箱請錄影保護雙方權益，無開箱影片恕無法處理</p>
                  <p className="text-amber-300 font-bold">•🈲第三方匯款，請勿外流帳號*</p>
                  <p className="font-bold text-white pt-1">同意以上事項再填單</p>
                </div>

                <label className="flex items-center gap-2 pt-1 border-t border-slate-800 text-xs text-white cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={agreedTerms}
                    onChange={e => setAgreedTerms(e.target.checked)}
                    className="rounded text-rose-600 focus:ring-rose-500 w-4 h-4"
                  />
                  <span>我已完整閱讀並同意上述「跟團配送重要守則」</span>
                </label>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs space-y-1.5">
                <div className="font-bold text-slate-800">本次訂單金額確認</div>
                {shippingDeductionTotal > 0 && <div className="flex justify-between text-amber-800"><span>含運定價扣除（留作二補賣貨便運費）</span><strong className="font-mono">-NT$ {shippingDeductionTotal.toLocaleString()}</strong></div>}
                {shippingEnhancementFee > 0 && <div className="flex justify-between text-slate-700"><span>加強出貨（{shippingEnhancement.label}）</span><strong className="font-mono">+NT$ {shippingEnhancementFee.toLocaleString()}</strong></div>}
                {walletCreditApplied > 0 && <div className="flex justify-between text-emerald-800"><span>購物金折抵</span><strong className="font-mono">-NT$ {walletCreditApplied.toLocaleString()}</strong></div>}
                <div className="flex justify-between text-slate-600"><span>台幣應付</span><strong className="font-mono text-rose-600">NT$ {finalTotal.toLocaleString()}</strong></div>
                <div className="flex justify-between text-slate-600"><span>韓幣合計</span><strong className="font-mono">₩ {cartKrwTotal.toLocaleString()}</strong></div>
                <div className="flex justify-between text-slate-600"><span>日幣合計</span><strong className="font-mono">¥ {cartJpyTotal.toLocaleString()}</strong></div>
                <p className="text-[10px] text-slate-400">韓幣、日幣為商品原價參考；實際結帳金額以台幣為準。</p>
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep('cart')}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  ← 返回購物車
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingOrder || !currentUser?.isLoggedIn}
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-md shadow-rose-200 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                >
                  <span>{isSubmittingOrder ? '訂單儲存中…' : `確認送出團務訂單 (應付 NT$ ${finalTotal.toLocaleString()})`}</span>
                  {!isSubmittingOrder && <ArrowRight className="w-4 h-4" />}
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: SUCCESS STATE (Requirement 6: 可繼續選購其他商品) */}
          {step === 'success' && createdOrders.length > 0 && (
            <div className="py-8 text-center space-y-5">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <Check className="w-8 h-8" />
              </div>
              <div>
                <h4 className="text-xl font-bold text-slate-900">恭喜！訂單已成功建立</h4>
                <p className="text-xs text-slate-500 mt-1">
                  團長已收到您的跟團資料，我們將在官方截單後第一時間進行採購！
                </p>
              </div>

              {/* Order summary card */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-left space-y-2 text-xs max-w-md mx-auto">
                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                  <span className="text-slate-500">專屬訂單編號：</span>
                  <strong className="font-mono text-sm text-rose-600">{createdOrders.length} 筆</strong>
                </div>
                {createdOrders.map(order => <div key={order.id} className="flex justify-between items-center gap-3 py-1 border-b border-slate-200 last:border-0">
                  <span className="text-slate-700">{order.items[0]?.artist}・{order.campaign}</span>
                  <strong className="font-mono text-rose-600">{order.id} · NT$ {order.totalAmount.toLocaleString()}</strong>
                </div>)}
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">訂購人：</span>
                  <span>{createdOrders[0].customerName} ({createdOrders[0].phone})</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">社群暱稱：</span>
                  <strong className="text-rose-600">{createdOrders[0].socialNickname}</strong>
                </div>
                {createdOrders.some(order => order.bonusCardPreference) && <div className="space-y-1 border-t border-slate-200 pt-2"><p className="font-bold text-amber-900">各團務官方特典／滿額小卡</p>{createdOrders.filter(order => order.bonusCardPreference).map(order => <div key={order.id} className="rounded-lg bg-amber-50 p-2 text-[11px]"><p className="font-semibold text-slate-800">{order.items[0]?.artist}・{order.campaign}</p><p className="font-semibold text-slate-800">官方特典／滿額卡：累計應得 {order.bonusCardEntitledQuantity || 0} 張，志願：{order.bonusCardMemberOrder?.length ? order.bonusCardMemberOrder.join(' ＞ ') : '尚未填寫'}</p></div>)}</div>}
                <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                  <span className="text-slate-500">全額付款金額：</span>
                  <strong className="text-slate-900 font-mono text-sm">NT$ {createdOrders.reduce((sum, order) => sum + order.totalAmount, 0).toLocaleString()}</strong>
                </div>
                <div className="flex justify-between items-center text-slate-500 text-[11px]">
                  <span>付款方式：</span>
                  <span>{createdOrders[0].paymentChoice === 'cash_on_delivery' ? '貨付' : '轉帳'}</span>
                </div>
              </div>

              {/* Actions - Requirement 6: 可立即繼續選購其他商品 */}
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    handleCloseAndReset();
                    onNavigateToLogin();
                  }}
                  className="w-full sm:w-auto px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs sm:text-sm font-semibold shadow-xs transition-colors"
                >
                  前往會員中心查詢訂單動態 →
                </button>
                <button
                  type="button"
                  onClick={handleCloseAndReset}
                  className="w-full sm:w-auto px-5 py-2.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl text-xs font-medium"
                >
                  繼續選購其他周邊商品
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer for Cart Step */}
        {step === 'cart' && cartItems.length > 0 && (
          <div className="p-6 border-t border-slate-100 bg-slate-50/90 space-y-3">
            <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-500">
                  <span>商品小計 ({cartItems.reduce((s, i) => s + i.quantity, 0)} 件)</span>
                  <span className="font-mono font-medium">NT$ {subtotal.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>韓幣合計</span>
                  <span className="font-mono font-semibold">₩ {cartKrwTotal.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>日幣合計</span>
                  <span className="font-mono font-semibold">¥ {cartJpyTotal.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-600 font-medium">
                <span>本島運費</span>
                <span>抵台後另收</span>
              </div>
                {shippingDeductionTotal > 0 && <div className="flex justify-between text-amber-800 font-medium"><span>含運定價扣除（留作二補賣貨便運費）</span><span className="font-mono">-NT$ {shippingDeductionTotal.toLocaleString()}</span></div>}
              {shippingEnhancementFee > 0 && <div className="flex justify-between text-slate-700 font-medium"><span>加強出貨（{shippingEnhancement.label}）</span><span className="font-mono">+NT$ {shippingEnhancementFee.toLocaleString()}</span></div>}
              {walletCreditApplied > 0 && <div className="flex justify-between text-emerald-800 font-medium"><span>購物金折抵</span><span className="font-mono">-NT$ {walletCreditApplied.toLocaleString()}</span></div>}
              <div className="flex justify-between text-slate-900 text-sm font-bold pt-2 border-t border-slate-200">
                <span>全額付清總計</span>
                <span className="font-mono text-base text-rose-600">
                  NT$ {finalTotal.toLocaleString()}
                </span>
              </div>
            </div>

            <button
              type="button"
              id="start-checkout-btn"
              onClick={handleStartCheckout}
                  disabled={hasUnavailableMemberOption || hasClosedProduct}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 disabled:from-slate-300 disabled:to-slate-400 disabled:shadow-none disabled:cursor-not-allowed text-white text-sm font-bold shadow-md shadow-rose-200 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
                  <span>{hasUnavailableMemberOption ? '請先移除已下架選項' : hasClosedProduct ? '請先移除已下架商品' : '前往填寫收件資料與結帳'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
