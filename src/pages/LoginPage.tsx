import React, { useEffect, useState } from 'react';
import { 
  User, 
  Lock, 
  Mail, 
  Sparkles, 
  ArrowRight, 
  Check, 
  Gift, 
  Heart,
  Package,
  Search,
  Clock,
  ChevronRight,
  ExternalLink,
  ShieldCheck,
  Tag,
  Camera,
  Bell,
  Eye,
  EyeOff,
  FileText,
  X,
  Pencil,
} from 'lucide-react';
import { UserProfile, ActivePage, BonusCardGroupChoice, Order, OrderItem, OrderStatus, Product, ShippingBatch, WalletTransaction } from '../types';
import { MOCK_USERS } from '../data/mockData';
import { PageHeader } from '../components/PageHeader';
import { supabase } from '../lib/supabase';
import { canChooseRefundForOrder, getCampaignSecondPaymentAmount, getOrderGroupShipmentProgress, getOrderCampaignOrderedProgress, getOrderCampaignStatus, getShippingMethodLabel, groupOrderItemsByCampaign, isPaymentConfirmedByOrderStatus } from '../utils/orderUtils';
import { formatTaipeiDateTime } from '../utils/dateUtils';
import { deleteImageFromR2, prepareImageUpload, uploadImageToR2 } from '../utils/imageUpload';
import { getProductThumbnailUrl } from '../utils/productImages';
import { BonusCardChoice, BonusCardMode, formatBonusCardChoice, getBonusCardChoice, getBonusCardGroupNameLabel, getBonusCardGroups } from '../utils/bonusCards';
import { calculateBonusEntitlementEvents, isBonusOrderEligible } from '../utils/bonusEntitlements';
import { sortMembersForArtist } from '../utils/memberOrdering';

interface LoginPageProps {
  currentUser: UserProfile;
  orders: Order[];
  products: Product[];
  batches: ShippingBatch[];
  walletTransactions: WalletTransaction[];
  walletBalance: number;
  onChooseCancellationResolution: (orderId: string, resolution: 'store_credit' | 'refund_contact') => Promise<boolean>;
  onChooseCancelledItemResolution: (orderId: string, requestId: string, resolution: 'store_credit' | 'refund_contact') => Promise<boolean>;
  onUpdateOrderPreferences: (orderId: string, notes: string, bonusChoice?: BonusCardChoice, randomChoices?: Array<{ itemIndex: number; choice: 'open' | 'sealed'; preferenceOrder: string[]; tryFullSet: boolean }>, bonusGroupChoices?: Record<string, BonusCardGroupChoice>) => Promise<true | string>;
  onSetUser: (user: UserProfile) => void;
  onNavigate: (page: ActivePage) => void;
  isPasswordRecovery: boolean;
  passwordRecoveryError: string;
  onPasswordRecoveryStarted: () => void;
  onPasswordRecoveryHandled: () => void;
  onRaffleWinnerNotificationsRead: () => void;
}

const LEGACY_ORDERED_CAMPAIGN_STATUSES = new Set<OrderStatus>([
  'ordered', 'shipped_kr', 'warehouse', 'flight_transit', 'taiwan_customs_sorting', 'taiwan_sorting_completed',
  'domestic_shipping', 'shipment_completed', 'completed', 'purchased_official',
  'international_transit', 'domestic_sorting', 'shipped',
]);

const groupCustomerOrderItems = (items: OrderItem[], legacyAlreadyOrdered: boolean) => {
  const products = new Map<string, {
    productId: string;
    title: string;
    imageUrl: string;
    quantity: number;
    amount: number;
    variants: Map<string, { label: string; quantity: number; orderedQuantity: number; randomDetails: Set<string>; shipmentQuantities: Map<OrderStatus, number>; deliveryStatusQuantities: Map<OrderStatus, number> }>;
  }>();
  items.forEach(item => {
    const key = JSON.stringify([item.productId, item.title]);
    const product = products.get(key) || {
      productId: item.productId,
      title: item.title,
      imageUrl: item.imageUrl,
      quantity: 0,
      amount: 0,
      variants: new Map(),
    };
    const label = item.selectedMember?.trim() || '標準版';
    const variant = product.variants.get(label) || { label, quantity: 0, orderedQuantity: 0, randomDetails: new Set<string>(), shipmentQuantities: new Map<OrderStatus, number>(), deliveryStatusQuantities: new Map<OrderStatus, number>() };
    const orderedQuantity = typeof item.orderedQuantity === 'number'
      ? Math.max(0, Math.min(item.quantity, item.orderedQuantity))
      : legacyAlreadyOrdered ? item.quantity : 0;
    variant.quantity += item.quantity;
    variant.orderedQuantity += orderedQuantity;
    if (item.randomOpenChoice === 'sealed') variant.randomDetails.add('不代拆（原封寄出）');
    if (item.randomOpenChoice === 'open') variant.randomDetails.add(`已選代拆（志願：${item.randomPreferenceOrder?.join(' ＞ ') || '尚未設定'}）`);
    (item.shipmentProgress || []).forEach(entry => variant.shipmentQuantities.set(entry.statusCode, (variant.shipmentQuantities.get(entry.statusCode) || 0) + entry.quantity));
    if (item.deliveryStatus) variant.deliveryStatusQuantities.set(item.deliveryStatus, (variant.deliveryStatusQuantities.get(item.deliveryStatus) || 0) + item.quantity);
    product.quantity += item.quantity;
    product.amount += item.price * item.quantity;
    product.variants.set(label, variant);
    products.set(key, product);
  });
  return Array.from(products.values()).map(product => ({
    ...product,
    variants: sortMembersForArtist(items[0]?.artist, Array.from(product.variants.keys())).map(label => {
      const variant = product.variants.get(label)!;
      return { ...variant, shipmentProgress: Array.from(variant.shipmentQuantities.entries()).map(([statusCode, quantity]) => ({ statusCode, quantity })), deliveryStatuses: Array.from(variant.deliveryStatusQuantities.entries()).map(([statusCode, quantity]) => ({ statusCode, quantity })) };
    }),
  }));
};

interface RaffleWinnerNotification {
  id: string;
  raffle_id: string;
  event_title: string;
  prize_name: string;
  created_at: string;
  read_at: string | null;
}

const ORDER_FLOW_STEPS: { status: OrderStatus; label: string; badgeColor: string }[] = [
  { status: 'order_created', label: '1. 訂單成立', badgeColor: 'bg-amber-50 text-amber-800 border-amber-200' },
  { status: 'payment_verifying', label: '2. 核對完成', badgeColor: 'bg-blue-50 text-blue-800 border-blue-200' },
  { status: 'ordered', label: '3. 已下單', badgeColor: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { status: 'shipped_kr', label: '4. 已出貨', badgeColor: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
  { status: 'warehouse', label: '5. 集運倉', badgeColor: 'bg-teal-50 text-teal-800 border-teal-200' },
  { status: 'flight_transit', label: '6. 國際航班在途中', badgeColor: 'bg-sky-50 text-sky-800 border-sky-200' },
  { status: 'taiwan_customs_sorting', label: '7. 抵台品檢理貨', badgeColor: 'bg-amber-100 text-amber-900 border-amber-300 font-bold' },
  { status: 'taiwan_sorting_completed', label: '8. 理貨完畢', badgeColor: 'bg-orange-100 text-orange-900 border-orange-300 font-bold' },
  { status: 'domestic_shipping', label: '9. 配送中', badgeColor: 'bg-emerald-100 text-emerald-900 border-emerald-300 font-bold' },
  { status: 'shipment_completed', label: '10. 出貨完畢', badgeColor: 'bg-slate-100 text-slate-700 border-slate-300' },
];

const getMemberOrderVariantStatusBadges = (variant: {
  quantity: number;
  orderedQuantity: number;
  shipmentProgress: { statusCode: OrderStatus; quantity: number }[];
  deliveryStatuses: { statusCode: OrderStatus; quantity: number }[];
}) => {
  const advancedStatuses = new Set([
    ...variant.shipmentProgress.filter(progress => progress.statusCode !== 'ordered' && progress.quantity > 0).map(progress => progress.statusCode),
    ...variant.deliveryStatuses.filter(progress => progress.quantity > 0).map(progress => progress.statusCode),
  ]);
  if (advancedStatuses.size) {
    return ORDER_FLOW_STEPS
      .filter(step => advancedStatuses.has(step.status))
      .map(step => ({ key: step.status, label: step.label.replace(/^\d+\.\s*/, ''), className: 'bg-violet-50 text-violet-700' }));
  }
  const isOrdered = variant.orderedQuantity >= variant.quantity;
  const isPartiallyOrdered = variant.orderedQuantity > 0 && !isOrdered;
  return [{
    key: 'order-progress',
    label: isOrdered ? '已下單' : isPartiallyOrdered ? `部分已下單 ${variant.orderedQuantity}/${variant.quantity}` : '待下單',
    className: isOrdered ? 'bg-emerald-50 text-emerald-700' : isPartiallyOrdered ? 'bg-cyan-50 text-cyan-700' : 'bg-amber-50 text-amber-700',
  }];
};

const getFavoriteArtistLabel = () => {
  try {
    const savedArtists = localStorage.getItem('my_favorite_artists');
    if (savedArtists) {
      const parsed: unknown = JSON.parse(savedArtists);
      if (Array.isArray(parsed) && parsed.length) return parsed.join('、');
    }
  } catch {
    // Fall back to the previous single-artist setting.
  }
  return localStorage.getItem('my_favorite_artist') || 'TWICE';
};

export const LoginPage: React.FC<LoginPageProps> = ({
  currentUser,
  orders,
  products,
  batches,
  walletTransactions,
  walletBalance,
  onChooseCancellationResolution,
  onChooseCancelledItemResolution,
  onUpdateOrderPreferences,
  onSetUser,
  onNavigate,
  isPasswordRecovery,
  passwordRecoveryError,
  onPasswordRecoveryStarted,
  onPasswordRecoveryHandled,
  onRaffleWinnerNotificationsRead,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmRegistrationPassword, setConfirmRegistrationPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmRegistrationPassword, setShowConfirmRegistrationPassword] = useState(false);
  const [registrationName, setRegistrationName] = useState('');
  const [registrationPhone, setRegistrationPhone] = useState('');
  const [registrationSocialNickname, setRegistrationSocialNickname] = useState('');
  const [loginToast, setLoginToast] = useState('');
  const [loginToastType, setLoginToastType] = useState<'info' | 'success' | 'error'>('info');
  const [isSendingPasswordReset, setIsSendingPasswordReset] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [unverifiedSignupEmail, setUnverifiedSignupEmail] = useState('');
  const [pendingSignupEmail, setPendingSignupEmail] = useState(() => {
    try {
      return localStorage.getItem('pending_signup_email') || '';
    } catch {
      return '';
    }
  });
  const [signupVerificationCode, setSignupVerificationCode] = useState('');
  const [isVerifyingSignup, setIsVerifyingSignup] = useState(false);
  const [isResendingSignupCode, setIsResendingSignupCode] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pendingPasswordRecoveryEmail, setPendingPasswordRecoveryEmail] = useState('');
  const [passwordRecoveryCode, setPasswordRecoveryCode] = useState('');
  const [isVerifyingPasswordRecovery, setIsVerifyingPasswordRecovery] = useState(false);
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [selectedHistoryTab, setSelectedHistoryTab] = useState<'all' | 'unpaid' | 'transit' | 'shipping' | 'completed'>('all');
  const [reviewingOrder, setReviewingOrder] = useState<Order | null>(null);
  const [editingNotesOrderId, setEditingNotesOrderId] = useState('');
  const [draftOrderNotes, setDraftOrderNotes] = useState('');
  const [draftRandomChoices, setDraftRandomChoices] = useState<Record<number, { choice: 'open' | 'sealed'; preferenceOrder: string[]; tryFullSet: boolean }>>({});
  const [draftBonusMode, setDraftBonusMode] = useState<BonusCardMode>('preference');
  const [draftBonusOrder, setDraftBonusOrder] = useState<string[]>([]);
  const [draftBonusNotes, setDraftBonusNotes] = useState('');
  const [draftBonusGroupChoices, setDraftBonusGroupChoices] = useState<Record<string, BonusCardGroupChoice>>({});
  const [isSavingOrderNotes, setIsSavingOrderNotes] = useState(false);
  const [orderNotesMessage, setOrderNotesMessage] = useState('');
  const [resolvingOrderId, setResolvingOrderId] = useState('');
  const [resolvingCancelledItemKey, setResolvingCancelledItemKey] = useState('');
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [profileSocialNickname, setProfileSocialNickname] = useState(currentUser.socialNickname || '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const [profileSaveError, setProfileSaveError] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [raffleWinnerNotifications, setRaffleWinnerNotifications] = useState<RaffleWinnerNotification[]>([]);

  useEffect(() => {
    if (!passwordRecoveryError) return;
    setLoginToastType('error');
    setLoginToast(passwordRecoveryError);
  }, [passwordRecoveryError]);

  useEffect(() => {
    try {
      if (pendingSignupEmail) localStorage.setItem('pending_signup_email', pendingSignupEmail);
      else localStorage.removeItem('pending_signup_email');
    } catch {
      // Keep verification usable when browser storage is unavailable.
    }
  }, [pendingSignupEmail]);

  useEffect(() => {
    if (!currentUser.isLoggedIn || !currentUser.id) {
      setRaffleWinnerNotifications([]);
      return;
    }
    let active = true;
    const refreshRaffleWinnerNotifications = async () => {
      const { data, error } = await supabase
        .from('raffle_winner_notifications')
        .select('id,raffle_id,event_title,prize_name,created_at,read_at')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: false });
      if (active && !error) setRaffleWinnerNotifications((data || []) as RaffleWinnerNotification[]);
    };
    void refreshRaffleWinnerNotifications();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshRaffleWinnerNotifications();
    }, 120_000);
    window.addEventListener('focus', refreshRaffleWinnerNotifications);
    const reloadWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshRaffleWinnerNotifications();
    };
    document.addEventListener('visibilitychange', reloadWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshRaffleWinnerNotifications);
      document.removeEventListener('visibilitychange', reloadWhenVisible);
    };
  }, [currentUser.id, currentUser.isLoggedIn]);

  const markRaffleWinnerNotificationRead = async (notification: RaffleWinnerNotification) => {
    if (notification.read_at) return;
    const readAt = new Date().toISOString();
    const { error } = await supabase
      .from('raffle_winner_notifications')
      .update({ read_at: readAt })
      .eq('id', notification.id);
    if (error) return;
    setRaffleWinnerNotifications(current => current.map(item => item.id === notification.id ? { ...item, read_at: readAt } : item));
    onRaffleWinnerNotificationsRead();
  };

  const handleAvatarSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setProfileSaveError(true);
      setProfileMessage('請選擇 JPG、PNG、WebP 或 GIF 圖片，檔案不可超過 10 MB。');
      return;
    }
    if (!currentUser.id) {
      setProfileSaveError(true);
      setProfileMessage('無法確認會員帳號，請重新登入後再試。');
      return;
    }

    setIsUploadingAvatar(true);
    setProfileMessage('');
    const { blob, extension, contentType } = await prepareImageUpload(file, 512);
    const path = `member-avatars/${currentUser.id}/${crypto.randomUUID()}.${extension}`;
    let avatarUrl = '';
    try {
      avatarUrl = await uploadImageToR2(blob, path, contentType);
    } catch {
      setIsUploadingAvatar(false);
      setProfileSaveError(true);
      setProfileMessage('頭像上傳失敗，請稍後再試。');
      return;
    }

    const { error: profileError } = await supabase.auth.updateUser({ data: { avatar_url: avatarUrl } });
    setIsUploadingAvatar(false);
    if (profileError) {
      setProfileSaveError(true);
      setProfileMessage('頭像已上傳，但儲存會員資料失敗，請再試一次。');
      return;
    }
    const storageMarker = '/storage/v1/object/public/product-images/';
    const oldAvatarUrl = currentUser.avatarUrl || '';
    if (oldAvatarUrl.startsWith('https://pub-4b54d727356342b9a41a230d6e0ad769.r2.dev/')) {
      void deleteImageFromR2(oldAvatarUrl).catch(error => console.error('Previous R2 avatar cleanup failed', error));
    }
    const oldAvatarMarkerIndex = oldAvatarUrl.indexOf(storageMarker);
    if (oldAvatarMarkerIndex >= 0) {
      const oldAvatarPath = decodeURIComponent(oldAvatarUrl.slice(oldAvatarMarkerIndex + storageMarker.length));
      if (oldAvatarPath.startsWith(`member-avatars/${currentUser.id}/`) && oldAvatarPath !== path) {
        void supabase.storage.from('product-images').remove([oldAvatarPath]);
      }
    }
    onSetUser({ ...currentUser, avatarUrl });
    setProfileSaveError(false);
    setProfileMessage('會員頭像已更新。');
  };

  const handleProfileSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!profileSocialNickname.trim()) {
      setProfileSaveError(true);
      setProfileMessage('請填寫社群名稱。');
      return;
    }
    setIsSavingProfile(true);
    setProfileMessage('');
    if (profileSocialNickname.trim().toLocaleLowerCase() !== (currentUser.socialNickname || '').trim().toLocaleLowerCase()) {
      const { data: isNicknameAvailable, error: nicknameCheckError } = await supabase.rpc(
        'is_social_nickname_available',
        { p_nickname: profileSocialNickname.trim() },
      );
      if (nicknameCheckError || !isNicknameAvailable) {
        setIsSavingProfile(false);
        setProfileSaveError(true);
        setProfileMessage(nicknameCheckError ? '暱稱檢查失敗，請稍後再試。' : '這個社群名稱已有人使用，請更換後再儲存。');
        return;
      }
    }
    const { error } = await supabase.auth.updateUser({
      data: {
        social_nickname: profileSocialNickname.trim(),
      },
    });
    setIsSavingProfile(false);
    if (error) {
      setProfileSaveError(true);
      setProfileMessage(`資料儲存失敗：${error.message}`);
      return;
    }
    onSetUser({
      ...currentUser,
      socialNickname: profileSocialNickname.trim(),
    });
    setProfileSaveError(false);
    setProfileMessage('會員資料已更新；下次結帳會自動帶入。');
    setIsEditingProfile(false);
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setLoginToastType('error');
      setLoginToast('新密碼至少需要 6 個字元。');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setLoginToastType('error');
      setLoginToast('兩次輸入的新密碼不一致。');
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setLoginToastType('error');
      setLoginToast('密碼更新失敗，請重新從重設信連結進入。');
      return;
    }
    await supabase.auth.signOut();
    onPasswordRecoveryHandled();
    setPendingPasswordRecoveryEmail('');
    setPasswordRecoveryCode('');
    setNewPassword('');
    setConfirmNewPassword('');
    setLoginToastType('success');
    setLoginToast('密碼已更新，請使用新密碼登入。');
  };

  const handleForgotPassword = async (targetEmail = email) => {
    if (!targetEmail.trim()) {
      setLoginToastType('error');
      setLoginToast('請先輸入註冊信箱，再點忘記密碼。');
      return;
    }
    const normalizedEmail = targetEmail.trim();
    setEmail(normalizedEmail);
    setIsSendingPasswordReset(true);
    setLoginToastType('info');
    setLoginToast('正在寄送密碼重設信…');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, { redirectTo: window.location.origin });
      if (!error) {
        setPendingPasswordRecoveryEmail(normalizedEmail);
        setPasswordRecoveryCode('');
        setLoginToastType('info');
        setLoginToast('若此信箱已註冊，您會收到密碼重設驗證碼；請查看收件匣或垃圾郵件匣。');
        return;
      }

      const detail = error.message?.trim();
      const normalizedDetail = detail?.toLowerCase() || '';
      setLoginToastType('error');
      if (error.status === 429 || normalizedDetail.includes('rate limit') || normalizedDetail.includes('too many requests')) {
        setLoginToast('寄送次數太頻繁，請稍候再試。' + (detail ? `（${detail}）` : ''));
      } else if (normalizedDetail.includes('redirect') && (normalizedDetail.includes('not allowed') || normalizedDetail.includes('allow list'))) {
        setLoginToast('重設連結網址尚未加入允許清單，請聯絡管理員處理。');
      } else if (detail) {
        setLoginToast(`重設信寄送失敗：${detail}`);
      } else {
        setLoginToast('重設信寄送失敗，請稍後再試；若持續發生，請聯絡管理員。');
      }
    } catch (error) {
      console.error('Password reset email request failed:', error);
      setLoginToastType('error');
      const detail = error instanceof Error ? error.message : '';
      setLoginToast(detail ? `連線時無法寄出重設信：${detail}` : '連線時無法寄出重設信，請確認網路後再試。');
    } finally {
      setIsSendingPasswordReset(false);
    }
  };

  const handleVerifyPasswordRecoveryCode = async (event: React.FormEvent) => {
    event.preventDefault();
    const token = passwordRecoveryCode.replace(/\s/g, '');
    if (!pendingPasswordRecoveryEmail || !token) return;
    setIsVerifyingPasswordRecovery(true);
    setLoginToastType('info');
    setLoginToast('正在驗證重設密碼驗證碼…');
    const { data, error } = await supabase.auth.verifyOtp({
      email: pendingPasswordRecoveryEmail,
      token,
      type: 'recovery',
    });
    setIsVerifyingPasswordRecovery(false);
    if (error || !data.session) {
      setLoginToastType('error');
      setLoginToast('驗證碼錯誤或已失效。請確認輸入的信箱與驗證碼，或重新寄送。');
      return;
    }
    setLoginToastType('success');
    setLoginToast('驗證成功，請設定新密碼。');
    onPasswordRecoveryStarted();
  };

  const handleVerifySignupCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingSignupEmail || !signupVerificationCode.trim()) return;
    setIsVerifyingSignup(true);
    setLoginToastType('info');
    setLoginToast('正在驗證信箱…');
    const { data, error } = await supabase.auth.verifyOtp({
      email: pendingSignupEmail,
      token: signupVerificationCode.trim(),
      type: 'signup',
    });
    setIsVerifyingSignup(false);
    if (error || !data.user) {
      setLoginToastType('error');
      setLoginToast(error?.message.includes('expired')
        ? '驗證碼已過期，請重新寄送驗證碼。'
        : '驗證碼不正確，請確認信件中的驗證碼後再試。');
      return;
    }
    const verifiedUser = data.user;
    const role = ['asd0578236@gmail.com', 'nt860806@gmail.com'].includes((verifiedUser.email || '').toLowerCase()) ? 'admin' : 'fan';
    const metadata = verifiedUser.user_metadata || {};
    onSetUser({
      ...(role === 'admin' ? MOCK_USERS.admin : MOCK_USERS.fan),
      id: verifiedUser.id,
      name: metadata.full_name || (verifiedUser.email || '').split('@')[0],
      email: verifiedUser.email || pendingSignupEmail,
      role,
      phone: metadata.phone || '',
      socialNickname: metadata.social_nickname || '',
      isLoggedIn: true,
    });
    setPendingSignupEmail('');
    setSignupVerificationCode('');
    setPassword('');
    setLoginToastType('success');
    setLoginToast('信箱驗證成功，會員註冊完成。');
  };

  const handleResendSignupCode = async () => {
    if (!pendingSignupEmail) return;
    setIsResendingSignupCode(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email: pendingSignupEmail });
    setIsResendingSignupCode(false);
    setLoginToastType(error ? 'error' : 'info');
    setLoginToast(error
      ? `無法重新寄送驗證碼：${error.message}`
      : '驗證碼已重新寄出，請查看信箱與垃圾郵件匣。');
  };

  const handleRequestSignupCode = async () => {
    if (!unverifiedSignupEmail) return;
    setIsResendingSignupCode(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email: unverifiedSignupEmail });
    setIsResendingSignupCode(false);
    if (error) {
      setLoginToastType('error');
      setLoginToast(`無法重新寄送驗證碼：${error.message}`);
      return;
    }
    setPendingSignupEmail(unverifiedSignupEmail);
    setSignupVerificationCode('');
    setLoginToastType('info');
    setLoginToast('驗證碼已寄出，請查看信箱與垃圾郵件匣。');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegistering && password !== confirmRegistrationPassword) {
      setLoginToastType('error');
      setLoginToast('兩次輸入的密碼不一致，請確認後再註冊。');
      return;
    }
    if (isRegistering && (!registrationName.trim() || !registrationPhone.trim() || !registrationSocialNickname.trim())) {
      setLoginToastType('error');
      setLoginToast('請填寫真實姓名、手機號碼和社群暱稱。');
      return;
    }
    setLoginToastType('info');
    setLoginToast(isRegistering ? '正在建立會員…' : '正在驗證帳號…');
    try {
      if (isRegistering) {
        const { data: isNicknameAvailable, error: nicknameCheckError } = await supabase.rpc(
          'is_social_nickname_available',
          { p_nickname: registrationSocialNickname.trim() },
        );
        if (nicknameCheckError) throw nicknameCheckError;
        if (!isNicknameAvailable) {
          setLoginToastType('error');
          setLoginToast('這個社群名稱已有人使用，請更換後再註冊。');
          return;
        }
        const { data: isPhoneAvailable, error: phoneCheckError } = await supabase.rpc(
          'is_member_phone_available',
          { p_phone: registrationPhone.trim() },
        );
        if (phoneCheckError) throw phoneCheckError;
        if (!isPhoneAvailable) {
          setLoginToastType('error');
          setLoginToast('這個手機號碼已註冊會員，請使用原帳號登入。');
          return;
        }
      }
      const { data, error } = isRegistering
        ? await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              data: {
                full_name: registrationName.trim(),
                phone: registrationPhone.trim(),
                social_nickname: registrationSocialNickname.trim(),
              },
            },
          })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      if (!data.user) throw new Error('無法建立帳號，請稍後再試');
      if (isRegistering && !data.user.email_confirmed_at) {
        if (data.user.identities?.length !== 0) {
          setPendingSignupEmail(email.trim());
          setSignupVerificationCode('');
          setLoginToastType('info');
          setLoginToast(`已建立會員帳號，請輸入寄到 ${email.trim()} 的 8 位驗證碼。`);
          return;
        }
        setLoginToastType('error');
        setLoginToast('這個信箱可能已註冊。請返回登入；若忘記密碼，請使用重設密碼。');
        return;
      }
      const role = ['asd0578236@gmail.com', 'nt860806@gmail.com'].includes((data.user.email || '').toLowerCase()) ? 'admin' : 'fan';
      const metadata = data.user.user_metadata || {};
      const profile: UserProfile = {
        ...(role === 'admin' ? MOCK_USERS.admin : MOCK_USERS.fan),
        id: data.user.id,
        name: metadata.full_name || (data.user.email || '').split('@')[0],
        email: data.user.email || email,
        role,
        phone: metadata.phone || '',
        socialNickname: metadata.social_nickname || '',
        isLoggedIn: true,
      };
      onSetUser(profile);
      setPassword('');
      setLoginToastType('success');
      setLoginToast(isRegistering ? '註冊並登入成功' : '登入成功');
    } catch (error) {
      setLoginToastType('error');
      const message = error instanceof Error ? error.message : '';
      // Only show duplicate-field messages when the database reports the
      // corresponding unique constraint. Rechecking availability here can
      // falsely label a successful/partially completed signup as a duplicate
      // because its nickname has already been reserved by the signup trigger.
      const duplicateNickname = isRegistering && /member_social_nicknames_nickname_key|duplicate key value violates unique constraint.*member_social_nicknames/i.test(message);
      const duplicatePhone = isRegistering && /member_phone_numbers_phone_key|duplicate key value violates unique constraint.*member_phone_numbers/i.test(message);
      if (message === 'Invalid login credentials') {
        setUnverifiedSignupEmail('');
        setLoginToast('帳號或密碼不正確，請確認電子信箱與完整密碼。');
      }
      else if (message === 'Email not confirmed') {
        setUnverifiedSignupEmail(email.trim());
        setPendingSignupEmail(email.trim());
        setSignupVerificationCode('');
        setLoginToast('這個信箱尚未完成驗證。請輸入信件中的 8 位驗證碼；如果沒有收到，可重新寄送。');
      }
      else if (duplicateNickname) setLoginToast('這個社群名稱已有人使用，請更換後再註冊。');
      else if (duplicatePhone) setLoginToast('這個手機號碼已註冊會員，請使用原帳號登入。');
      else setLoginToast(message || '操作失敗，請稍後再試。');
    }
  };

  // 會員中心只顯示登入會員自己的訂單；團長查看全站訂單請使用後台。
  // 優先用登入信箱精確比對，只有舊訂單沒有信箱時才以電話精確比對。
  const memberEmail = currentUser.email?.trim().toLowerCase();
  const memberOrders = currentUser.isLoggedIn ? orders.filter(order => {
    if (memberEmail && order.email?.trim()) {
      return order.email.trim().toLowerCase() === memberEmail;
    }
    return Boolean(currentUser.phone && order.phone === currentUser.phone);
  }) : [];

  const filteredHistoryOrders = memberOrders.filter(o => {
    if (o.cancellationStatus && o.cancellationStatus !== 'none' && selectedHistoryTab !== 'all') return false;
    const campaignGroups = groupOrderItemsByCampaign(o.items || [], o.campaign);
    const campaignStatuses = campaignGroups.length
      ? campaignGroups.map(group => getOrderCampaignStatus(o, group.artist, group.campaign, batches))
      : [o.orderStatus];
    if (selectedHistoryTab === 'unpaid') {
      const hasPendingCampaign = campaignStatuses.some(status => status === 'order_created' || status === 'pending_payment');
      if (o.paymentStatus === 'paid' || isPaymentConfirmedByOrderStatus(o.orderStatus) || !hasPendingCampaign) return false;
    }
    if (selectedHistoryTab === 'transit' && (o.orderStatus !== 'flight_transit' && o.orderStatus !== 'shipped_kr' && o.orderStatus !== 'warehouse')) return false;
    if (selectedHistoryTab === 'shipping' && (o.orderStatus !== 'domestic_shipping' && o.orderStatus !== 'taiwan_sorting_completed' && o.orderStatus !== 'taiwan_customs_sorting')) return false;
    if (selectedHistoryTab === 'completed' && (!campaignStatuses.length || !campaignStatuses.every(status => status === 'shipment_completed' || status === 'completed'))) return false;

    if (historySearchQuery.trim()) {
      const q = historySearchQuery.toLowerCase();
      const matchId = o.id.toLowerCase().includes(q);
      const matchBatch = o.batchCode.toLowerCase().includes(q);
      const matchItem = o.items.some(i => i.title.toLowerCase().includes(q) || (i.campaign && i.campaign.toLowerCase().includes(q)));
      if (!matchId && !matchBatch && !matchItem) return false;
    }
    return true;
  });

  // 統計實際成立且尚未取消的訂單；消費額採用折抵前金額，避免購物金抵用被少算。
  const successfulMemberOrders = memberOrders.filter(order => order.orderStatus !== 'cancelled');
  const completedMemberOrderCount = successfulMemberOrders.filter(order => {
    const groups = groupOrderItemsByCampaign(order.items || [], order.campaign);
    const statuses = groups.length ? groups.map(group => getOrderCampaignStatus(order, group.artist, group.campaign, batches)) : [order.orderStatus];
    return statuses.length > 0 && statuses.every(status => status === 'shipment_completed' || status === 'completed');
  }).length;
  const totalSpent = successfulMemberOrders.reduce(
    (sum, order) => sum + (order.subtotal ?? order.totalAmount + (order.walletCreditApplied || 0)),
    0,
  );
  const ownWalletTransactions = currentUser.isLoggedIn
    ? walletTransactions.filter(transaction => transaction.ownerEmail.toLowerCase() === currentUser.email.toLowerCase())
    : [];

  const handleChooseCancellation = async (orderId: string, resolution: 'store_credit' | 'refund_contact') => {
    setResolvingOrderId(orderId);
    await onChooseCancellationResolution(orderId, resolution);
    setResolvingOrderId('');
  };

  const handleChooseCancelledItem = async (orderId: string, requestId: string, resolution: 'store_credit' | 'refund_contact') => {
    const key = `${orderId}:${requestId}`;
    setResolvingCancelledItemKey(key);
    await onChooseCancelledItemResolution(orderId, requestId, resolution);
    setResolvingCancelledItemKey('');
  };

  const getOrderStatusBadge = (status: OrderStatus) => {
    if (status === 'cancelled') return { label: '訂單已取消', badgeColor: 'bg-rose-50 text-rose-800 border-rose-200' };
    if (status === 'procuring' || status === 'confirmed') return { label: '2. 核對完成', badgeColor: 'bg-blue-50 text-blue-800 border-blue-200' };
    const step = ORDER_FLOW_STEPS.find(s => s.status === status);
    if (step) {
      return { label: step.label, badgeColor: step.badgeColor };
    }
    return { label: status, badgeColor: 'bg-slate-100 text-slate-700 border-slate-200' };
  };

  return (
    <div className="space-y-10">
      {/* 每一頁都要有頁面標題與描述 */}
      <PageHeader
        title="會員中心與歷史跟團訂單記錄"
        description="即時管理您的所有歷史跟團紀錄。"
        tag="會員專屬空間"
        actionText="前往周邊介紹"
        onActionClick={() => onNavigate('products')}
      />

      <div className="w-full px-4 sm:px-6 lg:px-8 space-y-10">
        {/* MEMBER PROFILE & LOGIN TOGGLE CARD */}
        <div className={`grid grid-cols-1 gap-6 ${currentUser.isLoggedIn ? 'lg:grid-cols-5' : 'lg:grid-cols-3'}`}>
          {/* PROFILE SUMMARY */}
          <div className={`${currentUser.isLoggedIn ? 'lg:col-span-3' : 'lg:col-span-1'} bg-gradient-to-br from-rose-50 via-white to-amber-50 p-5 sm:p-6 rounded-3xl border border-rose-200/80 shadow-xs flex flex-col justify-between space-y-5`}>
            <div className={currentUser.isLoggedIn ? 'grid grid-cols-1 items-start gap-4 lg:grid-cols-[0.85fr_0.85fr_1.4fr]' : 'space-y-4'}>
              <div className={`flex items-center gap-3 ${currentUser.isLoggedIn ? 'lg:col-span-3' : ''}`}>
                <div className="relative h-14 w-14 shrink-0">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-rose-500 to-amber-400 text-white flex items-center justify-center font-black text-xl shadow-md overflow-hidden">
                    {currentUser.avatarUrl
                      ? <img src={currentUser.avatarUrl} alt={`${currentUser.name}的會員頭像`} className="h-full w-full object-cover" />
                      : currentUser.name.slice(0, 1)}
                  </div>
                  {currentUser.isLoggedIn && (
                    <>
                      <label className="absolute -bottom-2 -right-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-slate-900 text-white shadow-sm hover:bg-rose-600" title="上傳會員頭像">
                        <Camera className="h-3.5 w-3.5" />
                        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={event => void handleAvatarSelected(event)} disabled={isUploadingAvatar} />
                      </label>
                    </>
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-slate-900">{currentUser.name}</h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white">
                      {currentUser.role === 'admin' && currentUser.isLoggedIn ? '官方團長' : currentUser.isLoggedIn ? '認證會員' : '訪客'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">{currentUser.email}</p>
                </div>
                {currentUser.isLoggedIn && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileSocialNickname(currentUser.socialNickname || '');
                      setProfileMessage('');
                      setIsEditingProfile(value => !value);
                    }}
                    className="ml-auto shrink-0 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                  >
                    {isEditingProfile ? '收起' : '編輯資料'}
                  </button>
                )}
              </div>

              {isEditingProfile && currentUser.isLoggedIn && (
                <form onSubmit={handleProfileSave} className="space-y-3 rounded-2xl border border-rose-200 bg-white/90 p-4 lg:col-span-3 lg:max-w-xl">
                  <h4 className="text-sm font-bold text-slate-900">編輯會員資料</h4>
                  <label className="block text-xs font-semibold text-slate-700">社群名稱 *
                    <input type="text" required value={profileSocialNickname} onChange={event => setProfileSocialNickname(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-rose-500" autoComplete="nickname" />
                  </label>
                  <p className="text-[11px] text-slate-500">姓名、手機號碼和登入信箱目前不可修改。</p>
                  <button type="submit" disabled={isSavingProfile} className="w-full rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50">
                    {isSavingProfile ? '儲存中…' : '儲存會員資料'}
                  </button>
                </form>
              )}
              {isUploadingAvatar && <p className="text-xs font-semibold text-slate-500 lg:col-span-3">頭像上傳中…</p>}
              {profileMessage && <p className={`text-xs font-semibold lg:col-span-3 ${profileSaveError ? 'text-rose-700' : 'text-emerald-700'}`}>{profileMessage}</p>}

              {currentUser.isLoggedIn ? <>
              {/* Stats overview */}
              <div className="grid grid-cols-2 gap-2.5 pt-2 lg:col-span-2">
                <div className="p-3 bg-white/80 rounded-2xl border border-rose-100 shadow-2xs">
                  <span className="text-[11px] text-slate-500 block">累積歷史訂單</span>
                  <span className="text-lg font-bold text-slate-900 font-mono">
                    {successfulMemberOrders.length} <span className="text-xs font-normal text-slate-400">筆</span>
                  </span>
                </div>
                <div className="p-3 bg-white/80 rounded-2xl border border-rose-100 shadow-2xs">
                  <span className="text-[11px] text-slate-500 block">帳號認證狀態</span>
                  <div className="flex items-center gap-1 mt-1 text-emerald-600 font-bold text-sm">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    <span>正式啟用</span>
                  </div>
                </div>
              </div>

              <div className="p-3 bg-white/70 rounded-2xl border border-rose-100 space-y-1.5 text-xs text-slate-600 lg:col-span-1 lg:mt-2">
                <div className="flex justify-between">
                  <span>累計消費金額：</span>
                  <strong className="font-mono text-slate-900">NT$ {totalSpent.toLocaleString()}</strong>
                </div>
                <div className="flex justify-between">
                  <span>專屬本命藝人：</span>
                  <strong className="text-rose-600 font-bold">
                    {getFavoriteArtistLabel()}
                  </strong>
                </div>
              </div>
              </> : <div className="rounded-2xl border border-slate-200 bg-white/80 p-4 text-xs leading-relaxed text-slate-600">
                登入會員後即可查看您的歷史訂單、消費紀錄與購物金。
              </div>}
              {currentUser.isLoggedIn && <button type="button" onClick={() => supabase.auth.signOut()} className="justify-self-start px-4 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 lg:col-span-3">登出會員帳號</button>}
            </div>

          </div>

          {currentUser.isLoggedIn && (
            <section className="lg:col-span-2 self-start rounded-3xl border border-amber-200 bg-amber-50/80 p-5 sm:p-6 shadow-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="font-bold text-slate-700">會員購物金</span>
                <strong className="text-xl font-mono text-amber-800">NT$ {walletBalance.toLocaleString()}</strong>
              </div>
              <details className="mt-4 border-t border-amber-200 pt-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-slate-700">
                  <span>購物金異動明細（{ownWalletTransactions.length}）</span>
                  <span className="text-amber-800" aria-hidden="true">⌄</span>
                </summary>
                <div className="mt-3 space-y-3">
                  <p className="text-xs text-slate-500">購物金可於下次結帳折抵；退款需自行聯繫官方帳號。</p>
                  {ownWalletTransactions.length > 0 ? (
                    <div className="space-y-2">
                      {ownWalletTransactions.map(transaction => (
                        <div key={transaction.id} className="flex justify-between gap-3 border-t border-amber-200/70 pt-2 text-xs">
                          <span className="text-slate-600">{transaction.description}{transaction.orderId ? ` · ${transaction.orderId}` : ''}</span>
                          <strong className={`shrink-0 ${transaction.amount > 0 ? 'text-emerald-700' : 'text-slate-700'}`}>{transaction.amount > 0 ? '+' : ''}{transaction.amount.toLocaleString()}</strong>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-xs text-slate-500">目前沒有購物金異動紀錄。</p>}
                </div>
              </details>
            </section>
          )}

          {/* LOGIN / ACCOUNT DETAILS FORM */}
          {(isPasswordRecovery || !currentUser.isLoggedIn) && <div className="lg:col-span-2 bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {isPasswordRecovery ? '設定新密碼' : pendingPasswordRecoveryEmail ? '驗證重設密碼' : pendingSignupEmail ? '完成信箱驗證' : isRegistering ? '註冊會員' : '會員帳號登入'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isPasswordRecovery ? '請輸入並確認新的登入密碼。' : pendingPasswordRecoveryEmail ? `已寄送驗證碼至 ${pendingPasswordRecoveryEmail}，請輸入信件中的驗證碼。` : pendingSignupEmail ? `已寄送驗證碼至 ${pendingSignupEmail}，請輸入信件中的驗證碼。` : isRegistering ? '請先填寫會員基本資料，之後下訂時會自動帶入。' : '登入後可自動記錄歷史跟團訂單，無須每次輸入基本資料。'}
                  </p>
                </div>
                <span className="text-xs text-rose-600 font-semibold bg-rose-50 px-2.5 py-1 rounded-full border border-rose-100">
                  100% 官方正品
                </span>
              </div>

              {loginToast && (
                <div className={`p-3 border rounded-xl text-xs font-semibold flex items-center gap-2 ${loginToastType === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : loginToastType === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-blue-50 border-blue-200 text-blue-800'}`}>
                  {loginToastType === 'error' ? <span className="w-4 text-center font-black">!</span> : <Check className="w-4 h-4" />}
                  <span>{loginToast}</span>
                </div>
              )}

              {unverifiedSignupEmail && !pendingSignupEmail && !isPasswordRecovery && (
                <button
                  type="button"
                  disabled={isResendingSignupCode}
                  onClick={() => void handleRequestSignupCode()}
                  className="w-full rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                >
                  {isResendingSignupCode ? '重新寄送中…' : '重新寄送信箱驗證碼'}
                </button>
              )}

              {isPasswordRecovery && <form onSubmit={handlePasswordUpdate} className="space-y-4 pt-1">
                <label className="block text-xs font-bold text-slate-700">新密碼
                  <input type="password" required minLength={6} autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="mt-1 w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:outline-rose-500" />
                </label>
                <label className="block text-xs font-bold text-slate-700">再次輸入新密碼
                  <input type="password" required minLength={6} autoComplete="new-password" value={confirmNewPassword} onChange={e => setConfirmNewPassword(e.target.value)} className="mt-1 w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:outline-rose-500" />
                </label>
                <button type="submit" className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold rounded-xl">儲存新密碼</button>
              </form>}

              {pendingPasswordRecoveryEmail && !isPasswordRecovery && <form onSubmit={handleVerifyPasswordRecoveryCode} className="space-y-4 pt-1">
                <label className="block text-xs font-bold text-slate-700">
                  密碼重設驗證碼
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    placeholder="請輸入重設信中的驗證碼"
                    value={passwordRecoveryCode}
                    onChange={event => setPasswordRecoveryCode(event.target.value.replace(/\s/g, ''))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-4 py-3 text-center font-mono text-lg tracking-[0.3em] focus:outline-rose-500"
                  />
                </label>
                <button type="submit" disabled={isVerifyingPasswordRecovery} className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50">
                  {isVerifyingPasswordRecovery ? '驗證中…' : '確認驗證碼'}
                </button>
                <div className="flex items-center justify-between text-xs">
                  <button type="button" disabled={isSendingPasswordReset} onClick={() => void handleForgotPassword(pendingPasswordRecoveryEmail)} className="font-semibold text-rose-600 hover:underline disabled:opacity-50">
                    {isSendingPasswordReset ? '重新寄送中…' : '重新寄送驗證碼'}
                  </button>
                  <button type="button" onClick={() => { setPendingPasswordRecoveryEmail(''); setPasswordRecoveryCode(''); setLoginToast(''); }} className="text-slate-500 hover:underline">
                    返回登入
                  </button>
                </div>
              </form>}

              {pendingSignupEmail && !isPasswordRecovery && <form onSubmit={handleVerifySignupCode} className="space-y-4 pt-1">
                <label className="block text-xs font-bold text-slate-700">
                  信箱驗證碼
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    placeholder="請輸入信件中的驗證碼"
                    value={signupVerificationCode}
                    onChange={event => setSignupVerificationCode(event.target.value.replace(/\s/g, ''))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-4 py-3 text-center font-mono text-lg tracking-[0.3em] focus:outline-rose-500"
                  />
                </label>
                <button type="submit" disabled={isVerifyingSignup} className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50">
                  {isVerifyingSignup ? '驗證中…' : '確認驗證碼'}
                </button>
                <div className="flex items-center justify-between text-xs">
                  <button type="button" disabled={isResendingSignupCode} onClick={() => void handleResendSignupCode()} className="font-semibold text-rose-600 hover:underline disabled:opacity-50">
                    {isResendingSignupCode ? '重新寄送中…' : '重新寄送驗證碼'}
                  </button>
                  <button type="button" onClick={() => { setPendingSignupEmail(''); setSignupVerificationCode(''); setLoginToast(''); }} className="text-slate-500 hover:underline">
                    返回註冊
                  </button>
                </div>
              </form>}

              {!pendingSignupEmail && !pendingPasswordRecoveryEmail && !isPasswordRecovery && <form onSubmit={handleSubmit} className="space-y-4 pt-1">
                {isRegistering && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block text-xs font-bold text-slate-700">
                      真實姓名 <span className="text-rose-500">*</span>
                      <input
                        type="text"
                        required
                        autoComplete="name"
                        placeholder="請填寫與取件證件相符的姓名"
                        value={registrationName}
                        onChange={event => setRegistrationName(event.target.value)}
                        className="mt-1 w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                      />
                    </label>
                    <label className="block text-xs font-bold text-slate-700">
                      手機號碼 <span className="text-rose-500">*</span>
                      <input
                        type="tel"
                        required
                        autoComplete="tel"
                        placeholder="例：0912345678"
                        value={registrationPhone}
                        onChange={event => setRegistrationPhone(event.target.value)}
                        className="mt-1 w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                      />
                    </label>
                    <label className="block text-xs font-bold text-slate-700 sm:col-span-2">
                      社群暱稱（LINE 社群暱稱優先／IG／Threads 擇一） <span className="text-rose-500">*</span>
                      <input
                        type="text"
                        required
                        autoComplete="nickname"
                        placeholder="例：@once_mina97 或佩儀"
                        value={registrationSocialNickname}
                        onChange={event => setRegistrationSocialNickname(event.target.value)}
                        className="mt-1 w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                      />
                    </label>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      電子信箱 (Email)
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        placeholder="once.fan@example.com"
                        value={email}
                        onChange={e => setEmail(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      帳號密碼
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={isRegistering ? 6 : undefined}
                        autoComplete={isRegistering ? 'new-password' : 'current-password'}
                        placeholder="••••••••"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        className="w-full pl-9 pr-11 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(visible => !visible)}
                        aria-label={showPassword ? '隱藏密碼' : '顯示密碼'}
                        title={showPassword ? '隱藏密碼' : '顯示密碼'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  {isRegistering && <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      確認密碼
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showConfirmRegistrationPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        placeholder="請再次輸入密碼"
                        value={confirmRegistrationPassword}
                        onChange={e => setConfirmRegistrationPassword(e.target.value)}
                        className="w-full pl-9 pr-11 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmRegistrationPassword(visible => !visible)}
                        aria-label={showConfirmRegistrationPassword ? '隱藏確認密碼' : '顯示確認密碼'}
                        title={showConfirmRegistrationPassword ? '隱藏確認密碼' : '顯示確認密碼'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                      >
                        {showConfirmRegistrationPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>}
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" defaultChecked className="rounded text-rose-600 focus:ring-rose-500" />
                    <span>保持登入狀態並同步記錄歷史訂單</span>
                  </label>
                  <button type="button" disabled={isSendingPasswordReset} onClick={() => void handleForgotPassword()} className="text-rose-600 hover:underline disabled:opacity-60 disabled:cursor-wait">
                    {isSendingPasswordReset ? '寄送中…' : '忘記密碼？'}
                  </button>
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2"
                >
                  <span>{isRegistering ? '建立會員帳號' : '安全登入'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>}
            </div>

            {!isPasswordRecovery && !pendingSignupEmail && <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <button type="button" className="text-rose-600 font-semibold hover:underline" onClick={() => { setIsRegistering(!isRegistering); setLoginToast(''); }}>
                {isRegistering ? '已有帳號？返回登入' : '還沒有帳號？立即註冊'}
              </button>
            </div>}
          </div>}
        </div>

        {currentUser.isLoggedIn && raffleWinnerNotifications.length > 0 && (
          <section className="rounded-3xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-5 shadow-xs sm:p-6" aria-label="抽獎中獎通知">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/80 pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-100 text-amber-700"><Bell className="h-5 w-5" /></span>
                <div><h3 className="font-bold text-slate-900">抽獎中獎通知</h3><p className="mt-0.5 text-xs text-slate-600">恭喜您！抽獎結果會保存在這裡。</p></div>
              </div>
              {raffleWinnerNotifications.some(notification => !notification.read_at) && <span className="rounded-full bg-rose-600 px-2.5 py-1 text-xs font-bold text-white">新通知 {raffleWinnerNotifications.filter(notification => !notification.read_at).length}</span>}
            </div>
            <div className="space-y-2">
              {raffleWinnerNotifications.map(notification => <article key={notification.id} className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${notification.read_at ? 'border-amber-100 bg-white' : 'border-amber-300 bg-amber-50/80'}`}>
                <div className="flex min-w-0 items-start gap-3">
                  <Gift className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                  <div className="min-w-0"><p className="font-bold text-slate-900">恭喜您獲得「{notification.prize_name}」</p><p className="mt-0.5 truncate text-sm text-slate-600">活動：{notification.event_title}</p><p className="mt-1 text-xs text-slate-400">{formatTaipeiDateTime(notification.created_at)}</p></div>
                </div>
                {!notification.read_at && <button type="button" onClick={() => void markRaffleWinnerNotificationRead(notification)} className="shrink-0 self-start rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 sm:self-center">我知道了</button>}
              </article>)}
            </div>
          </section>
        )}

        {/* MEMBER HISTORICAL ORDERS SECTION (Requirement 3: 會員可以記錄所有歷史訂單) */}
        <section className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold border border-rose-200/80">
                <Package className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900 tracking-tight">
                  會員歷史跟團訂單記錄
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  已完整記錄您在此帳號下的所有歷史訂購、批次物流進度與付款核款狀態
                </p>
              </div>
            </div>

            <span className="text-xs font-mono font-bold bg-slate-100 px-3 py-1.5 rounded-xl text-slate-700 self-start sm:self-auto">
              共計 {successfulMemberOrders.length} 筆成功訂單
            </span>
          </div>

          {/* Search & Filter Tabs */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all', label: `全部訂單 (${successfulMemberOrders.length})` },
                { id: 'unpaid', label: '待付款/對帳' },
                { id: 'transit', label: '國際配送中' },
                { id: 'shipping', label: '抵台二補/寄件' },
                { id: 'completed', label: `已完成訂單 (${completedMemberOrderCount})` },
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedHistoryTab(tab.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    selectedHistoryTab === tab.id
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="搜尋訂單編號或周邊名稱..."
                value={historySearchQuery}
                onChange={e => setHistorySearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-rose-500"
              />
            </div>
          </div>

          {/* Orders List */}
          {filteredHistoryOrders.length === 0 ? (
            <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-slate-200 space-y-3">
              <Package className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-800">尚無符合的歷史訂單</h4>
                <p className="text-xs text-slate-500">
                  您目前還沒有這種類別的跟團訂單，快去周邊專區挑選心儀藝人的周邊吧！
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('products')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors"
              >
                <span>瀏覽現正進行中團務</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredHistoryOrders.map(order => {
                const orderCampaignGroups = groupOrderItemsByCampaign(order.items, order.campaign);
                const bonusChoice = getBonusCardChoice(order);
                const orderArtist = order.items[0]?.artist || '';
                const orderCampaign = order.items[0]?.campaign || order.campaign || '';
                const allBonusGroups = getBonusCardGroups(products, orderArtist, orderCampaign);
                const bonusGroups = allBonusGroups.filter(group => (group.fulfillmentMode || 'preference') === 'preference');
                const bonusGroupProgress = allBonusGroups.flatMap(group => {
                  const hasEligibleItem = order.items.some(item => item.artist === orderArtist && item.campaign === orderCampaign && group.eligibleProductIds.includes(item.productId));
                  if (!hasEligibleItem) return [];
                  const events = calculateBonusEntitlementEvents(memberOrders, group, orderArtist, orderCampaign);
                  const current = events.find(event => event.orderId === order.id);
                  const previousTrigger = events.filter(event => event.newlyEntitledQuantity > 0 && event.orderId !== order.id && event.triggerOrderCreatedAt <= order.createdAt).at(-1);
                  const savedSnapshot = order.bonusCardGroupEntitlementSnapshots?.[group.id];
                  const newlyEntitledQuantity = current?.newlyEntitledQuantity ?? savedSnapshot?.newlyEntitledQuantity ?? order.bonusCardGroupChoices?.[group.id]?.entitledQuantity ?? 0;
                  return [{ group, current, previousTrigger, savedSnapshot, newlyEntitledQuantity, eligible: isBonusOrderEligible(order, orderArtist, orderCampaign) }];
                });
                const editableBonusGroups = bonusGroupProgress.filter(progress => (progress.group.fulfillmentMode || 'preference') === 'preference' && progress.newlyEntitledQuantity > 0).map(progress => progress.group);
                const hasBonusCardChoice = Boolean(bonusGroupProgress.length || order.bonusCardGroupEntitlementSnapshots && Object.keys(order.bonusCardGroupEntitlementSnapshots).length || order.bonusCardGroupChoices && Object.keys(order.bonusCardGroupChoices).length || order.bonusCardPreference || order.bonusCardMode || order.bonusCardEntitledQuantity != null || order.bonusCardMemberOrder?.length || order.pobPreference || order.items.some(item => item.pobPreference?.trim()));
                const hasBonusCardConfig = bonusGroups.length > 0;
                const campaignStatuses = orderCampaignGroups.map(group =>
                  getOrderCampaignStatus(order, group.artist, group.campaign, batches),
                );
                const editableBeforeOrderedStatuses: OrderStatus[] = ['order_created', 'pending_payment', 'payment_verifying', 'paid_verifying', 'confirmed', 'procuring'];
                const canEditOrderNotes = !order.cancellationStatus || order.cancellationStatus === 'none'
                  ? editableBeforeOrderedStatuses.includes(order.orderStatus) && campaignStatuses.every(status => editableBeforeOrderedStatuses.includes(status))
                  : false;
                const bonusAllocationLocked = order.items.some(item => products.some(product => product.id === item.productId && (product.bonusCardAllocation?.lockedAt || product.bonusCardGroups?.some(group => Boolean(group.allocation?.lockedAt)))));
                const randomAllocationLockedItems = new Set(order.items.flatMap((item, itemIndex) => products.some(product => product.id === item.productId && product.randomAllocationLockedAt) ? [itemIndex] : []));
                const isBeforePaymentVerification = campaignStatuses.every(status =>
                  status === 'order_created' || status === 'pending_payment',
                );
                const orderCurrencyTotals = order.items.reduce((totals, item) => {
                  const product = products.find(candidate => candidate.id === item.productId);
                  totals.krw += (item.krwPrice ?? product?.krwPrice ?? 0) * item.quantity;
                  totals.jpy += (item.jpyPrice ?? product?.jpyPrice ?? 0) * item.quantity;
                  return totals;
                }, { krw: 0, jpy: 0 });
                const orderReleaseDates = Array.from(new Set(order.items.map(item => {
                  const product = products.find(candidate => candidate.id === item.productId);
                  return product?.releaseDateText?.trim() || item.releaseDateText?.trim() || '';
                }).filter(Boolean)));
                return (
                  <div
                    key={order.id}
                    className="p-4 sm:p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-rose-200 transition-all shadow-xs space-y-4"
                  >
                    {/* Header: Order ID, Date, Campaign, Status */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono font-bold text-sm text-slate-900">
                          {order.id}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">
                          {formatTaipeiDateTime(order.createdAt)}
                        </span>
                        {order.campaign && (
                          <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">
                            {order.campaign}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {canEditOrderNotes && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNotesOrderId(order.id);
                              setDraftOrderNotes(order.notes || '');
                              setDraftBonusMode(bonusChoice.mode);
                              setDraftBonusOrder(bonusChoice.memberOrder);
                              setDraftBonusNotes(bonusChoice.notes);
                              setDraftBonusGroupChoices(Object.fromEntries(editableBonusGroups.map(group => {
                                const saved = order.bonusCardGroupChoices?.[group.id];
                                const fallback = group.id.startsWith('legacy-') ? {
                                  groupName: group.name, entitledQuantity: order.bonusCardEntitledQuantity || 0,
                                  mode: bonusChoice.mode, memberOrder: bonusChoice.memberOrder, notes: bonusChoice.notes,
                                } as BonusCardGroupChoice : { groupName: group.name, entitledQuantity: 0, mode: 'preference' as const, memberOrder: [], notes: '' };
                                return [group.id, saved || fallback];
                              })));
                              setDraftRandomChoices(Object.fromEntries(order.items.flatMap((item, itemIndex) => products.some(product => product.id === item.productId && product.is_random_item) ? [[itemIndex, { choice: item.randomOpenChoice || 'open', preferenceOrder: item.randomPreferenceOrder || [], tryFullSet: Boolean(item.randomTryFullSet) }]] : [])));
                              setOrderNotesMessage('');
                            }}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            修改備註／特典
                          </button>
                        )}
                        <button type="button" onClick={() => setReviewingOrder(order)} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50">
                          <FileText className="h-3.5 w-3.5" />
                          查看下單明細
                        </button>
                      </div>
                      {orderReleaseDates.length > 0 && (
                        <span className="text-xs sm:text-sm font-semibold text-slate-600 sm:text-right">
                          官方出貨日期：{orderReleaseDates.join('、')}
                        </span>
                      )}

                    </div>

                        {bonusGroupProgress.some(progress => progress.newlyEntitledQuantity > 0) && <div className="-mt-2 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{bonusGroupProgress.filter(progress => progress.newlyEntitledQuantity > 0).map(({ group, current, previousTrigger, savedSnapshot, newlyEntitledQuantity }) => { const snapshot = current?.snapshot || savedSnapshot; const choice = order.bonusCardGroupChoices?.[group.id]; const earned = snapshot?.earnedQuantitySnapshot ?? previousTrigger?.earnedQuantitySnapshot ?? 0; const modeLabel = choice?.mode === 'all_members' ? '｜全成員' : choice?.mode === 'sealed' ? '｜不代拆' : ''; const result = choice?.receivedMembers?.length ? `配卡 ${choice.receivedMembers.join('、')}` : `志願 ${choice?.memberOrder?.join('>') || '尚未填寫'}`; return <div key={group.id}><p>特典累計 {earned} 張（本單 +{newlyEntitledQuantity}）｜{result}{modeLabel}</p><details className="mt-1 font-normal"><summary className="cursor-pointer">特典紀錄</summary><div className="mt-1 space-y-1">{snapshot && <p>累計金額 {snapshot.cumulativeAmountSnapshot}／累計件數 {snapshot.cumulativeQuantitySnapshot}／累計應得 {snapshot.earnedQuantitySnapshot} 張</p>}<p>原始志願：{choice?.memberOrder?.join('>') || '尚未填寫'}</p><ol className="space-y-1">{(choice?.allocationHistory || []).map(entry => <li key={entry.id}>{entry.kind === 'manual' ? '人工更正' : '系統分配'}・{new Date(entry.createdAt).toLocaleString('zh-TW')}：{entry.previousMembers.length ? `${entry.previousMembers.join('、')} → ` : ''}{entry.nextMembers.join('、') || '未配到'}</li>)}</ol>{choice?.pendingEntitlementReview && <p className="font-bold text-orange-800">待確認：應得 {choice.pendingEntitlementReview.previousEntitledQuantity} → {choice.pendingEntitlementReview.proposedEntitledQuantity} 張</p>}</div></details></div>; })}</div>}

                    {editingNotesOrderId === order.id && canEditOrderNotes && (
                      <section className="space-y-3 rounded-2xl border border-rose-100 bg-rose-50/40 p-4">
                        <div>
                          <h4 className="text-sm font-bold text-slate-800">修改訂單備註／特典設定</h4>
                          <p className="mt-1 text-xs text-slate-500">訂單進入已下單狀態後無法修改；後台鎖定分配後，對應志願也會停用。</p>
                        </div>
                        <label className="block space-y-1.5 text-xs font-bold text-slate-700">
                          <span>訂單備註</span>
                        <textarea
                          value={draftOrderNotes}
                          onChange={event => setDraftOrderNotes(event.target.value)}
                          rows={3}
                          maxLength={2000}
                          placeholder="輸入要提供給團長的備註"
                          className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
                        />
                        </label>
                        {(hasBonusCardConfig || hasBonusCardChoice) && <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3"><p className="text-xs font-bold text-amber-950">各組滿額卡模式與志願</p>{editableBonusGroups.length === 0 && <p className="text-[11px] text-slate-600">本單沒有新增應得張數。累計進度請參考上方；只有觸發新增張數的訂單可以編輯志願。</p>}{editableBonusGroups.map(group => {
                          const choice = draftBonusGroupChoices[group.id] || { groupName: group.name, entitledQuantity: 0, mode: 'preference' as const, memberOrder: [], notes: '' };
                          const locked = Boolean(group.allocation?.lockedAt || (group.id.startsWith('legacy-') && bonusAllocationLocked));
                          const updateChoice = (updates: Partial<BonusCardGroupChoice>) => setDraftBonusGroupChoices(current => ({ ...current, [group.id]: { ...choice, ...updates } }));
                          return <div key={group.id} className="space-y-2 rounded-lg border border-amber-200 bg-white/70 p-2">{group.name !== '舊制特典組' && <p className="text-[11px] font-bold text-amber-950">{group.name}</p>}<p className="text-[11px] font-semibold text-amber-900">官方特典／滿額卡：累計應得 {choice.entitledQuantity} 張，志願：{choice.memberOrder?.length ? choice.memberOrder.join(' ＞ ') : '尚未填寫'}</p>{group.imageUrl && <img src={group.imageUrl} alt={`${group.name}特典`} className="max-h-32 rounded-lg border object-contain" />}{group.description && <p className="whitespace-pre-wrap text-[10px] text-slate-600">{group.description}</p>}{locked && <p className="text-[10px] font-semibold text-rose-700">此特典組分配已鎖定，志願不可修改。</p>}<div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{([['preference', '排志願序'], ...(group.allowAllMembers === false ? [] : [['all_members', '全成員'] as const]), ...(group.allowSealed === false ? [] : [['sealed', '不代拆（可排志願）'] as const])] as const).map(([mode, label]) => <button key={mode} type="button" disabled={locked} onClick={() => updateChoice({ mode })} className={`rounded-lg border px-2 py-2 text-[10px] font-bold disabled:opacity-50 ${choice.mode === mode ? 'border-rose-400 bg-white text-rose-700' : 'border-slate-200 bg-white text-slate-600'}`}>{label}</button>)}</div><p className="text-[10px] text-slate-600">{choice.mode === 'all_members' ? '全成員配發仍需保留完整順位供核對' : group.preferenceRequired === false ? '志願選填' : '需完成全員志願'}・目前：{choice.memberOrder?.join(' ＞ ') || '尚未選擇'}</p><div className="flex justify-end"><button type="button" disabled={locked || !(choice.memberOrder?.length)} onClick={() => updateChoice({ memberOrder: [] })} className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-amber-900 disabled:opacity-50">全部重來</button></div><div className="grid grid-cols-3 gap-1.5">{sortMembersForArtist(orderArtist, group.members).map(member => { const index = choice.memberOrder?.indexOf(member) ?? -1; return <button key={member} type="button" disabled={locked} onClick={() => updateChoice({ memberOrder: index >= 0 ? (choice.memberOrder || []).filter(value => value !== member) : (choice.memberOrder || []).length < group.members.length ? [...(choice.memberOrder || []), member] : choice.memberOrder })} className={`flex items-center justify-between rounded-lg border px-2 py-2 text-[10px] font-bold disabled:opacity-50 ${index >= 0 ? 'border-amber-400 bg-white text-amber-900' : 'border-slate-200 bg-white text-slate-600'}`}><span>{member}</span><span>{index >= 0 ? index + 1 : ''}</span></button>; })}</div>{choice.mode === 'sealed' && <label className="block text-[10px] font-semibold text-slate-700">包裝備註（選填）<input maxLength={500} disabled={locked} value={choice.notes || ''} onChange={event => updateChoice({ notes: event.target.value })} className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs disabled:opacity-50" /></label>}</div>;
                        })}</div>}
                        {order.items.map((item, itemIndex) => {
                          const product = products.find(candidate => candidate.id === item.productId);
                          if (!product?.is_random_item) return null;
                          const choice = draftRandomChoices[itemIndex] || { choice: item.randomOpenChoice || 'open', preferenceOrder: item.randomPreferenceOrder || [], tryFullSet: Boolean(item.randomTryFullSet) };
                          const members = sortMembersForArtist(orderArtist, product.memberOptions || []);
                          const locked = randomAllocationLockedItems.has(itemIndex);
                          return <div key={`${item.productId}-${itemIndex}`} className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3">
                            <div className="text-xs font-bold text-violet-950">{item.title}・{item.selectedMember || '標準版'} × {item.quantity}</div>
                            {locked && <p className="text-[10px] font-semibold text-rose-700">此隨機商品分配已鎖定，代拆與志願不可修改。</p>}
                            <div className="flex flex-wrap gap-2">{([['open', '已選代拆（依志願配給）'], ['sealed', '不代拆（原封寄出）']] as const).map(([value, label]) => <button key={value} type="button" disabled={locked} onClick={() => setDraftRandomChoices(prev => ({ ...prev, [itemIndex]: { ...choice, choice: value, preferenceOrder: value === 'sealed' ? [] : choice.preferenceOrder } }))} className={`rounded-lg border px-3 py-2 text-[10px] font-bold disabled:opacity-50 ${choice.choice === value ? 'border-violet-500 bg-white text-violet-800' : 'border-slate-200 bg-white text-slate-600'}`}>{label}</button>)}</div>
                            {choice.choice === 'open' && <><div className="flex justify-end"><button type="button" disabled={locked || choice.preferenceOrder.length === 0} onClick={() => setDraftRandomChoices(prev => ({ ...prev, [itemIndex]: { ...choice, preferenceOrder: [] } }))} className="rounded-lg border border-violet-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-violet-900 disabled:opacity-50">全部重來</button></div><div className="grid grid-cols-3 gap-1.5">{members.map(member => { const index = choice.preferenceOrder.indexOf(member); return <button key={member} type="button" disabled={locked} onClick={() => setDraftRandomChoices(prev => ({ ...prev, [itemIndex]: { ...choice, preferenceOrder: index >= 0 ? choice.preferenceOrder.filter(value => value !== member) : choice.preferenceOrder.length < members.length ? [...choice.preferenceOrder, member] : choice.preferenceOrder } }))} className={`flex items-center justify-between rounded-lg border px-2 py-2 text-[10px] font-bold disabled:opacity-50 ${index >= 0 ? 'border-violet-400 bg-white text-violet-900' : 'border-slate-200 bg-white text-slate-600'}`}><span>{member}</span><span>{index >= 0 ? index + 1 : ''}</span></button>; })}</div><p className="text-[10px] text-slate-600">代拆志願：{choice.preferenceOrder.join(' ＞ ') || '尚未選擇'}</p>{item.quantity >= (product.set_size || 999) && <label className="inline-flex items-center gap-2 text-[10px] font-semibold text-violet-900"><input type="checkbox" disabled={locked} checked={choice.tryFullSet} onChange={event => setDraftRandomChoices(prev => ({ ...prev, [itemIndex]: { ...choice, tryFullSet: event.target.checked } }))} />數量足一套時，盡量安排完整一套</label>}</>}
                          </div>;
                        })}
                        {orderNotesMessage && <p className="text-xs font-semibold text-rose-700">{orderNotesMessage}</p>}
                        <div className="flex justify-end gap-2">
                          <button type="button" disabled={isSavingOrderNotes} onClick={() => { setEditingNotesOrderId(''); setOrderNotesMessage(''); }} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 disabled:opacity-50">取消</button>
                          <button
                            type="button"
                            disabled={isSavingOrderNotes || editableBonusGroups.some(group => {
                              const choice = draftBonusGroupChoices[group.id];
                              const locked = Boolean(group.allocation?.lockedAt || (group.id.startsWith('legacy-') && bonusAllocationLocked));
                              return !locked && group.preferenceRequired !== false && (choice?.memberOrder?.length !== group.members.length || new Set(choice?.memberOrder || []).size !== group.members.length);
                            }) || order.items.some((item, itemIndex) => {
                              const product = products.find(candidate => candidate.id === item.productId);
                              const choice = draftRandomChoices[itemIndex] || { choice: item.randomOpenChoice || 'open', preferenceOrder: item.randomPreferenceOrder || [] };
                              const members = sortMembersForArtist(orderArtist, product?.memberOptions || []);
                              return Boolean(product?.is_random_item && choice.choice === 'open' && !randomAllocationLockedItems.has(itemIndex) && members.length > 0 && (choice.preferenceOrder.length !== members.length || new Set(choice.preferenceOrder).size !== members.length));
                            })}
                            onClick={async () => {
                              setIsSavingOrderNotes(true);
                              setOrderNotesMessage('');
                              try {
                                const randomChoices = (Object.entries(draftRandomChoices) as [string, { choice: 'open' | 'sealed'; preferenceOrder: string[]; tryFullSet: boolean }][]).map(([itemIndex, value]) => ({ itemIndex: Number(itemIndex), ...value }));
                                const legacyGroup = bonusGroups.find(group => group.id.startsWith('legacy-'));
                                const legacyDraft = legacyGroup ? draftBonusGroupChoices[legacyGroup.id] : undefined;
                                const choice = legacyDraft && !bonusAllocationLocked ? { mode: legacyDraft.mode, memberOrder: legacyDraft.memberOrder || [], notes: legacyDraft.notes || '' } as BonusCardChoice : undefined;
                                const result = await onUpdateOrderPreferences(order.id, draftOrderNotes.trim(), choice, randomChoices.filter(value => !randomAllocationLockedItems.has(value.itemIndex)), Object.keys(draftBonusGroupChoices).length ? { ...(order.bonusCardGroupChoices || {}), ...draftBonusGroupChoices } : undefined);
                                if (result === true) {
                                  setEditingNotesOrderId('');
                                  setOrderNotesMessage('');
                                } else {
                                  setOrderNotesMessage(typeof result === 'string' ? `儲存失敗：${result}` : '儲存失敗，請重新整理後確認訂單狀態再試。');
                                }
                              } catch (error) {
                                setOrderNotesMessage(`儲存失敗：${error instanceof Error ? error.message : '連線或資料格式錯誤，請稍後再試。'}`);
                              } finally {
                                setIsSavingOrderNotes(false);
                              }
                            }}
                            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            {isSavingOrderNotes ? '儲存中…' : '儲存變更'}
                          </button>
                        </div>
                      </section>
                    )}

                    {/* Order Items */}
                    <div className="space-y-3">
                        {orderCampaignGroups.map(group => {
                          const campaignStatus = getOrderCampaignStatus(order, group.artist, group.campaign, batches);
                          const orderedProgress = getOrderCampaignOrderedProgress(order, group.artist, group.campaign, batches);
                          const campaignShipmentProgress = getOrderGroupShipmentProgress(group.items);
                          const shipmentBadge = campaignShipmentProgress.currentShipmentStatus
                            ? (() => {
                              const step = ORDER_FLOW_STEPS.find(item => item.status === campaignShipmentProgress.currentShipmentStatus)!;
                              const isPartial = campaignShipmentProgress.isPartialShipment;
                              return {
                                key: step.status,
                                label: `${isPartial ? '部分' : ''}${step.label.replace(/^\d+\.\s*/, '')}${isPartial ? ` ${campaignShipmentProgress.currentShipmentQuantity}/${campaignShipmentProgress.total}` : ''}`,
                                badgeColor: step.badgeColor,
                              };
                            })()
                            : undefined;
                          const groupedProducts = groupCustomerOrderItems(
                            group.items,
                            LEGACY_ORDERED_CAMPAIGN_STATUSES.has(campaignStatus),
                          );
                          const statusBadge = shipmentBadge || (orderedProgress.isPartial
                            ? { key: 'partial-ordered', label: `部分已下單 ${orderedProgress.ordered}/${orderedProgress.total}`, badgeColor: 'bg-cyan-50 text-cyan-800 border-cyan-200' }
                            : { key: campaignStatus, ...getOrderStatusBadge(campaignStatus) });
                          return (
                          <section key={`${group.artist}-${group.campaign}`} className="rounded-xl border border-slate-200 overflow-hidden">
                            <h4 className="px-3 py-2 bg-slate-50 text-[11px] font-bold text-slate-700 flex flex-wrap items-center justify-between gap-2">
                              <span>{group.artist}・{group.campaign}</span>
                              <span className={`px-2 py-0.5 rounded-full border ${statusBadge.badgeColor}`}>{statusBadge.label}</span>
                            </h4>
                            <div className="space-y-2 p-3">
                              {groupedProducts.map(product => (
                                <div key={`${product.productId}-${product.title}`} className="flex items-start justify-between gap-3 text-xs">
                                  <div className="flex min-w-0 items-start gap-3">
                                    <img
                                      src={getProductThumbnailUrl(product.imageUrl)}
                                      alt={product.title}
                                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                                      referrerPolicy="no-referrer"
                                      loading="lazy"
                                      decoding="async"
                                    />
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900">{product.title}<span className="ml-1 font-medium text-slate-500">共 {product.quantity} 件</span></div>
                                      <div className="mt-1 flex flex-wrap gap-1.5">
                                        {product.variants.map(variant => {
                                          const statusBadges = getMemberOrderVariantStatusBadges(variant);
                                          return (
                                            <span key={variant.label} className="inline-flex flex-wrap items-center gap-x-1 rounded-md bg-slate-100 px-1.5 py-1 text-[10px] text-slate-600">
                                              <span>{variant.label} × {variant.quantity}</span>
                                              {statusBadges.map(badge => <span key={badge.key} className={`rounded px-1 font-semibold ${badge.className}`}>{badge.label}</span>)}
                                            </span>
                                          );
                                        })}
                                      </div>
                                      {product.variants.some(variant => variant.randomDetails.size > 0) && (
                                        <div className="mt-1 text-[10px] text-slate-500">
                                          隨機商品處理：{product.variants.flatMap(variant => Array.from(variant.randomDetails)).filter((value, index, values) => values.indexOf(value) === index).join('、')}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  <span className="font-mono font-bold text-slate-900 shrink-0">
                                    NT$ {product.amount.toLocaleString()}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </section>
                        );})}
                    </div>

                    {order.cancelledItems?.length ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                        <h4 className="text-xs font-bold text-amber-900">已取消品項・購物金處理</h4>
                        {order.cancelledItems.map((cancelled, index) => (
                          <div key={cancelled.requestId || index} className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/70 pt-2 text-xs">
                            <div className="min-w-0 text-slate-700">
                              <div>{cancelled.item.title}{cancelled.item.selectedMember ? `・${cancelled.item.selectedMember}` : ''} × {cancelled.item.quantity}</div>
                              {cancelled.resolutionStatus === 'awaiting_choice' ? (
                                <div className="mt-2 space-y-2">
                                  <p className="text-amber-900">此品項取消時正在核對款項，請選擇處理方式。自行聯繫官方退款金額 NT$ {(cancelled.refundAmount || 0).toLocaleString()}。</p>
                                  <div className="flex flex-wrap gap-2">
                                    <button type="button" disabled={resolvingCancelledItemKey === `${order.id}:${cancelled.requestId}`} onClick={() => void handleChooseCancelledItem(order.id, cancelled.requestId, 'store_credit')} className="rounded-lg bg-emerald-600 px-3 py-2 font-bold text-white disabled:opacity-50">轉購物金 NT$ {(cancelled.itemAmount || cancelled.item.price * cancelled.item.quantity).toLocaleString()}</button>
                                    {cancelled.refundEligibleAtCancellation && <button type="button" disabled={resolvingCancelledItemKey === `${order.id}:${cancelled.requestId}`} onClick={() => void handleChooseCancelledItem(order.id, cancelled.requestId, 'refund_contact')} className="rounded-lg border border-rose-300 bg-white px-3 py-2 font-bold text-rose-700 disabled:opacity-50">自行聯繫官方退款</button>}
                                  </div>
                                </div>
                              ) : cancelled.resolutionStatus === 'refund_contact_requested' ? (
                                <p className="mt-1 font-semibold text-blue-800">已選擇自行聯繫官方退款 NT$ {(cancelled.refundAmount || 0).toLocaleString()}{(cancelled.restoredWalletAmount || 0) > 0 ? `；原折抵購物金已返還 NT$ ${cancelled.restoredWalletAmount!.toLocaleString()}` : ''}。請透過官方帳號辦理退款。</p>
                              ) : cancelled.resolutionStatus === 'refund_completed' ? (
                                <p className="mt-1 font-semibold text-emerald-800">已完成退款 NT$ {(cancelled.refundAmount || 0).toLocaleString()}。</p>
                              ) : cancelled.resolutionStatus === 'cancelled_unpaid' ? (
                                <p className="mt-1 text-slate-500">未付款品項已取消{cancelled.walletCreditAmount > 0 ? `，已退回購物金 NT$ ${cancelled.walletCreditAmount.toLocaleString()}` : ''}。</p>
                              ) : (
                                <strong className="mt-1 block text-emerald-800">轉入購物金 NT$ {cancelled.walletCreditAmount.toLocaleString()}</strong>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {order.cancellationStatus && order.cancellationStatus !== 'none' && (
                      <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-3">
                        <div>
                          <div className="font-bold text-rose-900">{order.cancellationStatus === 'cancelled_unpaid' ? '未付款訂單已取消' : '商品未能購得，這筆訂單已取消'}</div>
                          <p className="text-[11px] text-rose-800 mt-1">{order.cancellationReason || '請選擇將款項轉為購物金，或自行聯繫官方帳號辦理退款。'}</p>
                        </div>
                        {order.cancellationStatus === 'awaiting_choice' && (
                          <div className="space-y-2">
                            <p className="text-[11px] text-rose-800">請在會員中心的歷史跟團訂單中選擇處理方式；購物金會回到此訂單的原訂購會員帳戶。</p>
                            <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={resolvingOrderId === order.id} onClick={() => void handleChooseCancellation(order.id, 'store_credit')} className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold">
                              轉為購物金 NT$ {(order.refundAmount ?? order.totalAmount ?? 0).toLocaleString()}
                            </button>
                            {canChooseRefundForOrder(order) && (
                              <button type="button" disabled={resolvingOrderId === order.id} onClick={() => void handleChooseCancellation(order.id, 'refund_contact')} className="px-3 py-2 rounded-lg bg-white border border-rose-300 text-rose-800 text-xs font-bold disabled:opacity-50">
                                自行聯繫官方帳號退款 NT$ {(order.refundAmount ?? order.totalAmount ?? 0).toLocaleString()}
                              </button>
                            )}
                            </div>
                          </div>
                        )}
                        {order.cancellationStatus === 'wallet_credited' && <p className="text-xs font-bold text-emerald-800">已轉入購物金 NT$ {(order.walletCreditAmount || 0).toLocaleString()}，可在下次結帳折抵。</p>}
                        {order.cancellationStatus === 'refund_contact_requested' && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-rose-900">
                            <span>已記錄您選擇退款 NT$ {(order.refundAmount ?? order.totalAmount ?? 0).toLocaleString()}；請聯繫官方帳號，處理進度會同步更新於此。</span>
                            <button type="button" onClick={() => onNavigate('contact')} className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 font-bold">前往聯絡方式</button>
                          </div>
                        )}
                        {order.cancellationStatus === 'refund_completed' && <p className="text-xs font-bold text-emerald-800">已完成退款 NT$ {(order.refundAmount ?? order.totalAmount ?? 0).toLocaleString()}。</p>}
                      </div>
                    )}

                    {/* Footer / Summary row */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 bg-slate-50/50 p-3 rounded-xl">
                      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                        <span>收件人：<strong>{order.customerName}</strong></span>
                        <span>寄送方式：<strong>{getShippingMethodLabel(order.shippingMethod, order.shippingMethodOther)}</strong></span>
                        {order.bankLastFive && (
                          <span>末五碼：<strong className="font-mono text-rose-600">{order.bankLastFive}</strong></span>
                        )}
                        {(order.paymentChoice ?? 'transfer') === 'transfer' && order.paymentAccount && order.orderStatus !== 'cancelled' && order.paymentStatus !== 'paid' && isBeforePaymentVerification && !isPaymentConfirmedByOrderStatus(order.orderStatus) && (
                          <span className="text-slate-500">匯款帳號：<span className="font-mono text-[11px]">{order.paymentAccount}</span></span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-baseline gap-4">
                        {orderCampaignGroups.map(group => {
                          const amount = getCampaignSecondPaymentAmount(order, group.artist, group.campaign);
                          return amount > 0 ? <div key={`${group.artist}-${group.campaign}`} className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                            <span>{group.campaign} 二補：</span><span className="font-mono font-bold">NT$ {amount.toLocaleString()}</span>
                          </div> : null;
                        })}
                        {(order.walletCreditApplied || 0) > 0 && <div className="flex items-baseline gap-1.5 rounded-md bg-emerald-50 px-2 py-1 text-xs text-emerald-800">
                          <span>購物金折抵：</span><span className="font-mono font-bold">- NT$ {order.walletCreditApplied!.toLocaleString()}</span>
                        </div>}
                        {order.sellerShippingUrl && /^https:\/\//i.test(order.sellerShippingUrl) && (
                          <a href={order.sellerShippingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800">
                            開啟賣貨便賣場 <ArrowRight className="h-4 w-4" />
                          </a>
                        )}
                        <div className="flex min-w-0 flex-col items-start gap-1 text-left">
                          <div className="flex flex-wrap items-baseline justify-start gap-x-1.5">
                            <span className="whitespace-nowrap text-xs text-slate-500">實際應付金額：</span>
                            <span className="whitespace-nowrap text-base font-black font-mono text-rose-600">
                              NT$ {order.totalAmount.toLocaleString()}
                            </span>
                          </div>
                          <div className="inline-flex max-w-full flex-wrap items-center justify-start gap-x-2 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-mono text-slate-600 sm:text-[11px]">
                            <span className="font-semibold text-blue-700">韓幣 ₩ {orderCurrencyTotals.krw.toLocaleString()}</span>
                            <span className="text-slate-300">|</span>
                            <span className="font-semibold text-violet-700">日幣 ¥ {orderCurrencyTotals.jpy.toLocaleString()}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {reviewingOrder && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) setReviewingOrder(null); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="review-order-title" className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
              <header className="flex items-start justify-between gap-4 border-b border-slate-100 p-4 sm:p-5">
                <div>
                  <h3 id="review-order-title" className="text-lg font-bold text-slate-900">重新檢視下單內容</h3>
                  <p className="mt-1 font-mono text-xs text-slate-500">{reviewingOrder.id}・{formatTaipeiDateTime(reviewingOrder.createdAt)}</p>
                </div>
                <button type="button" aria-label="關閉訂單明細" onClick={() => setReviewingOrder(null)} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
              </header>
              <div className="space-y-4 overflow-y-auto p-4 sm:p-5">
                <section className="rounded-2xl border border-slate-200">
                  <h4 className="border-b border-slate-100 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-800">商品與規格</h4>
                  <div className="divide-y divide-slate-100 px-4">
                    {groupOrderItemsByCampaign(reviewingOrder.items, reviewingOrder.campaign).map(group => {
                      const campaignStatus = getOrderCampaignStatus(reviewingOrder, group.artist, group.campaign, batches);
                      const groupedProducts = groupCustomerOrderItems(
                        group.items,
                        LEGACY_ORDERED_CAMPAIGN_STATUSES.has(campaignStatus),
                      );
                      return (
                        <div key={`${group.artist}-${group.campaign}`} className="border-b border-slate-100 py-3 last:border-b-0">
                          <h5 className="mb-2 text-xs font-bold text-slate-600">{group.artist}・{group.campaign}</h5>
                          <div className="space-y-3">
                            {groupedProducts.map(product => (
                              <div key={`${product.productId}-${product.title}`} className="flex items-start justify-between gap-3 text-sm">
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900">{product.title}<span className="ml-1 text-xs font-medium text-slate-500">共 {product.quantity} 件</span></p>
                                  <div className="mt-1 flex flex-wrap gap-1.5">
                                    {product.variants.map(variant => {
                                      const statusBadges = getMemberOrderVariantStatusBadges(variant);
                                      return (
                                        <span key={variant.label} className="inline-flex flex-wrap items-center gap-x-1 rounded-md bg-slate-100 px-1.5 py-1 text-[11px] text-slate-600">
                                          <span>{variant.label} × {variant.quantity}</span>
                                          {statusBadges.map(badge => <span key={badge.key} className={`rounded px-1 font-semibold ${badge.className}`}>{badge.label}</span>)}
                                        </span>
                                      );
                                    })}
                                  </div>
                                  {products.find(candidate => candidate.id === product.productId)?.is_random_item && group.items.filter(item => item.productId === product.productId).map((item, itemIndex) => (
                                    <p key={`${item.productId}-${itemIndex}`} className="mt-1 text-xs font-semibold text-violet-800">
                                      {item.randomOpenChoice === 'sealed'
                                        ? '【不代拆・原封寄出】'
                                        : item.randomOpenChoice === 'open'
                                          ? `【需要代拆】志願：${item.randomPreferenceOrder?.join(' ＞ ') || '尚未設定'}${item.randomTryFullSet ? '（盡力湊整套）' : ''}`
                                          : '代拆狀態尚未設定'}
                                      <span className="ml-1 text-violet-600">（{item.selectedMember || '標準版'} × {item.quantity}）</span>
                                    </p>
                                  ))}
                                </div>
                                <strong className="shrink-0 font-mono text-slate-900">NT$ {product.amount.toLocaleString()}</strong>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                    {reviewingOrder.cancelledItems?.map((cancelled, index) => (
                      <div key={cancelled.requestId || `cancelled-${index}`} className="flex items-start justify-between gap-3 py-3 text-sm opacity-70">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-700">{cancelled.item.title}（已取消）</p>
                          <p className="mt-0.5 text-xs text-slate-500">規格：{cancelled.item.selectedMember || '標準版'}・數量：{cancelled.item.quantity} 件</p>
                        </div>
                        <strong className="shrink-0 font-mono text-slate-700">購物金 NT$ {cancelled.walletCreditAmount.toLocaleString()}</strong>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-slate-50 p-4 text-sm">
                    <h4 className="mb-2 font-bold text-slate-800">訂購與收件資料</h4>
                    <p>訂購人：{reviewingOrder.customerName}</p>
                    <p>社群暱稱：{reviewingOrder.socialNickname || '—'}</p>
                    <p>聯絡電話：{reviewingOrder.phone || '—'}</p>
                    <p>聯絡信箱：{reviewingOrder.contactEmail || reviewingOrder.email || '—'}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-4 text-sm">
                    <h4 className="mb-2 font-bold text-slate-800">寄送與付款資料</h4>
                    <p>寄送方式：{getShippingMethodLabel(reviewingOrder.shippingMethod, reviewingOrder.shippingMethodOther)}</p>
                    {reviewingOrder.storeName && <p>取貨門市：{reviewingOrder.storeName}{reviewingOrder.storeCode ? `（${reviewingOrder.storeCode}）` : ''}</p>}
                    {reviewingOrder.address && <p className="break-words">寄送地址：{reviewingOrder.address}</p>}
                    <p>付款方式：{(reviewingOrder.paymentChoice ?? 'transfer') === 'cash_on_delivery' ? '貨到付款' : '轉帳'}</p>
                    {reviewingOrder.bankLastFive && <p>匯款末五碼：{reviewingOrder.bankLastFive}</p>}
                  </div>
                </section>

                {(Object.values(reviewingOrder.bonusCardGroupChoices || {}).some(choice => choice.entitledQuantity > 0) || Object.values(reviewingOrder.bonusCardGroupEntitlementSnapshots || {}).some(snapshot => snapshot.newlyEntitledQuantity > 0) || (reviewingOrder.bonusCardEntitledQuantity || 0) > 0 || reviewingOrder.notes) && (() => {
                  const choice = getBonusCardChoice(reviewingOrder);
                  const hasBonusCard = Boolean(Object.values(reviewingOrder.bonusCardGroupChoices || {}).some(choice => choice.entitledQuantity > 0) || Object.values(reviewingOrder.bonusCardGroupEntitlementSnapshots || {}).some(snapshot => snapshot.newlyEntitledQuantity > 0) || (reviewingOrder.bonusCardEntitledQuantity || 0) > 0 || reviewingOrder.bonusCardPreference || reviewingOrder.pobPreference || reviewingOrder.items.some(item => item.pobPreference?.trim()));
                  const modeLabel = choice.mode === 'all_members' ? '全成員' : choice.mode === 'sealed' ? '不代拆（可排志願）' : '排志願序';
                  return <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 text-sm">
                    <h4 className="mb-2 font-bold text-amber-900">下單備註與特典志願</h4>
                    {hasBonusCard && (reviewingOrder.bonusCardGroupChoices ? <div className="space-y-1">{(Object.entries(reviewingOrder.bonusCardGroupChoices) as [string, NonNullable<Order['bonusCardGroupChoices']>[string]][]).filter(([, choice]) => choice.entitledQuantity > 0).map(([groupId, choice]) => <div key={groupId}><p>官方特典／滿額卡{getBonusCardGroupNameLabel(choice.groupName)}：累計應得 {choice.entitledQuantity} 張，志願：{choice.memberOrder?.join(' ＞ ') || '尚未填寫'}{choice.mode === 'all_members' ? '・全成員' : choice.mode === 'sealed' ? '・不代拆可排志願' : ''}</p>{choice.notes && <p>包裝備註：{choice.notes}</p>}</div>)}</div> : <div className="space-y-1">
                      <p>官方特典／滿額卡：累計應得 {reviewingOrder.bonusCardEntitledQuantity ?? 0} 張，志願：{choice.memberOrder.length ? choice.memberOrder.join(' ＞ ') : '尚未填寫'}</p>
                      <p>選擇模式：{modeLabel}</p>
                      {choice.notes.trim() && <p className="whitespace-pre-wrap break-words">包裝備註：{choice.notes}</p>}
                    </div>)}
                    {(Object.entries(reviewingOrder.bonusCardGroupEntitlementSnapshots || {}) as [string, NonNullable<Order['bonusCardGroupEntitlementSnapshots']>[string]][]).filter(([groupId, snapshot]) => !reviewingOrder.bonusCardGroupChoices?.[groupId] && snapshot.newlyEntitledQuantity > 0).map(([groupId, snapshot]) => <p key={groupId}>官方特典／滿額卡{getBonusCardGroupNameLabel(snapshot.groupName)}：累計應得 {snapshot.newlyEntitledQuantity} 張，志願：尚未填寫・{snapshot.fulfillmentMode === 'fixed' ? '固定贈送' : '隨機贈送'}</p>)}
                    {reviewingOrder.notes && <p className={`${hasBonusCard ? 'mt-2 border-t border-amber-200 pt-2' : ''} whitespace-pre-wrap break-words`}>訂單備註：{reviewingOrder.notes}</p>}
                  </section>;
                })()}

                <section className="space-y-1 rounded-2xl border border-slate-200 p-4 text-sm">
                  <div className="flex justify-between gap-3"><span className="text-slate-600">商品金額</span><strong className="font-mono">NT$ {(reviewingOrder.subtotal ?? reviewingOrder.totalAmount + (reviewingOrder.walletCreditApplied || 0)).toLocaleString()}</strong></div>
                  {reviewingOrder.shippingFee > 0 && <div className="flex justify-between gap-3"><span className="text-slate-600">運費</span><strong className="font-mono">NT$ {reviewingOrder.shippingFee.toLocaleString()}</strong></div>}
                  {(reviewingOrder.shippingEnhancementFee || 0) > 0 && <div className="flex justify-between gap-3 text-indigo-800"><span>加強出貨（{reviewingOrder.shippingEnhancementLevel === 'small' ? '小' : reviewingOrder.shippingEnhancementLevel === 'medium' ? '中' : '大'}）</span><strong className="font-mono">+ NT$ {reviewingOrder.shippingEnhancementFee!.toLocaleString()}</strong></div>}
                  {(reviewingOrder.walletCreditApplied || 0) > 0 && <div className="flex justify-between gap-3"><span className="text-slate-600">購物金折抵</span><strong className="font-mono text-emerald-700">− NT$ {reviewingOrder.walletCreditApplied!.toLocaleString()}</strong></div>}
                  <div className="flex justify-between gap-3 border-t border-slate-100 pt-2 text-base"><span className="font-bold text-slate-800">實際應付</span><strong className="font-mono text-rose-600">NT$ {reviewingOrder.totalAmount.toLocaleString()}</strong></div>
                </section>
              </div>
              <footer className="border-t border-slate-100 p-4 text-right"><button type="button" onClick={() => setReviewingOrder(null)} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800">完成</button></footer>
            </section>
          </div>
        )}

      </div>
    </div>
  );
};
