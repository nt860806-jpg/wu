import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  Plus,
  ArrowLeft,
  Image as ImageIcon,
  Check,
  Calendar,
  DollarSign,
  Users,
  ShieldCheck,
  Flame,
  ArrowRight,
  Trash2,
  GripVertical,
  RotateCcw,
  CreditCard,
  ShieldAlert,
  Lock,
  X,
  ArrowUp,
  ArrowDown
} from 'lucide-react';
import { Product, Artist, ProductCategory, ActivePage, UserProfile, BonusCardMemberCard, normalizeOfficialPaymentAccount } from '../types';
import { PageHeader } from '../components/PageHeader';
import { useArtistGroups } from '../hooks/useArtistGroups';
import { DEFAULT_ARTIST_MEMBER_MODULES, getArtistMemberSnapshot, getArtistMembers, useArtistMemberModules } from '../hooks/useArtistMemberModules';
import { isProductAvailable, supabase } from '../lib/supabase';
import { deleteImageFromR2, prepareImageThumbnail, prepareImageUpload, uploadImageToR2 } from '../utils/imageUpload';
import { getProductThumbnailUrl, sortProductListingItems } from '../utils/productImages';

interface AddProductPageProps {
  onAddProduct: (product: Product) => Promise<boolean>;
  editingProduct?: Product | null;
  editingProducts?: Product[];
  onUpdateProduct?: (product: Product) => Promise<boolean>;
  onArchiveProducts?: (productIds: string[]) => Promise<boolean>;
  onNavigate: (page: ActivePage) => void;
  currentUser?: UserProfile;
  onSwitchUserRole?: () => void;
}

const DRAFT_STORAGE_KEY = 'jyp_select_add_product_draft_v2';

const parseMemberOptions = (text: string) => text.split(/[,，、\n]+/).map(member => member.trim()).filter(Boolean);

interface AdditionalProductDraft {
  id: string;
  title: string;
  price: number;
  krwPrice: number;
  jpyPrice: number;
  purchaseLimit?: number;
  stockLimit?: number;
  memberStockLimits: Record<string, number | undefined>;
  canChooseMember: boolean;
  memberOptionsText: string;
  is_random_item: boolean;
  set_size: number;
  bonusCardEligible: boolean;
  galleryImages: string[];
}

interface AdditionalBonusGroupDraft {
  id: string;
  name: string;
  fulfillmentMode: 'preference' | 'random' | 'fixed';
  triggerMode: 'spend' | 'quantity';
  threshold: number;
  thresholdCurrency: NonNullable<Product['bonusCardThresholdCurrency']>;
  quantityStep: number;
  quantityAward: number;
  eligibleProductIds: string[];
  setSize: number;
  reserveSets: number;
  membersText: string;
  preferenceRequired: boolean;
  allowAllMembers: boolean;
  allowSealed: boolean;
  sealedCardVisibility: 'visible' | 'opaque';
  preferenceDeadlineAt?: string;
  description: string;
  imageUrl: string;
  displayOrder: number;
  cards: BonusCardMemberCard[];
  allocation?: Product['bonusCardAllocation'];
}

export const AddProductPage: React.FC<AddProductPageProps> = ({
  onAddProduct,
  editingProduct,
  editingProducts,
  onUpdateProduct,
  onArchiveProducts,
  onNavigate,
  currentUser,
  onSwitchUserRole,
}) => {
  const { activeGroups } = useArtistGroups();
  const { modules: artistMemberModules } = useArtistMemberModules();
  const isAdmin = currentUser?.role === 'admin';
  const isEditingGroup = Boolean(editingProducts?.length);
  const [openCampaigns, setOpenCampaigns] = useState<string[]>([]);
  const [isLoadingOpenCampaigns, setIsLoadingOpenCampaigns] = useState(true);
  // Load draft from localStorage if available
  const savedDraft = (() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, any>
        : null;
    } catch {
      return null;
    }
  })();
  // Drafts can outlive app versions and may have older or malformed field shapes.
  // Normalize collection fields before rendering so one stale draft cannot crash
  // the whole page for an administrator on another computer.
  const draftArray = (value: unknown): any[] => Array.isArray(value) ? value : [];
  const draftStrings = (value: unknown): string[] => draftArray(value).filter((item): item is string => typeof item === 'string');

  const initialArtist = editingProduct?.artist || savedDraft?.artist || '';
  const initialArtistMembers = getArtistMembers(DEFAULT_ARTIST_MEMBER_MODULES, initialArtist);
  const savedBonusMembers = draftStrings(savedDraft?.bonusCardMembers);
  const [artist, setArtist] = useState<Artist>(initialArtist);
  const [campaign, setCampaign] = useState<string>(editingProduct?.campaign || savedDraft?.campaign || '');
  const [category, setCategory] = useState<ProductCategory>(editingProduct?.category || savedDraft?.category || '' as ProductCategory);
  const [title, setTitle] = useState(editingProduct?.title || savedDraft?.title || '');
  const [primaryProductId, setPrimaryProductId] = useState(editingProduct?.id || savedDraft?.primaryProductId || `prod-draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [price, setPrice] = useState<number>(editingProduct?.price ?? savedDraft?.price ?? 0);
  const [krwPrice, setKrwPrice] = useState<number>(editingProduct?.krwPrice ?? savedDraft?.krwPrice ?? 0);
  const [jpyPrice, setJpyPrice] = useState<number>(editingProduct?.jpyPrice ?? savedDraft?.jpyPrice ?? 0);
  const [purchaseLimit, setPurchaseLimit] = useState<number | undefined>(editingProduct?.purchaseLimit ?? savedDraft?.purchaseLimit);
  const [stockLimit, setStockLimit] = useState<number | undefined>(editingProduct?.stockLimit ?? savedDraft?.stockLimit);
  const [memberStockLimits, setMemberStockLimits] = useState<Record<string, number | undefined>>(
    editingProduct?.memberStockLimits || savedDraft?.memberStockLimits || {}
  );
  const [isRandomItem, setIsRandomItem] = useState(Boolean(editingProduct?.is_random_item ?? savedDraft?.is_random_item));
  const [randomSetSize, setRandomSetSize] = useState<number>(editingProduct?.set_size ?? savedDraft?.set_size ?? 9);
  const [primaryBonusEligible, setPrimaryBonusEligible] = useState(editingProduct?.bonusCardEligible !== false);
  const [bonusCardTriggerMode, setBonusCardTriggerMode] = useState<NonNullable<Product['bonusCardTriggerMode']>>(editingProduct?.bonusCardGroups?.[0]?.triggerMode ?? editingProduct?.bonusCardTriggerMode ?? (editingProduct?.bonusCardThreshold ? 'spend' : savedDraft?.bonusCardTriggerMode ?? (savedDraft?.bonusCardThreshold ? 'spend' : 'none')));
  const [bonusCardThreshold, setBonusCardThreshold] = useState<number>(editingProduct?.bonusCardGroups?.[0]?.threshold ?? editingProduct?.bonusCardThreshold ?? savedDraft?.bonusCardThreshold ?? 0);
  const [bonusCardThresholdCurrency, setBonusCardThresholdCurrency] = useState<Product['bonusCardThresholdCurrency']>(editingProduct?.bonusCardGroups?.[0]?.thresholdCurrency ?? editingProduct?.bonusCardThresholdCurrency ?? savedDraft?.bonusCardThresholdCurrency ?? 'TWD');
  const [bonusCardQuantityStep, setBonusCardQuantityStep] = useState<number>(editingProduct?.bonusCardGroups?.[0]?.quantityStep ?? editingProduct?.bonusCardQuantityStep ?? savedDraft?.bonusCardQuantityStep ?? 1);
  const [bonusCardQuantityAward, setBonusCardQuantityAward] = useState<number>(editingProduct?.bonusCardGroups?.[0]?.quantityAward ?? editingProduct?.bonusCardQuantityAward ?? savedDraft?.bonusCardQuantityAward ?? 1);
  const [bonusCardRewardProductIds, setBonusCardRewardProductIds] = useState<string[]>(editingProduct?.bonusCardGroups?.[0]?.eligibleProductIds ?? editingProduct?.bonusCardRewardProductIds ?? (editingProducts?.length ? editingProducts.filter(product => product.bonusCardEligible !== false).map(product => product.id) : draftStrings(savedDraft?.bonusCardRewardProductIds).length ? draftStrings(savedDraft?.bonusCardRewardProductIds) : [editingProduct?.id || primaryProductId]));
  const [bonusCardSetSize, setBonusCardSetSize] = useState<number>(editingProduct?.bonusCardGroups?.[0]?.setSize ?? editingProduct?.bonusCardSetSize ?? savedDraft?.bonusCardSetSize ?? (initialArtistMembers.length || 9));
  const [bonusCardReserveSets, setBonusCardReserveSets] = useState<number>(editingProduct?.bonusCardGroups?.[0]?.reserveSets ?? editingProduct?.bonusCardReserveSets ?? savedDraft?.bonusCardReserveSets ?? 0);
  const [bonusCardMembersText, setBonusCardMembersText] = useState<string>((editingProduct?.bonusCardGroups?.[0]?.members || editingProduct?.bonusCardMembers || (savedBonusMembers.length ? savedBonusMembers : initialArtistMembers)).join(', '));
  const [bonusCardGroupName, setBonusCardGroupName] = useState(editingProduct?.bonusCardGroups?.[0]?.name || '舊制特典組');
  const [bonusCardFulfillmentMode, setBonusCardFulfillmentMode] = useState(editingProduct?.bonusCardGroups?.[0]?.fulfillmentMode ?? 'preference');
  const [bonusCardDisplayOrder, setBonusCardDisplayOrder] = useState(editingProduct?.bonusCardGroups?.[0]?.displayOrder ?? 0);
  const [bonusCardPreferenceRequired, setBonusCardPreferenceRequired] = useState(editingProduct?.bonusCardGroups?.[0]?.preferenceRequired ?? true);
  const [bonusCardAllowAllMembers, setBonusCardAllowAllMembers] = useState(editingProduct?.bonusCardGroups?.[0]?.allowAllMembers ?? true);
  const [bonusCardAllowSealed, setBonusCardAllowSealed] = useState(editingProduct?.bonusCardGroups?.[0]?.allowSealed ?? true);
  const [bonusCardSealedVisibility, setBonusCardSealedVisibility] = useState(editingProduct?.bonusCardGroups?.[0]?.sealedCardVisibility ?? 'opaque');
  const [bonusCardPreferenceDeadlineAt, setBonusCardPreferenceDeadlineAt] = useState(editingProduct?.bonusCardGroups?.[0]?.preferenceDeadlineAt ? new Date(editingProduct.bonusCardGroups[0].preferenceDeadlineAt).toISOString().slice(0, 16) : '');
  const [bonusCardGroupDescription, setBonusCardGroupDescription] = useState(editingProduct?.bonusCardGroups?.[0]?.description || '');
  const [bonusCardGroupImageUrl, setBonusCardGroupImageUrl] = useState(editingProduct?.bonusCardGroups?.[0]?.imageUrl || '');
  const [bonusCardCards, setBonusCardCards] = useState<BonusCardMemberCard[]>(editingProduct?.bonusCardGroups?.[0]?.cards || (editingProduct?.bonusCardGroups?.[0]?.members || editingProduct?.bonusCardMembers || []).map(member => ({ member })));
  const [additionalBonusGroups, setAdditionalBonusGroups] = useState<AdditionalBonusGroupDraft[]>(() => (editingProduct?.bonusCardGroups || []).slice(1).map(group => ({
    id: group.id, name: group.name, fulfillmentMode: group.fulfillmentMode ?? 'preference', triggerMode: group.triggerMode, threshold: group.threshold || 0,
    thresholdCurrency: group.thresholdCurrency || 'TWD', quantityStep: group.quantityStep || 1,
    quantityAward: group.quantityAward || 1, eligibleProductIds: group.eligibleProductIds || [],
    setSize: group.setSize, reserveSets: group.reserveSets || 0, membersText: group.members.join(', '),
    preferenceRequired: group.preferenceRequired ?? true, allowAllMembers: group.allowAllMembers ?? true,
    allowSealed: group.allowSealed ?? true, sealedCardVisibility: group.sealedCardVisibility ?? 'opaque', preferenceDeadlineAt: group.preferenceDeadlineAt ? new Date(group.preferenceDeadlineAt).toISOString().slice(0, 16) : '', description: group.description || '', imageUrl: group.imageUrl || '',
    displayOrder: group.displayOrder ?? 1, cards: group.cards || [], allocation: group.allocation as Product['bonusCardAllocation'],
  })));
  const [targetUnits, setTargetUnits] = useState<number>(editingProduct?.targetUnits ?? savedDraft?.targetUnits ?? 0);
  const [unpublishAt, setUnpublishAt] = useState(editingProduct?.unpublishAt || '');

  // Multiple images state
  const [galleryImages, setGalleryImages] = useState<string[]>(
    editingProduct?.listingGallery?.length
      ? editingProduct.listingGallery
      : editingProduct?.listingImageUrl || editingProduct?.imageUrl
      ? [editingProduct.listingImageUrl || editingProduct.imageUrl]
      : draftStrings(savedDraft?.listingGalleryImages).length ? draftStrings(savedDraft?.listingGalleryImages) : draftStrings(savedDraft?.galleryImages)
  );
  const [primaryProductImages, setPrimaryProductImages] = useState<string[]>(
    editingProduct?.gallery?.length
      ? editingProduct.gallery
      : editingProduct?.imageUrl
      ? [editingProduct.imageUrl]
      : draftStrings(savedDraft?.primaryProductImages).length ? draftStrings(savedDraft?.primaryProductImages) : draftStrings(savedDraft?.galleryImages)
  );
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [imageUploadError, setImageUploadError] = useState('');
  const imageFileInput = useRef<HTMLInputElement>(null);
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);
  const [draggedImageIndex, setDraggedImageIndex] = useState<number | null>(null);

  const [pobDetail, setPobDetail] = useState(
    editingProduct?.pobDetail || savedDraft?.pobDetail || ''
  );
  const [memberOptionsText, setMemberOptionsText] = useState(
    editingProduct?.memberOptions?.join(', ') || savedDraft?.memberOptionsText || initialArtistMembers.join(', ')
  );
  const [canChooseMember, setCanChooseMember] = useState<boolean>(
    editingProduct ? Boolean(editingProduct.memberOptions?.length) && !editingProduct.is_random_item : Boolean(savedDraft?.canChooseMember) && !Boolean(savedDraft?.is_random_item)
  );
  const [additionalProducts, setAdditionalProducts] = useState<AdditionalProductDraft[]>(
    editingProducts?.length
      ? editingProducts.slice(1).map(product => ({
          id: product.id,
          title: product.title,
          price: product.price,
          krwPrice: product.krwPrice || 0,
          jpyPrice: product.jpyPrice || 0,
          purchaseLimit: product.purchaseLimit,
          stockLimit: product.stockLimit,
          memberStockLimits: product.memberStockLimits || {},
          canChooseMember: Boolean(product.memberOptions?.length) && !product.is_random_item,
          memberOptionsText: product.memberOptions?.join(', ') || '',
          is_random_item: Boolean(product.is_random_item),
          set_size: product.set_size || product.memberOptions?.length || 9,
          bonusCardEligible: product.bonusCardEligible !== false,
          galleryImages: product.gallery?.length ? product.gallery : [product.imageUrl],
        }))
      : editingProduct ? [] : draftArray(savedDraft?.additionalProducts).filter(item => item && typeof item === 'object' && !Array.isArray(item)).map((item: Partial<AdditionalProductDraft>) => ({
          id: item.id || `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          title: item.title || '',
          price: item.price || 0,
          krwPrice: item.krwPrice || 0,
          jpyPrice: item.jpyPrice || 0,
          purchaseLimit: item.purchaseLimit,
          stockLimit: item.stockLimit,
          memberStockLimits: item.memberStockLimits || {},
          canChooseMember: Boolean(item.canChooseMember) && !item.is_random_item,
          memberOptionsText: item.memberOptionsText || '',
          is_random_item: item.is_random_item || false,
          set_size: item.set_size || 9,
          bonusCardEligible: item.bonusCardEligible !== false,
          galleryImages: Array.isArray(item.galleryImages) ? item.galleryImages.filter((image): image is string => typeof image === 'string') : [],
      }))
  );
  const [listingOrderIds, setListingOrderIds] = useState<string[]>(() => sortProductListingItems(editingProducts?.length ? editingProducts : editingProduct ? [editingProduct] : []).map(product => product.id));
  useEffect(() => {
    const currentIds = [primaryProductId, ...additionalProducts.map(item => item.id)];
    setListingOrderIds(previous => {
      const retained = previous.filter(id => currentIds.includes(id));
      const added = currentIds.filter(id => !retained.includes(id));
      return retained.length === previous.length && added.length === 0 ? previous : [...retained, ...added];
    });
  }, [primaryProductId, additionalProducts]);
  const moveListingProduct = (id: string, direction: -1 | 1) => {
    setListingOrderIds(previous => {
      const index = previous.indexOf(id);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= previous.length) return previous;
      const updated = [...previous];
      [updated[index], updated[nextIndex]] = [updated[nextIndex], updated[index]];
      return updated;
    });
  };
  const [removedExistingProductIds, setRemovedExistingProductIds] = useState<string[]>([]);
  const [description, setDescription] = useState(
    editingProduct?.description || savedDraft?.description || ''
  );
  const [releaseDateText, setReleaseDateText] = useState(
    editingProduct?.releaseDateText || savedDraft?.releaseDateText || ''
  );
  const [isHot, setIsHot] = useState<boolean>(editingProduct?.isHot ?? savedDraft?.isHot ?? false);
  const [deductShippingToSecondPayment, setDeductShippingToSecondPayment] = useState<boolean>(
    editingProducts?.some(product => product.deductShippingToSecondPayment)
      ?? editingProduct?.deductShippingToSecondPayment
      ?? savedDraft?.deductShippingToSecondPayment
      ?? false
  );
  // Official payment accounts available for new group buys.
  const [paymentMethod, setPaymentMethod] = useState<string>(
    normalizeOfficialPaymentAccount(editingProduct?.paymentMethod || savedDraft?.paymentMethod)
  );
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [submitError, setSubmitError] = useState('');
  useEffect(() => {
    if (!submitError) return;
    document.querySelector('[data-product-submit-error]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [submitError]);
  const [draftSavedTip, setDraftSavedTip] = useState(false);

  useEffect(() => {
    let isActive = true;
    const loadOpenCampaigns = async () => {
      setIsLoadingOpenCampaigns(true);
      const { data, error } = await supabase
        .from('products')
        .select('data,unpublish_at,archived');
      if (!isActive) return;
      if (error || !data) {
        setOpenCampaigns([]);
        setIsLoadingOpenCampaigns(false);
        return;
      }

      const campaigns = Array.from(new Set(data
        .map(row => ({
          ...row.data,
          unpublishAt: row.unpublish_at,
          archived: row.archived,
        }))
        .filter(product => product.artist === artist && product.campaign && isProductAvailable(product))
        .map(product => String(product.campaign))));
      setOpenCampaigns(campaigns.sort((a, b) => a.localeCompare(b, 'zh-Hant')));
      setIsLoadingOpenCampaigns(false);
    };

    void loadOpenCampaigns();
    return () => { isActive = false; };
  }, [artist]);

  // Auto-save form draft to localStorage
  useEffect(() => {
    if (editingProduct) return;
    const draft = {
      artist,
      campaign,
      primaryProductId,
      category,
      title,
      price,
      krwPrice,
      jpyPrice,
      purchaseLimit,
      stockLimit,
      memberStockLimits,
      is_random_item: isRandomItem,
      set_size: randomSetSize,
      bonusCardTriggerMode,
      bonusCardThreshold,
      bonusCardThresholdCurrency,
      bonusCardQuantityStep,
      bonusCardQuantityAward,
      bonusCardRewardProductIds,
      bonusCardSetSize,
      bonusCardReserveSets,
      bonusCardMembers: bonusCardMembersText,
      bonusCardGroupName,
      additionalBonusGroups,
      targetUnits,
      unpublishAt,
      galleryImages,
      primaryProductImages,
      pobDetail,
      memberOptionsText,
      canChooseMember,
      additionalProducts,
      description,
      releaseDateText,
      isHot,
      deductShippingToSecondPayment,
      paymentMethod,
    };
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignore
    }
  }, [
    artist,
    campaign,
    primaryProductId,
    category,
    title,
    price,
    krwPrice,
    jpyPrice,
    purchaseLimit,
    stockLimit,
    memberStockLimits,
    isRandomItem,
    randomSetSize,
    bonusCardTriggerMode,
    bonusCardThreshold,
    bonusCardThresholdCurrency,
    bonusCardQuantityStep,
    bonusCardQuantityAward,
    bonusCardRewardProductIds,
    bonusCardSetSize,
    bonusCardReserveSets,
    bonusCardMembersText,
    bonusCardGroupName,
    additionalBonusGroups,
    targetUnits,
    unpublishAt,
    galleryImages,
    primaryProductImages,
    pobDetail,
    memberOptionsText,
    canChooseMember,
    additionalProducts,
    description,
    releaseDateText,
    isHot,
    deductShippingToSecondPayment,
    paymentMethod,
  ]);

  // Reset Draft
  const handleClearDraft = () => {
    if (window.confirm('確定要清空已填寫的商品草稿並重設嗎？')) {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      setTitle('');
      setArtist('');
      setCampaign('');
      setCategory('' as ProductCategory);
      setPrice(0);
      setAdditionalProducts([]);
      setCanChooseMember(false);
      setKrwPrice(0);
      setJpyPrice(0);
      setPurchaseLimit(undefined);
      setStockLimit(undefined);
      setMemberStockLimits({});
      setTargetUnits(0);
      setUnpublishAt('');
      setGalleryImages([]);
      setPrimaryProductImages([]);
      setMemberOptionsText('');
      setPobDetail('');
      setDescription('');
      setReleaseDateText('');
      setIsHot(false);
      setDeductShippingToSecondPayment(false);
      setPaymentMethod('');
    }
  };

  // Convert KRW to TWD estimate
  const handleConvertFromKrw = () => {
    if (!krwPrice) return;
    // Standard KRW exchange rate + international packing buffer (~1:40)
    const estimatedTwd = Math.round(krwPrice / 40);
    setPrice(estimatedTwd);
    setDraftSavedTip(true);
    setTimeout(() => setDraftSavedTip(false), 2000);
  };

  // Convert JPY to TWD estimate
  const handleConvertFromJpy = () => {
    if (!jpyPrice) return;
    // JPY rate ~0.22 + buffer
    const estimatedTwd = Math.round(jpyPrice * 0.22);
    setPrice(estimatedTwd);
    setDraftSavedTip(true);
    setTimeout(() => setDraftSavedTip(false), 2000);
  };

  // Upload files to shared storage; saved URLs are attached to one sellable product/variant.
  const uploadImageFiles = async (files: File[], currentCount = 0): Promise<string[]> => {
    if (!files.length) return [];
    setImageUploadError('');
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    if (files.some(file => !allowedTypes.has(file.type) || file.size > 10 * 1024 * 1024)) {
      setImageUploadError('請選擇 JPG、PNG、WebP 或 GIF 圖片，每張不可超過 10 MB。');
      return [];
    }
    if (currentCount + files.length > 12) {
      setImageUploadError('一個商品最多可放 12 張圖片。');
      return [];
    }

    setIsUploadingImages(true);
    const uploadedUrls: string[] = [];
    try {
      for (const file of files) {
        const prepared = await prepareImageUpload(file);
        const { blob, extension, contentType } = prepared;
        const thumbnail = await prepareImageThumbnail(file);
        const id = crypto.randomUUID();
        const path = thumbnail ? `full/${id}.${extension}` : `${id}.${extension}`;
        const publicUrl = await uploadImageToR2(blob, path, contentType);
        if (thumbnail) {
          try {
            await uploadImageToR2(thumbnail, `thumbs/${id}.webp`, 'image/webp');
          } catch (thumbnailError) {
            await deleteImageFromR2(publicUrl).catch(() => undefined);
            throw thumbnailError;
          }
        }
        uploadedUrls.push(publicUrl);
      }
      return uploadedUrls;
    } catch (error) {
      console.error('Product image upload failed', error);
      setImageUploadError('圖片上傳失敗，請確認網路後再試一次。');
      return [];
    } finally {
      setIsUploadingImages(false);
    }
  };

  const handleImageFilesSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) as File[] : [];
    event.target.value = '';
    const urls = await uploadImageFiles(files, galleryImages.length);
    if (urls.length) setGalleryImages(previous => [...previous, ...urls]);
  };

  const handlePrimaryProductImagesSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) as File[] : [];
    event.target.value = '';
    const urls = await uploadImageFiles(files, primaryProductImages.length);
    if (urls.length) setPrimaryProductImages(previous => [...previous, ...urls]);
  };

  const handleAdditionalImagesSelected = async (id: string, event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) as File[] : [];
    event.target.value = '';
    const item = additionalProducts.find(product => product.id === id);
    const urls = await uploadImageFiles(files, item?.galleryImages.length || 0);
    if (urls.length) handleUpdateAdditionalProduct(id, { galleryImages: [...(item?.galleryImages || []), ...urls] });
  };

  const handleBonusImageSelected = async (event: React.ChangeEvent<HTMLInputElement>, onUploaded: (url: string) => void) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const [url] = await uploadImageFiles([file]);
    if (url) onUploaded(url);
  };

  const handleReorderProductImages = (productId: string, isPrimary: boolean, fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    const reorder = (images: string[]) => {
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= images.length || toIndex >= images.length) return images;
      const updated = [...images];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return updated;
    };
    if (isPrimary) {
      setPrimaryProductImages(previous => reorder(previous));
      return;
    }
    setAdditionalProducts(previous => previous.map(product => product.id === productId
      ? { ...product, galleryImages: reorder(product.galleryImages) }
      : product));
  };

  const handleRemoveImage = (indexToRemove: number) => {
    setGalleryImages(prev => {
      const updated = prev.filter((_, idx) => idx !== indexToRemove);
      return updated;
    });
    if (activePreviewIndex >= galleryImages.length - 1) {
      setActivePreviewIndex(0);
    }
  };

  const handleReorderGalleryImage = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setGalleryImages(previous => {
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= previous.length || toIndex >= previous.length) return previous;
      const reordered = [...previous];
      const [movedImage] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, movedImage);
      return reordered;
    });
    setActivePreviewIndex(activeIndex => {
      if (activeIndex === fromIndex) return toIndex;
      if (fromIndex < activeIndex && activeIndex <= toIndex) return activeIndex - 1;
      if (toIndex <= activeIndex && activeIndex < fromIndex) return activeIndex + 1;
      return activeIndex;
    });
    setDraggedImageIndex(null);
  };

  const handleAddAdditionalProduct = () => {
    setAdditionalProducts(prev => [
      ...prev,
    { id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title: '', price: 0, krwPrice: 0, jpyPrice: 0, purchaseLimit: undefined, stockLimit: undefined, memberStockLimits: {}, canChooseMember: false, memberOptionsText: '', is_random_item: false, set_size: 9, bonusCardEligible: true, galleryImages: [] }
    ]);
  };

  const handleUpdateAdditionalProduct = (id: string, updates: Partial<AdditionalProductDraft>) => {
    setAdditionalProducts(prev => prev.map(item => item.id === id ? { ...item, ...updates } : item));
  };

  const handleRemoveAdditionalProduct = (id: string) => {
    setAdditionalProducts(prev => prev.filter(item => item.id !== id));
    setBonusCardRewardProductIds(current => current.filter(productId => productId !== id));
  };

  const handleRemoveGroupProduct = (id: string) => {
    if (!window.confirm('儲存團務後，這項商品會從團務中移除並下架；既有訂單記錄會保留，也可以在後台重新上架。確定移除？')) return;

    if (editingProducts?.some(product => product.id === id)) {
      setRemovedExistingProductIds(prev => prev.includes(id) ? prev : [...prev, id]);
    }
    setBonusCardRewardProductIds(current => current.filter(productId => productId !== id));

    if (id === primaryProductId) {
      const promoted = additionalProducts[0];
      if (!promoted) return;
      setPrimaryProductId(promoted.id);
      setTitle(promoted.title);
      setPrice(promoted.price);
      setKrwPrice(promoted.krwPrice);
      setJpyPrice(promoted.jpyPrice);
      setPurchaseLimit(promoted.purchaseLimit);
      setStockLimit(promoted.stockLimit);
      setMemberStockLimits(promoted.memberStockLimits || {});
      setIsRandomItem(promoted.is_random_item);
      setRandomSetSize(promoted.set_size);
      setPrimaryBonusEligible(promoted.bonusCardEligible);
      setCanChooseMember(promoted.canChooseMember && !promoted.is_random_item);
      setMemberOptionsText(promoted.memberOptionsText);
      setPrimaryProductImages(promoted.galleryImages);
      setAdditionalProducts(prev => prev.filter(item => item.id !== promoted.id));
      return;
    }

    handleRemoveAdditionalProduct(id);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      alert('⚠️ 權限不足：新增官方周邊與編輯功能僅限管理員操作！');
      return;
    }
    setSubmitError('');
    if (!artist || !campaign.trim() || !category || !paymentMethod || !pobDetail.trim()) {
      setSubmitError('請確認藝人團體、主題、商品類別、付款方式與官方特典說明都已填寫。');
      return;
    }
    const productDrafts = [
      { id: primaryProductId, title, price, krwPrice, jpyPrice, purchaseLimit, stockLimit, memberStockLimits, canChooseMember, memberOptionsText, is_random_item: isRandomItem, set_size: randomSetSize, bonusCardEligible: primaryBonusEligible, galleryImages: primaryProductImages },
      ...additionalProducts,
    ];
    const listingOrderById = new Map(listingOrderIds.map((id, index) => [id, index]));
    if (productDrafts.some(item => !item.title.trim() || item.price <= 0)) {
      setSubmitError('請填寫每個品項的商品名稱和台幣售價。');
      return;
    }
    if (productDrafts.some(item => item.canChooseMember && parseMemberOptions(item.memberOptionsText).length === 0)) {
      setSubmitError('已勾選可選團員的商品，請填入該商品可選的團員名單。');
      return;
    }
    const cardMembers = parseMemberOptions(bonusCardMembersText);
    if (bonusCardTriggerMode !== 'none' && (cardMembers.length !== bonusCardSetSize || new Set(cardMembers).size !== cardMembers.length)) {
      setSubmitError(`官方特典已啟用，請設定 ${bonusCardSetSize} 位不重複成員。`);
      return;
    }
    if (bonusCardTriggerMode === 'spend' && (!Number.isInteger(bonusCardThreshold) || bonusCardThreshold < 1)) {
      setSubmitError('請設定大於 0 的滿額贈門檻。');
      return;
    }
    if (bonusCardTriggerMode === 'quantity' && (!Number.isInteger(bonusCardQuantityStep) || bonusCardQuantityStep < 1 || !Number.isInteger(bonusCardQuantityAward) || bonusCardQuantityAward < 1 || !bonusCardRewardProductIds.some(id => productDrafts.some(item => item.id === id)))) {
      setSubmitError('請選擇至少一項指定商品，並設定每滿幾件贈送幾張（皆需為正整數）。');
      return;
    }
    for (const group of additionalBonusGroups) {
      const members = parseMemberOptions(group.membersText);
      if (!group.name.trim() || !group.eligibleProductIds.some(id => productDrafts.some(item => item.id === id)) || members.length !== group.setSize || new Set(members).size !== members.length) {
        setSubmitError(`請完成「${group.name || '其他特典組'}」的名稱、指定商品，以及與整套張數相符的不重複成員名單。`);
        return;
      }
      if (group.triggerMode === 'spend' ? (!Number.isInteger(group.threshold) || group.threshold < 1) : (!Number.isInteger(group.quantityStep) || group.quantityStep < 1 || !Number.isInteger(group.quantityAward) || group.quantityAward < 1)) {
        setSubmitError(`請確認「${group.name}」的觸發門檻與贈送數量皆為正整數。`);
        return;
      }
    }
    const preferenceProductOwners = new Map<string, string>();
    const activeBonusGroupDrafts = [
      ...(bonusCardTriggerMode === 'none' ? [] : [{ name: bonusCardGroupName || '第一組', fulfillmentMode: bonusCardFulfillmentMode, eligibleProductIds: bonusCardRewardProductIds }]),
      ...additionalBonusGroups,
    ];
    for (const group of activeBonusGroupDrafts) {
      if (group.fulfillmentMode !== 'preference') continue;
      for (const productId of group.eligibleProductIds) {
        const owner = preferenceProductOwners.get(productId);
        if (owner) {
          const productName = productDrafts.find(item => item.id === productId)?.title || productId;
          setSubmitError(`商品「${productName}」已屬於「${owner}」，不能再加入另一個需要志願分配的特典組。隨機／固定贈送組仍可重複使用此商品。`);
          return;
        }
        preferenceProductOwners.set(productId, group.name || '特典組');
      }
    }
    if (productDrafts.some(item => item.is_random_item && (!Number.isInteger(item.set_size) || item.set_size < 1 || parseMemberOptions(item.memberOptionsText).length !== item.set_size || new Set(parseMemberOptions(item.memberOptionsText)).size !== item.set_size))) {
      setSubmitError('隨機商品請設定正整數套組數量，並填入相同數量且不重複的志願成員名單。');
      return;
    }
    if (productDrafts.some(item => item.purchaseLimit !== undefined && (!Number.isInteger(item.purchaseLimit) || item.purchaseLimit < 1))) {
      setSubmitError('限購數量請填寫 1 以上的整數，或留空不限制。');
      return;
    }
    if (productDrafts.some(item => item.stockLimit !== undefined && (!Number.isInteger(item.stockLimit) || item.stockLimit < 1))) {
      setSubmitError('限量數量請填寫 1 以上的整數，或留空不限制。');
      return;
    }
    if (productDrafts.some(item => (Object.values(item.memberStockLimits || {}) as (number | undefined)[]).some(limit => limit !== undefined && (!Number.isInteger(limit) || limit < 1)))) {
      setSubmitError('各團員限量請填寫 1 以上的整數，或留空代表該團員不限量。');
      return;
    }
    if (productDrafts.some(item => item.galleryImages.length === 0)) {
      setSubmitError('請為每個商品上傳至少一張圖片，圖片會獨立綁定該商品。');
      return;
    }
    if (galleryImages.length === 0) {
      setSubmitError('請上傳團務主圖與細節圖。');
      return;
    }

    const primaryImage = galleryImages[0] || '';

    const originalBonusMode = editingProduct?.bonusCardTriggerMode || (editingProduct?.bonusCardThreshold ? 'spend' : 'none');
    const firstBonusGroup = editingProduct?.bonusCardGroups?.[0];
    const campaignName = campaign.trim() || '10th_Anniversary';
    const sameGroupScope = Boolean(firstBonusGroup && (!firstBonusGroup.artist || firstBonusGroup.artist === artist) && (!firstBonusGroup.campaign || firstBonusGroup.campaign === campaignName));
    const firstBonusGroupId = sameGroupScope ? firstBonusGroup!.id : firstBonusGroup ? `bonus-${primaryProductId}-${artist}-${campaignName}` : `legacy-${artist}-${campaignName}`;
    const firstBonusEligibleIds = bonusCardRewardProductIds.filter(id => productDrafts.some(item => item.id === id));
    const firstBonusGroupUnchanged = Boolean(firstBonusGroup)
      && firstBonusGroup.id === firstBonusGroupId
      && (!firstBonusGroup.artist || firstBonusGroup.artist === artist)
      && (!firstBonusGroup.campaign || firstBonusGroup.campaign === (campaign.trim() || '10th_Anniversary'))
        && firstBonusGroup.name === (bonusCardGroupName.trim() || '舊制特典組')
        && (firstBonusGroup.fulfillmentMode ?? 'preference') === bonusCardFulfillmentMode
      && firstBonusGroup.displayOrder === bonusCardDisplayOrder
      && firstBonusGroup.triggerMode === bonusCardTriggerMode
      && firstBonusGroup.threshold === (bonusCardTriggerMode === 'spend' ? bonusCardThreshold : undefined)
      && firstBonusGroup.thresholdCurrency === (bonusCardTriggerMode === 'spend' ? bonusCardThresholdCurrency || 'TWD' : undefined)
      && firstBonusGroup.quantityStep === (bonusCardTriggerMode === 'quantity' ? bonusCardQuantityStep : undefined)
      && firstBonusGroup.quantityAward === (bonusCardTriggerMode === 'quantity' ? bonusCardQuantityAward : undefined)
      && JSON.stringify(firstBonusGroup.eligibleProductIds) === JSON.stringify(firstBonusEligibleIds)
        && firstBonusGroup.setSize === bonusCardSetSize
        && firstBonusGroup.reserveSets === bonusCardReserveSets
        && JSON.stringify(firstBonusGroup.members) === JSON.stringify(cardMembers)
        && firstBonusGroup.preferenceRequired === bonusCardPreferenceRequired
        && firstBonusGroup.allowAllMembers === bonusCardAllowAllMembers
        && firstBonusGroup.allowSealed === bonusCardAllowSealed
        && firstBonusGroup.sealedCardVisibility === bonusCardSealedVisibility
        && firstBonusGroup.preferenceDeadlineAt === (bonusCardPreferenceDeadlineAt ? new Date(bonusCardPreferenceDeadlineAt).toISOString() : undefined)
        && firstBonusGroup.description === bonusCardGroupDescription
        && firstBonusGroup.imageUrl === bonusCardGroupImageUrl
        && JSON.stringify(firstBonusGroup.cards || []) === JSON.stringify(cardMembers.map(member => bonusCardCards.find(card => card.member === member) || { member }));
      const bonusCardSettingsUnchanged = Boolean(editingProduct)
      && originalBonusMode === bonusCardTriggerMode
      && (editingProduct?.bonusCardThreshold || undefined) === (bonusCardTriggerMode === 'spend' ? bonusCardThreshold : undefined)
      && (editingProduct?.bonusCardThresholdCurrency || undefined) === (bonusCardTriggerMode === 'spend' ? bonusCardThresholdCurrency : undefined)
      && (editingProduct?.bonusCardQuantityStep || undefined) === (bonusCardTriggerMode === 'quantity' ? bonusCardQuantityStep : undefined)
      && (editingProduct?.bonusCardQuantityAward || undefined) === (bonusCardTriggerMode === 'quantity' ? bonusCardQuantityAward : undefined)
      && JSON.stringify(editingProduct?.bonusCardRewardProductIds || []) === JSON.stringify(bonusCardTriggerMode === 'quantity' ? bonusCardRewardProductIds.filter(id => productDrafts.some(item => item.id === id)) : [])
      && (editingProduct?.bonusCardSetSize || undefined) === (bonusCardTriggerMode !== 'none' ? bonusCardSetSize : undefined)
      && JSON.stringify(editingProduct?.bonusCardMembers || []) === JSON.stringify(bonusCardTriggerMode !== 'none' ? cardMembers : [])
      && (editingProduct?.bonusCardReserveSets || 0) === (bonusCardTriggerMode !== 'none' ? bonusCardReserveSets : 0);
    const bonusCardGroups = [
      ...(bonusCardTriggerMode === 'none' ? [] : [{
        id: firstBonusGroupId,
        artist,
        campaign: campaign.trim() || '10th_Anniversary',
        name: bonusCardGroupName.trim() || '舊制特典組',
        fulfillmentMode: bonusCardFulfillmentMode,
        triggerMode: bonusCardTriggerMode as 'spend' | 'quantity',
        threshold: bonusCardTriggerMode === 'spend' ? bonusCardThreshold : undefined,
        thresholdCurrency: bonusCardTriggerMode === 'spend' ? bonusCardThresholdCurrency || 'TWD' : undefined,
        quantityStep: bonusCardTriggerMode === 'quantity' ? bonusCardQuantityStep : undefined,
        quantityAward: bonusCardTriggerMode === 'quantity' ? bonusCardQuantityAward : undefined,
        eligibleProductIds: bonusCardRewardProductIds.filter(id => productDrafts.some(item => item.id === id)),
        setSize: bonusCardSetSize, reserveSets: bonusCardReserveSets, members: cardMembers,
        displayOrder: bonusCardDisplayOrder,
        preferenceRequired: bonusCardPreferenceRequired, allowAllMembers: bonusCardAllowAllMembers,
        allowSealed: bonusCardAllowSealed, sealedCardVisibility: bonusCardSealedVisibility, preferenceDeadlineAt: bonusCardPreferenceDeadlineAt ? new Date(bonusCardPreferenceDeadlineAt).toISOString() : undefined, description: bonusCardGroupDescription.trim(), imageUrl: bonusCardGroupImageUrl.trim() || undefined,
        cards: cardMembers.map(member => { const card = bonusCardCards.find(item => item.member === member); return { member, imageUrl: card?.imageUrl?.trim() || undefined, note: card?.note?.trim() || undefined }; }),
        updatedAt: firstBonusGroupUnchanged ? firstBonusGroup?.updatedAt : new Date().toISOString(),
        inventory: firstBonusGroupUnchanged ? firstBonusGroup?.inventory ?? editingProduct?.bonusCardInventory : undefined,
        allocation: firstBonusGroupUnchanged ? firstBonusGroup?.allocation ?? editingProduct?.bonusCardAllocation : undefined,
      }]),
      ...additionalBonusGroups.map(group => {
        const members = parseMemberOptions(group.membersText);
        const old = editingProduct?.bonusCardGroups?.find(value => value.id === group.id);
        const cards = members.map(member => { const card = group.cards.find(item => item.member === member); return { member, imageUrl: card?.imageUrl?.trim() || undefined, note: card?.note?.trim() || undefined }; });
        const unchanged = Boolean(old) && old?.name === group.name && (old.fulfillmentMode ?? 'preference') === group.fulfillmentMode && old.triggerMode === group.triggerMode && old.threshold === (group.triggerMode === 'spend' ? group.threshold : undefined) && old.thresholdCurrency === (group.triggerMode === 'spend' ? group.thresholdCurrency : undefined) && old.quantityStep === (group.triggerMode === 'quantity' ? group.quantityStep : undefined) && old.quantityAward === (group.triggerMode === 'quantity' ? group.quantityAward : undefined) && JSON.stringify(old.eligibleProductIds) === JSON.stringify(group.eligibleProductIds) && old.setSize === group.setSize && old.reserveSets === group.reserveSets && JSON.stringify(old.members) === JSON.stringify(members) && old.preferenceRequired === group.preferenceRequired && old.allowAllMembers === group.allowAllMembers && old.allowSealed === group.allowSealed && old.sealedCardVisibility === group.sealedCardVisibility && old.preferenceDeadlineAt === (group.preferenceDeadlineAt ? new Date(group.preferenceDeadlineAt).toISOString() : undefined) && old.description === group.description && old.imageUrl === group.imageUrl && old.displayOrder === group.displayOrder && JSON.stringify(old.cards || []) === JSON.stringify(cards);
        return { id: group.id, artist, campaign: campaign.trim() || '10th_Anniversary', name: group.name.trim() || '特典組', fulfillmentMode: group.fulfillmentMode, triggerMode: group.triggerMode, threshold: group.triggerMode === 'spend' ? group.threshold : undefined, thresholdCurrency: group.triggerMode === 'spend' ? group.thresholdCurrency : undefined, quantityStep: group.triggerMode === 'quantity' ? group.quantityStep : undefined, quantityAward: group.triggerMode === 'quantity' ? group.quantityAward : undefined, eligibleProductIds: group.eligibleProductIds.filter(id => productDrafts.some(item => item.id === id)), setSize: group.setSize, reserveSets: group.reserveSets, members, cards, displayOrder: group.displayOrder, preferenceRequired: group.preferenceRequired, allowAllMembers: group.allowAllMembers, allowSealed: group.allowSealed, sealedCardVisibility: group.sealedCardVisibility, preferenceDeadlineAt: group.preferenceDeadlineAt ? new Date(group.preferenceDeadlineAt).toISOString() : undefined, description: group.description.trim(), imageUrl: group.imageUrl.trim() || undefined, updatedAt: unchanged ? old?.updatedAt : new Date().toISOString(), inventory: unchanged ? old?.inventory : undefined, allocation: unchanged ? old?.allocation : undefined };
      }),
    ];
    const commonProductFields: Omit<Product, 'id' | 'title' | 'price' | 'originalPrice' | 'krwPrice' | 'jpyPrice' | 'targetUnits' | 'memberOptions'> = {
      ...(editingProduct || {} as Product),
      artist,
      campaign: campaign.trim() || '10th_Anniversary',
      category,
      status: editingProduct?.status || 'active',
      deadline: undefined,
      unpublishAt: unpublishAt || null,
      archived: editingProduct?.archived || false,
      currentUnits: editingProduct?.currentUnits || 0,
      imageUrl: primaryProductImages[0] || '',
      gallery: primaryProductImages,
      listingImageUrl: primaryImage,
      listingGallery: galleryImages,
      pobDetail,
      description,
      releaseDateText,
      features: editingProduct?.features || ['韓國 JYP 原廠授權採購', '官方特典 POB 保證無損', '計入韓國銷量大榜', '加厚防撞箱超商配送'],
      isHot,
      isOfficialLicense: true,
      paymentMethod,
      bonusCardTriggerMode,
      bonusCardGroups,
      bonusCardAllocation: bonusCardSettingsUnchanged ? editingProduct?.bonusCardAllocation : undefined,
      bonusCardRewardProductIds: bonusCardTriggerMode === 'quantity' ? bonusCardRewardProductIds.filter(id => productDrafts.some(item => item.id === id)) : undefined,
      bonusCardQuantityStep: bonusCardTriggerMode === 'quantity' ? bonusCardQuantityStep : undefined,
      bonusCardQuantityAward: bonusCardTriggerMode === 'quantity' ? bonusCardQuantityAward : undefined,
      bonusCardThreshold: bonusCardTriggerMode === 'spend' ? bonusCardThreshold : undefined,
      bonusCardThresholdCurrency: bonusCardTriggerMode === 'spend' ? bonusCardThresholdCurrency : undefined,
      bonusCardSetSize: bonusCardTriggerMode !== 'none' ? bonusCardSetSize : undefined,
      bonusCardMembers: bonusCardTriggerMode !== 'none' ? cardMembers : undefined,
      bonusCardReserveSets: bonusCardTriggerMode !== 'none' ? bonusCardReserveSets : 0,
      deductShippingToSecondPayment,
    };

    const getItemImages = (item: typeof productDrafts[number]) => {
      return {
        imageUrl: item.galleryImages[0] || primaryImage,
        gallery: item.galleryImages,
        variantImages: undefined,
      };
    };

    if (isEditingGroup && editingProducts && onUpdateProduct) {
      const listingGroupId = editingProducts[0].listingGroupId || `group-${Date.now()}`;
      const groupUpdates = productDrafts.flatMap(item => {
        const product = editingProducts.find(existing => existing.id === item.id);
        if (!product) return [];
        return [{
        ...product,
        ...commonProductFields,
        ...getItemImages(item),
        listingGroupId,
        listingOrder: listingOrderById.get(item.id) ?? productDrafts.indexOf(item),
        id: product.id,
        title: item.title.trim(),
        price: Number(item.price),
        originalPrice: Math.round(Number(item.price) * 1.15),
        krwPrice: item.krwPrice ? Number(item.krwPrice) : undefined,
        jpyPrice: item.jpyPrice ? Number(item.jpyPrice) : undefined,
        purchaseLimit: item.purchaseLimit,
        stockLimit: item.stockLimit,
        memberStockLimits: item.memberStockLimits,
        currentUnits: product.currentUnits,
        targetUnits: Number(targetUnits) || 50,
        memberOptions: item.is_random_item || item.canChooseMember ? parseMemberOptions(item.memberOptionsText) : [],
        is_random_item: item.is_random_item,
        set_size: item.set_size,
        bonusCardEligible: item.bonusCardEligible,
        status: product.status,
        archived: product.archived,
        }];
      });

      for (const [index, product] of groupUpdates.entries()) {
        const saved = await onUpdateProduct(product);
        if (!saved) {
          setSubmitError(`團務更新至第 ${index + 1} 項時失敗；請至後台確認已更新的商品後再重試。`);
          return;
        }
      }
      const existingIds = new Set(editingProducts.map(product => product.id));
      const newProducts = productDrafts.filter(item => !existingIds.has(item.id));
      for (const [index, item] of newProducts.entries()) {
        const product: Product = {
          ...commonProductFields,
          ...getItemImages(item),
          listingGroupId,
          listingOrder: listingOrderById.get(item.id) ?? productDrafts.indexOf(item),
          id: item.id,
          title: item.title.trim(),
          price: Number(item.price),
          originalPrice: Math.round(Number(item.price) * 1.15),
          krwPrice: item.krwPrice ? Number(item.krwPrice) : undefined,
          jpyPrice: item.jpyPrice ? Number(item.jpyPrice) : undefined,
          purchaseLimit: item.purchaseLimit,
          stockLimit: item.stockLimit,
          memberStockLimits: item.memberStockLimits,
          targetUnits: Number(targetUnits) || 50,
          memberOptions: item.is_random_item || item.canChooseMember ? parseMemberOptions(item.memberOptionsText) : [],
          is_random_item: item.is_random_item,
          set_size: item.set_size,
          bonusCardEligible: item.bonusCardEligible,
        };
        const saved = await onAddProduct(product);
        if (!saved) {
          setSubmitError(`新增第 ${index + 1} 項商品失敗；已完成的團務更新仍保留，請至後台確認後再重試。`);
          return;
        }
      }
      if (removedExistingProductIds.length) {
        if (!onArchiveProducts || !(await onArchiveProducts(removedExistingProductIds))) {
          setSubmitError('團務商品已更新，但移除商品下架失敗；請重新進入編輯確認商品狀態。');
          return;
        }
      }
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      setSubmittedSuccess(true);
      setTimeout(() => onNavigate('admin'), 1500);
      return;
    }

    const now = Date.now();
    const listingGroupId = editingProduct?.listingGroupId || `group-${now}`;
    const productsToPublish: Product[] = productDrafts.map((item, index) => ({
        ...commonProductFields,
        ...getItemImages(item),
        listingGroupId,
        listingOrder: listingOrderById.get(item.id) ?? index,
        id: item.id,
        title: item.title.trim(),
        price: Number(item.price),
        originalPrice: Math.round(Number(item.price) * 1.15),
        krwPrice: item.krwPrice ? Number(item.krwPrice) : undefined,
        jpyPrice: item.jpyPrice ? Number(item.jpyPrice) : undefined,
        purchaseLimit: item.purchaseLimit,
        stockLimit: item.stockLimit,
        memberStockLimits: item.memberStockLimits,
        targetUnits: Number(targetUnits) || 50,
        memberOptions: item.is_random_item || item.canChooseMember ? parseMemberOptions(item.memberOptionsText) : [],
        is_random_item: item.is_random_item,
        set_size: item.set_size,
        bonusCardEligible: item.bonusCardEligible,
      }));

    for (const [index, product] of productsToPublish.entries()) {
      const saved = editingProduct && index === 0 && onUpdateProduct
        ? await onUpdateProduct(product)
        : await onAddProduct(product);
      if (!saved) {
        setSubmitError(productsToPublish.length > 1
          ? `第 ${index + 1} 項儲存失敗；先前已成功發布的品項仍保留，請至後台確認後再重試。`
          : '儲存失敗，請確認管理員登入狀態後重試。');
        return;
      }
    }
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    setSubmittedSuccess(true);
    setTimeout(() => {
      onNavigate(editingProduct ? 'admin' : 'products');
    }, 1500);
  };

  // Requirement 2: 一般會員沒有看團務後台的權限
  if (!isAdmin) {
    return (
      <div className="space-y-10">
        <PageHeader
          title="開立周邊團務 · 權限受限"
          description="新增周邊與開立團務僅限官方主團長與管理員操作，一般會員無權限存取。"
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
                一般會員無權限開立周邊團務
              </h2>
              <p className="text-sm text-slate-500 leading-relaxed max-w-md mx-auto">
                您目前的登入身分為一般會員【{currentUser?.name || '一般粉絲'}】。
                開立官方藝人周邊團務與設定收款方式僅限官方主團長操作。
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
        title={editingProduct ? '編輯團務周邊介紹' : '開立全新官方周邊團務'}
        description={editingProduct
          ? '一次更新團務共用介紹與設定，也可修改各商品內容及專屬圖片。'
          : '同一團務可一次上架多款不同售價商品；每個商品有自己的圖片，團員規格共用該商品圖片。'}
        tag={editingProduct ? '管理員 · 編輯團務' : '管理員 · 新增周邊'}
        actionText="← 返回後台面板"
        onActionClick={() => onNavigate('admin')}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* LEFT FORM (7 cols) */}
          <div className="lg:col-span-7 bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-xs space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-5 h-5 text-rose-600" />
                <span>{editingProduct ? '編輯團務基本資料' : '團務周邊基本資料填寫'}</span>
              </h3>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded flex items-center gap-1 font-medium">
                  <Check className="w-3 h-3" /> 草稿自動儲存中
                </span>
                <button
                  type="button"
                  onClick={handleClearDraft}
                  className="text-xs text-slate-400 hover:text-rose-600 flex items-center gap-1 transition-colors"
                  title="重設清空草稿"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重設</span>
                </button>
              </div>
            </div>

            {submittedSuccess && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-semibold flex items-center gap-2">
                <Check className="w-4 h-4" />
                <span>{editingProduct ? (isEditingGroup ? `團務內 ${editingProducts?.length || 0} 項商品已更新！` : additionalProducts.length ? `團務商品已更新，並新增 ${additionalProducts.length} 款同團商品！` : '商品介紹已更新！') : '團務與團內商品已成功發布！'} 正在返回管理頁面...</span>
              </div>
            )}

              <form noValidate onSubmit={handleSubmit} className="space-y-5">
                {submitError && <p role="alert" data-product-submit-error className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">{submitError}</p>}
              {/* TWO-LEVEL HIERARCHY: Artist (Level 1) & Campaign (Level 2) */}
              <div className="p-4 bg-rose-50/50 rounded-2xl border border-rose-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-rose-600" />
                    <span>官方商品分類（藝人團體 → 主題）</span>
                  </span>
                  <span className="text-[10px] text-rose-600 bg-rose-100/70 px-2 py-0.5 rounded font-mono font-medium">
                    Strict Hierarchy
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-800 block mb-1">
                      藝人團體 (Artist) <span className="text-rose-500">*</span>
                    </label>
                    <select
                      required
                      value={artist}
                      onChange={e => {
                        const nextArtist = e.target.value as Artist;
                        setArtist(nextArtist);
                        if (!editingProduct) {
                          const snapshot = getArtistMemberSnapshot(artistMemberModules, nextArtist);
                          if (snapshot.members.length) {
                            const members = snapshot.members;
                            setBonusCardMembersText(members.join(', '));
                            setBonusCardSetSize(snapshot.setSize);
                            setMemberOptionsText(members.join(', '));
                            setRandomSetSize(snapshot.setSize);
                            setAdditionalBonusGroups(groups => groups.map(group => ({ ...group, membersText: members.join(', '), setSize: snapshot.setSize })));
                            setAdditionalProducts(products => products.map(product => ({ ...product, memberOptionsText: members.join(', '), set_size: snapshot.setSize })));
                          }
                        }
                      }}
                      className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-rose-500 font-bold text-slate-900"
                    >
                      <option value="">請選擇藝人團體</option>
                      {editingProduct && !activeGroups.some(group => group.name === editingProduct.artist) && (
                        <option value={editingProduct.artist}>{editingProduct.artist}（已停用）</option>
                      )}
                      {activeGroups.map(group => <option key={group.id} value={group.name}>{group.display_name}{group.kr_name ? ` (${group.kr_name})` : ''}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-800 block mb-1">
                      主題 <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="例：10th_Anniversary、WorldTour_MD、FanMeeting_3rd"
                      value={campaign}
                      onChange={e => setCampaign(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm font-mono font-bold rounded-xl border border-slate-300 bg-white focus:outline-rose-500 text-slate-900"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="text-[10px] text-slate-500 self-center">快速代入開放中的主題：</span>
                  {openCampaigns.map(tag => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setCampaign(tag)}
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-full border transition-colors ${
                        campaign === tag
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-rose-300'
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                  {!isLoadingOpenCampaigns && openCampaigns.length === 0 && (
                    <span className="text-[10px] text-slate-400 self-center">目前沒有開放中的主題</span>
                  )}
                  {isLoadingOpenCampaigns && <span className="text-[10px] text-slate-400 self-center">載入開放中的主題…</span>}
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  📌 提示：不同主題販售同名商品（如「隨機小卡」）時，系統會依主題分開統計庫存與價格。
                </p>
              </div>

              {/* Category shared by this theme's products */}
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    商品類別 <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={category}
                    onChange={e => setCategory(e.target.value as ProductCategory)}
                    className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-white focus:outline-rose-500 font-medium"
                  >
                    <option value="">請選擇商品類別</option>
                    <option value="手燈/應援物">手燈 / 應援物</option>
                    <option value="演唱會/巡迴周邊">演唱會 / 巡迴周邊</option>
                    <option value="回歸專輯與特典">回歸專輯與通路特典</option>
                    <option value="年曆與會員禮">年曆與官方會員禮</option>
                    <option value="快閃店限定">快閃店限定周邊</option>
                    <option value="服飾生活周邊">服飾生活配件周邊</option>
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50/70 p-4 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deductShippingToSecondPayment}
                  onChange={event => setDeductShippingToSecondPayment(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded text-rose-600 focus:ring-rose-500"
                />
                <span>
                  本團商品定價已含運費（所有訂單自動扣 $20 轉為二補運費）
                  <span className="mt-1 block text-[10px] font-normal text-slate-500">此設定套用於本團所有商品；買家結帳時每筆訂單扣一次，並列入二補金額。</span>
                </span>
              </label>

              <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
                <div><h4 className="text-sm font-bold text-amber-950">官方特典／滿額贈卡設定</h4><p className="mt-1 text-[11px] text-amber-900/70">同團務可建立多組特典；每組只計算自己的指定商品，卡片庫存與志願分開管理。</p></div>
                {bonusCardTriggerMode !== 'none' && <>
                  <label className="block text-[11px] font-semibold text-slate-700">第一組特典名稱／通路<input value={bonusCardGroupName} onChange={event => setBonusCardGroupName(event.target.value)} placeholder="例如 FANS 通路" className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /></label>
                  <label className="block text-[11px] font-semibold text-slate-700">贈送方式<select value={bonusCardFulfillmentMode} onChange={event => setBonusCardFulfillmentMode(event.target.value as 'preference' | 'random' | 'fixed')} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"><option value="preference">需填志願／依庫存分配</option><option value="random">隨機贈送，不進配卡隊列</option><option value="fixed">固定贈送，不進配卡隊列</option></select></label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <label className="text-[11px] font-semibold text-slate-700">顯示順序<input type="number" min={0} step={1} value={bonusCardDisplayOrder} onChange={event => setBonusCardDisplayOrder(Math.max(0, Number(event.target.value) || 0))} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /></label>
                    <label className="block text-[11px] font-semibold text-slate-700">特典組說明<textarea value={bonusCardGroupDescription} onChange={event => setBonusCardGroupDescription(event.target.value)} rows={2} maxLength={2000} placeholder="說明本組特典內容與領取方式" className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /></label>
                    <div className="block text-[11px] font-semibold text-slate-700"><span>特典組圖片</span><label className={`mt-1 inline-flex cursor-pointer items-center rounded-lg bg-slate-900 px-3 py-2 text-[10px] font-bold text-white ${isUploadingImages ? 'pointer-events-none opacity-60' : ''}`}>{isUploadingImages ? '上傳中…' : '從資料夾上傳'}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={isUploadingImages} className="sr-only" onChange={event => void handleBonusImageSelected(event, setBonusCardGroupImageUrl)} /></label>{bonusCardGroupImageUrl && <img src={bonusCardGroupImageUrl} alt={`${bonusCardGroupName}特典預覽`} className="mt-2 max-h-32 rounded-lg border border-amber-100 object-contain" />}</div>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[10px] font-semibold text-slate-700">
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={bonusCardPreferenceRequired} onChange={event => setBonusCardPreferenceRequired(event.target.checked)} />買家必須填完整志願</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={bonusCardAllowAllMembers} onChange={event => setBonusCardAllowAllMembers(event.target.checked)} />允許選全成員</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={bonusCardAllowSealed} onChange={event => setBonusCardAllowSealed(event.target.checked)} />允許不代拆</label>
                  </div>
                  {bonusCardAllowSealed && <label className="block text-[11px] font-semibold text-slate-700">不代拆包裝是否看得到卡面<select value={bonusCardSealedVisibility} onChange={event => setBonusCardSealedVisibility(event.target.value as 'visible' | 'opaque')} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"><option value="visible">透明／看得到卡面：依完整志願分配未拆封卡</option><option value="opaque">不透明／看不到卡面：隨機拿取，不扣拆卡庫存</option></select></label>}
                  <label className="block text-[11px] font-semibold text-slate-700">補填志願截止時間（選填）<input type="datetime-local" value={bonusCardPreferenceDeadlineAt} onChange={event => setBonusCardPreferenceDeadlineAt(event.target.value)} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /><span className="mt-1 block text-[10px] text-slate-500">截止前未填訂單保留待補；截止後才列入隨機分配。</span></label>
                </>}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {([['none', '不啟用'], ['spend', '依消費金額累計（滿額贈）'], ['quantity', '依指定商品數量累計']] as const).map(([mode, label]) => <button key={mode} type="button" onClick={() => setBonusCardTriggerMode(mode)} className={`rounded-xl border px-3 py-2 text-xs font-bold ${bonusCardTriggerMode === mode ? 'border-rose-400 bg-white text-rose-700 ring-1 ring-rose-200' : 'border-amber-200 bg-white/70 text-slate-600'}`}>{label}</button>)}
                </div>
                {bonusCardTriggerMode === 'spend' && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="text-[11px] font-semibold text-slate-700"><label htmlFor="bonus-card-currency">滿額門檻幣別</label><select id="bonus-card-currency" value={bonusCardThresholdCurrency} onChange={event => setBonusCardThresholdCurrency(event.target.value as Product['bonusCardThresholdCurrency'])} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm"><option value="TWD">新台幣（NT$）</option><option value="KRW">韓幣（₩）</option><option value="JPY">日幣（¥）</option></select></div>
                  <label className="text-[11px] font-semibold text-slate-700">每滿金額<input type="number" min={1} step={1} value={bonusCardThreshold || ''} onChange={event => setBonusCardThreshold(Number(event.target.value) || 0)} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /></label>
                  <div className="sm:col-span-2"><p className="mb-1 text-[11px] font-semibold text-slate-700">本組可計入滿額的商品</p><div className="grid gap-2 sm:grid-cols-2">{[{ id: primaryProductId, title }, ...additionalProducts].map(item => <label key={item.id} className="flex items-center gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={bonusCardRewardProductIds.includes(item.id)} onChange={event => setBonusCardRewardProductIds(current => event.target.checked ? [...new Set([...current, item.id])] : current.filter(id => id !== item.id))} className="rounded border-amber-400 text-rose-600" /><span>{item.title.trim() || '未命名商品'}</span></label>)}</div></div>
                </div>}
                {bonusCardTriggerMode === 'quantity' && <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-slate-700">指定可享特典的商品（可多選）</p>
                  <div className="grid gap-2 sm:grid-cols-2">{[{ id: primaryProductId, title }, ...additionalProducts].map(item => <label key={item.id} className="flex items-center gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={bonusCardRewardProductIds.includes(item.id)} onChange={event => setBonusCardRewardProductIds(current => event.target.checked ? [...new Set([...current, item.id])] : current.filter(id => id !== item.id))} className="rounded border-amber-400 text-rose-600" /><span>{item.title.trim() || '未命名商品'}</span></label>)}</div>
                  <div className="grid grid-cols-2 gap-3"><label className="text-[11px] font-semibold text-slate-700">每購買幾件<input type="number" min={1} step={1} value={bonusCardQuantityStep} onChange={event => setBonusCardQuantityStep(Number(event.target.value) || 1)} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /></label><label className="text-[11px] font-semibold text-slate-700">贈送張數<input type="number" min={1} step={1} value={bonusCardQuantityAward} onChange={event => setBonusCardQuantityAward(Number(event.target.value) || 1)} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /></label></div>
                </div>}
                {bonusCardTriggerMode !== 'none' && <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="text-[11px] font-semibold text-slate-700">完整一套張數<input type="number" min={1} step={1} value={bonusCardSetSize} onChange={event => setBonusCardSetSize(Number(event.target.value) || 1)} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /></label><label className="text-[11px] font-semibold text-slate-700">預留販售套數<input type="number" min={0} step={1} value={bonusCardReserveSets} onChange={event => setBonusCardReserveSets(Number(event.target.value) || 0)} className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /></label></div>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><label className="block text-[11px] font-semibold text-slate-700">特典卡成員名單<input type="text" value={bonusCardMembersText} onChange={event => setBonusCardMembersText(event.target.value)} placeholder="依藝人團體自動帶入成員" className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm" /><span className="mt-1 block text-[10px] text-slate-500">以逗號或頓號分隔，必須與一套張數相同且不能重複。帶入後可單獨編輯。</span></label><label className="block text-[10px] font-semibold text-slate-600">套用其他成員模組<select value="" onChange={event => { const members = getArtistMembers(artistMemberModules, event.target.value); if (!members.length) return; setBonusCardMembersText(members.join(', ')); setBonusCardSetSize(members.length); }} className="mt-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs"><option value="">選擇模組</option>{artistMemberModules.map(module => <option key={module.id} value={module.artist}>{module.artist}（{module.members.length} 人）</option>)}</select></label></div>
                </>}
                <div className="space-y-2 border-t border-amber-200 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold text-amber-950">其他通路／特典組</p><button type="button" onClick={() => { const snapshot = getArtistMemberSnapshot(artistMemberModules, artist); setAdditionalBonusGroups(groups => [...groups, { id: `bonus-group-${Date.now()}`, name: '', fulfillmentMode: 'preference', triggerMode: 'spend', threshold: 0, thresholdCurrency: 'KRW', quantityStep: 1, quantityAward: 1, eligibleProductIds: [], setSize: snapshot.setSize || 1, reserveSets: 0, membersText: snapshot.members.join(', '), preferenceRequired: true, allowAllMembers: true, allowSealed: true, sealedCardVisibility: 'opaque', description: '', imageUrl: '', displayOrder: groups.length + 1, cards: [] }]); }} className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-amber-900">＋新增特典組</button></div>
                  {additionalBonusGroups.map((group, index) => {
                    const updateGroup = (updates: Partial<AdditionalBonusGroupDraft>) => setAdditionalBonusGroups(groups => groups.map(item => item.id === group.id ? { ...item, ...updates } : item));
                    const moveGroup = (direction: -1 | 1) => setAdditionalBonusGroups(groups => {
                      const currentIndex = groups.findIndex(item => item.id === group.id);
                      const targetIndex = currentIndex + direction;
                      if (targetIndex < 0 || targetIndex >= groups.length) return groups;
                      const next = [...groups];
                      [next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]];
                      return next.map((item, order) => ({ ...item, displayOrder: order + 1 }));
                    });
                    return <div key={group.id} className="space-y-2 rounded-xl border border-amber-200 bg-white p-3">
                      <div className="flex items-center gap-2"><span className="text-[10px] font-bold text-slate-500">順序 {index + 2}</span><button type="button" disabled={index === 0} onClick={() => moveGroup(-1)} aria-label="特典組上移" className="rounded-lg border border-amber-200 px-2 py-2 text-amber-800 disabled:opacity-40"><ArrowUp className="h-3.5 w-3.5" /></button><button type="button" disabled={index === additionalBonusGroups.length - 1} onClick={() => moveGroup(1)} aria-label="特典組下移" className="rounded-lg border border-amber-200 px-2 py-2 text-amber-800 disabled:opacity-40"><ArrowDown className="h-3.5 w-3.5" /></button><input value={group.name} onChange={event => updateGroup({ name: event.target.value })} placeholder={`第 ${index + 2} 組名稱，例如 MP 通路`} className="min-w-0 flex-1 rounded-lg border border-amber-200 px-2.5 py-2 text-xs font-semibold" /><button type="button" onClick={() => setAdditionalBonusGroups(groups => groups.filter(item => item.id !== group.id))} aria-label="刪除特典組" className="rounded-lg border border-rose-200 px-2 py-2 text-rose-700"><Trash2 className="h-4 w-4" /></button></div>
                      <label className="block text-[10px] font-semibold text-slate-600">贈送方式<select value={group.fulfillmentMode} onChange={event => updateGroup({ fulfillmentMode: event.target.value as 'preference' | 'random' | 'fixed' })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2"><option value="preference">需填志願／依庫存分配</option><option value="random">隨機贈送，不進配卡隊列</option><option value="fixed">固定贈送，不進配卡隊列</option></select></label>
                      <div className="grid grid-cols-2 gap-2"><label className="text-[10px] font-semibold text-slate-600">觸發方式<select value={group.triggerMode} onChange={event => updateGroup({ triggerMode: event.target.value as 'spend' | 'quantity' })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2"><option value="spend">依消費金額累計</option><option value="quantity">依指定商品數量</option></select></label><label className="text-[10px] font-semibold text-slate-600">完整一套張數<input type="number" min={1} value={group.setSize} onChange={event => updateGroup({ setSize: Number(event.target.value) || 1 })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2" /></label></div>
                      <p className="text-[10px] font-semibold text-slate-600">本組指定商品（只能計入本組）</p><div className="grid gap-1 sm:grid-cols-2">{[{ id: primaryProductId, title }, ...additionalProducts].map(item => <label key={item.id} className="flex items-center gap-2 rounded border border-slate-100 px-2 py-1.5 text-[10px] text-slate-700"><input type="checkbox" checked={group.eligibleProductIds.includes(item.id)} onChange={event => updateGroup({ eligibleProductIds: event.target.checked ? [...new Set([...group.eligibleProductIds, item.id])] : group.eligibleProductIds.filter(id => id !== item.id) })} />{item.title.trim() || '未命名商品'}</label>)}</div>
                      {group.triggerMode === 'spend' ? <div className="grid grid-cols-2 gap-2"><label className="text-[10px] font-semibold text-slate-600">門檻幣別<select value={group.thresholdCurrency} onChange={event => updateGroup({ thresholdCurrency: event.target.value as AdditionalBonusGroupDraft['thresholdCurrency'] })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2"><option value="TWD">新台幣</option><option value="KRW">韓幣</option><option value="JPY">日幣</option></select></label><label className="text-[10px] font-semibold text-slate-600">每滿金額<input type="number" min={1} value={group.threshold || ''} onChange={event => updateGroup({ threshold: Number(event.target.value) || 0 })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2" /></label></div> : <div className="grid grid-cols-2 gap-2"><label className="text-[10px] font-semibold text-slate-600">每購買幾件<input type="number" min={1} value={group.quantityStep} onChange={event => updateGroup({ quantityStep: Number(event.target.value) || 1 })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2" /></label><label className="text-[10px] font-semibold text-slate-600">贈送張數<input type="number" min={1} value={group.quantityAward} onChange={event => updateGroup({ quantityAward: Number(event.target.value) || 1 })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2" /></label></div>}
                      <div className="grid gap-2 sm:grid-cols-2"><label className="text-[10px] font-semibold text-slate-600">預留販售套數<input type="number" min={0} value={group.reserveSets} onChange={event => updateGroup({ reserveSets: Number(event.target.value) || 0 })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2" /></label><label className="text-[10px] font-semibold text-slate-600">套用成員模組<select value="" onChange={event => { const members = getArtistMembers(artistMemberModules, event.target.value); if (members.length) updateGroup({ membersText: members.join(', '), setSize: members.length }); }} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2"><option value="">選擇團體名單（目前 {parseMemberOptions(group.membersText).length} 人）</option>{artistMemberModules.map(module => <option key={module.id} value={module.artist}>{module.artist}（{module.members.length} 人）</option>)}</select></label></div><label className="block text-[10px] font-semibold text-slate-600">特典卡成員名單<input value={group.membersText} onChange={event => updateGroup({ membersText: event.target.value })} placeholder="依藝人團體自動帶入成員" className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2" /><span className="mt-1 block text-[10px] text-slate-500">帶入後可單獨修改；不會回寫成員模組。</span></label>
                      <div className="grid gap-2 sm:grid-cols-2"><label className="text-[10px] font-semibold text-slate-600">特典組說明<textarea value={group.description} onChange={event => updateGroup({ description: event.target.value })} rows={2} maxLength={2000} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2" /></label><div className="text-[10px] font-semibold text-slate-600"><span>特典組圖片</span><label className={`mt-1 inline-flex cursor-pointer rounded-lg bg-slate-900 px-2 py-2 text-[10px] font-bold text-white ${isUploadingImages ? 'pointer-events-none opacity-60' : ''}`}>{isUploadingImages ? '上傳中…' : '從資料夾上傳'}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={isUploadingImages} className="sr-only" onChange={event => void handleBonusImageSelected(event, imageUrl => updateGroup({ imageUrl }))} /></label>{group.imageUrl && <img src={group.imageUrl} alt={`${group.name || '特典組'}預覽`} className="mt-2 max-h-28 rounded-lg border object-contain" />}</div></div>
                  <div className="flex flex-wrap gap-3 text-[10px] font-semibold text-slate-600"><label className="flex items-center gap-1"><input type="checkbox" checked={group.preferenceRequired} onChange={event => updateGroup({ preferenceRequired: event.target.checked })} />必須填完整志願</label><label className="flex items-center gap-1"><input type="checkbox" checked={group.allowAllMembers} onChange={event => updateGroup({ allowAllMembers: event.target.checked })} />可選全成員</label><label className="flex items-center gap-1"><input type="checkbox" checked={group.allowSealed} onChange={event => updateGroup({ allowSealed: event.target.checked })} />可選不代拆</label></div>
                  {group.allowSealed && <label className="block text-[10px] font-semibold text-slate-600">不代拆包裝是否看得到卡面<select value={group.sealedCardVisibility} onChange={event => updateGroup({ sealedCardVisibility: event.target.value as 'visible' | 'opaque' })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2"><option value="visible">透明／看得到卡面：依志願分配未拆封卡</option><option value="opaque">不透明／看不到卡面：隨機拿取，不扣拆卡庫存</option></select></label>}
                  <label className="block text-[10px] font-semibold text-slate-600">補填志願截止時間（選填）<input type="datetime-local" value={group.preferenceDeadlineAt || ''} onChange={event => updateGroup({ preferenceDeadlineAt: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-2" /><span className="mt-1 block text-[10px] text-slate-500">截止前保留待補，截止後未填才隨機分配。</span></label>
                    </div>;
                  })}
                </div>
              </section>

              {/* Each row is a sellable item under the same campaign. */}
              <section className="p-4 rounded-2xl border border-rose-200 bg-rose-50/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{isEditingGroup ? '本團商品' : '本主題的商品品項'}</h4>
                    <p className="text-[11px] text-slate-500 mt-1">{isEditingGroup ? '在同一頁編輯團務介紹及各商品內容，完成後一次儲存。' : '每列都是同一主題中的一個商品，可分別設定幣別售價與可選團員。'}</p>
                  </div>
                  <button type="button" onClick={handleAddAdditionalProduct} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50"><Plus className="w-3.5 h-3.5" />新增同團商品</button>
                </div>
                {listingOrderIds.length > 1 && <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="mb-2 text-[11px] font-bold text-slate-700">前台品項顯示順序</p>
                  <div className="space-y-1.5">
                    {listingOrderIds.map((id, orderIndex) => {
                      const itemTitle = id === primaryProductId ? title : additionalProducts.find(item => item.id === id)?.title;
                      return <div key={id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-xs">
                        <span className="w-5 shrink-0 text-center font-mono font-bold text-slate-500">{orderIndex + 1}</span>
                        <span className="min-w-0 flex-1 break-words text-slate-700">{itemTitle?.trim() || '未命名商品'}</span>
                        <button type="button" onClick={() => moveListingProduct(id, -1)} disabled={orderIndex === 0} aria-label={`將${itemTitle || '商品'}往前移`} className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => moveListingProduct(id, 1)} disabled={orderIndex === listingOrderIds.length - 1} aria-label={`將${itemTitle || '商品'}往後移`} className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                      </div>;
                    })}
                  </div>
                  <p className="mt-2 text-[10px] text-slate-500">使用上下箭頭調整，儲存團務後會同步更新前台順序。</p>
                </div>}
                {[
                  { id: primaryProductId, title, price, krwPrice, jpyPrice, purchaseLimit, stockLimit, memberStockLimits, canChooseMember, memberOptionsText, is_random_item: isRandomItem, set_size: randomSetSize, bonusCardEligible: primaryBonusEligible, galleryImages: primaryProductImages, primary: true },
                  ...additionalProducts.map(item => ({ ...item, primary: false, existing: Boolean(editingProducts?.some(product => product.id === item.id)) })),
                ].map((item, index) => {
                  const updateItem = (updates: Partial<AdditionalProductDraft>) => {
                    if (item.primary) {
                      if (updates.title !== undefined) setTitle(updates.title);
                      if (updates.price !== undefined) setPrice(updates.price);
                      if (updates.krwPrice !== undefined) setKrwPrice(updates.krwPrice);
                      if (updates.jpyPrice !== undefined) setJpyPrice(updates.jpyPrice);
                      if (updates.purchaseLimit !== undefined || 'purchaseLimit' in updates) setPurchaseLimit(updates.purchaseLimit);
                      if (updates.stockLimit !== undefined || 'stockLimit' in updates) setStockLimit(updates.stockLimit);
                      if (updates.memberStockLimits !== undefined) setMemberStockLimits(updates.memberStockLimits);
                      if (updates.is_random_item !== undefined) {
                        setIsRandomItem(updates.is_random_item);
                        if (updates.is_random_item) {
                          const members = getArtistMembers(artistMemberModules, artist);
                          if (members.length) { setMemberOptionsText(members.join(', ')); setRandomSetSize(members.length); }
                        }
                      }
                      if (updates.set_size !== undefined) setRandomSetSize(updates.set_size);
                      if (updates.bonusCardEligible !== undefined) setPrimaryBonusEligible(updates.bonusCardEligible);
                      if (updates.canChooseMember !== undefined) {
                        setCanChooseMember(updates.canChooseMember);
                        if (updates.canChooseMember) {
                          const members = getArtistMembers(artistMemberModules, artist);
                          if (members.length) setMemberOptionsText(members.join(', '));
                        }
                      }
                      if (updates.memberOptionsText !== undefined) setMemberOptionsText(updates.memberOptionsText);
                      if (updates.galleryImages !== undefined) setPrimaryProductImages(updates.galleryImages);
                    } else {
                      handleUpdateAdditionalProduct(item.id, updates);
                    }
                  };
                  return (
                    <article key={item.id} className="p-4 bg-white rounded-2xl border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between"><h5 className="text-xs font-bold text-slate-800">商品 {index + 1}</h5>{(item.primary ? isEditingGroup && additionalProducts.length > 0 : !isEditingGroup || !item.existing || additionalProducts.length > 0) && <button type="button" onClick={() => isEditingGroup ? handleRemoveGroupProduct(item.id) : handleRemoveAdditionalProduct(item.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" aria-label={`刪除商品 ${index + 1}`}><Trash2 className="w-4 h-4" /></button>}</div>
                      <label className="block text-[11px] font-semibold text-slate-600">商品名稱 <span className="text-rose-500">*</span><input required type="text" value={item.title} onChange={event => updateItem({ title: event.target.value })} placeholder="例如：專輯 A Ver.、應援毛巾" className="mt-1 w-full px-3 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-rose-500" /></label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="block text-[11px] font-semibold text-slate-600">台幣售價（結帳使用）<span className="text-rose-500">*</span><div className="relative mt-1"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-rose-600">NT$</span><input required type="number" min={1} value={item.price || ''} onChange={event => updateItem({ price: Number(event.target.value) })} placeholder="1,280" className="w-full pl-11 pr-3 py-2.5 text-sm font-mono rounded-xl border border-rose-300 focus:outline-rose-500" /></div></label>
                        <label className="block text-[11px] font-semibold text-slate-600">韓幣售價（選填）<div className="relative mt-1"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">₩</span><input type="number" min={0} value={item.krwPrice || ''} onChange={event => updateItem({ krwPrice: Number(event.target.value) })} placeholder="選填" className="w-full pl-8 pr-3 py-2.5 text-sm font-mono rounded-xl border border-slate-300 focus:outline-rose-500" /></div></label>
                        <label className="block text-[11px] font-semibold text-slate-600">日圓售價（選填）<div className="relative mt-1"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">¥</span><input type="number" min={0} value={item.jpyPrice || ''} onChange={event => updateItem({ jpyPrice: Number(event.target.value) })} placeholder="選填" className="w-full pl-8 pr-3 py-2.5 text-sm font-mono rounded-xl border border-slate-300 focus:outline-rose-500" /></div></label>
                      </div>
                      <label className="block text-[11px] font-semibold text-slate-600">限購數量（選填）<input type="number" min={1} step={1} value={item.purchaseLimit ?? ''} onChange={event => updateItem({ purchaseLimit: event.target.value === '' ? undefined : Number(event.target.value) })} placeholder="不限制" className="mt-1 w-full px-3 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-rose-500" /><span className="mt-1 block text-[10px] text-slate-400">留空代表不限購；設定後每位會員每筆訂單最多購買此數量。</span></label>
                      <label className="block text-[11px] font-semibold text-slate-600">限量數量（選填）<input type="number" min={1} step={1} value={item.stockLimit ?? ''} onChange={event => updateItem({ stockLimit: event.target.value === '' ? undefined : Number(event.target.value) })} placeholder="不限制" className="mt-1 w-full px-3 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-rose-500" /><span className="mt-1 block text-[10px] text-slate-400">設定商品總可購買數量；已成立且未取消的訂單會占用數量，售完後停止選購。</span></label>
                      <div className="flex flex-wrap gap-x-5 gap-y-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"><input type="checkbox" checked={item.bonusCardEligible} onChange={event => updateItem({ bonusCardEligible: event.target.checked })} className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4" />此商品金額計入滿額贈卡</label>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"><input type="checkbox" checked={item.is_random_item} onChange={event => updateItem({ is_random_item: event.target.checked, ...(event.target.checked ? { canChooseMember: false } : {}) })} className="rounded text-violet-600 focus:ring-violet-500 w-4 h-4" />此為隨機商品（需代拆／志願序）</label>
                      </div>
                      {item.is_random_item && <>
                        <label className="block text-[11px] font-semibold text-slate-600">完整一套數量<input type="number" min={1} step={1} value={item.set_size} onChange={event => updateItem({ set_size: Number(event.target.value) || 1 })} className="mt-1 w-full px-3 py-2.5 text-sm rounded-xl border border-violet-300 focus:outline-violet-500" /><span className="mt-1 block text-[10px] text-slate-400">填入完整套組的成員數；買家可排序志願供代拆參考，但不保證拿到指定成員。</span></label>
                        <label className="block text-[11px] font-semibold text-slate-600">隨機商品志願成員名單 <span className="text-rose-500">*</span><input required type="text" value={item.memberOptionsText} onChange={event => updateItem({ memberOptionsText: event.target.value })} placeholder="輸入成員名稱，以逗號分隔" className="mt-1 w-full px-3 py-2.5 text-sm rounded-xl border border-violet-300 focus:outline-violet-500" /><span className="block mt-1 text-[10px] text-slate-400">名單只供買家填寫代拆志願與後台配貨參考，不會讓買家指定商品成員。</span></label>
                      </>}
                      {!item.is_random_item && <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"><input type="checkbox" checked={item.canChooseMember} onChange={event => { const enabled = event.target.checked; const members = getArtistMembers(artistMemberModules, artist); updateItem({ canChooseMember: enabled, ...(enabled && members.length ? { memberOptionsText: members.join(', ') } : {}) }); }} className="rounded text-rose-600 focus:ring-rose-500 w-4 h-4" />這個商品開放選擇團員</label>}
                      {!item.primary && <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="flex items-center justify-between gap-2"><span className="text-[11px] font-bold text-slate-700">「{item.title || `商品 ${index + 1}`}」專屬圖片 <span className="text-rose-500">*</span><span className="ml-2 font-normal text-slate-500">拖曳左上角握把排序，第一張為主圖</span></span><label className="cursor-pointer rounded-lg bg-slate-900 px-3 py-2 text-[10px] font-bold text-white">上傳圖片<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="sr-only" onChange={event => void handleAdditionalImagesSelected(item.id, event)} /></label></div>
                        {item.galleryImages.length > 0 ? <div className="flex flex-wrap gap-2">{item.galleryImages.map((image, imageIndex) => <div key={`${image}-${imageIndex}`} data-product-image-group={item.id} data-product-image-index={imageIndex} className="group relative h-16 w-16 overflow-hidden rounded-lg border border-slate-200 bg-white cursor-grab active:cursor-grabbing"><img src={getProductThumbnailUrl(image)} alt={`${item.title} 圖片 ${imageIndex + 1}`} draggable={false} loading="lazy" decoding="async" className="h-full w-full object-cover" />{imageIndex === 0 ? <span className="absolute inset-x-0 bottom-0 bg-rose-600/90 py-0.5 text-center text-[8px] font-bold text-white">主圖</span> : <button type="button" onClick={() => updateItem({ galleryImages: [image, ...item.galleryImages.filter((_, idx) => idx !== imageIndex)] })} className="absolute inset-x-0 bottom-0 bg-slate-900/80 py-0.5 text-center text-[8px] font-bold text-white">設為主圖</button>}<button type="button" onClick={event => event.stopPropagation()} onPointerDown={event => { if (event.button !== 0) return; event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); }} onPointerUp={event => { event.preventDefault(); event.stopPropagation(); const target = event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY)?.closest('[data-product-image-group]') as HTMLElement | null; const toIndex = Number(target?.dataset.productImageIndex); if (target?.dataset.productImageGroup === item.id && Number.isInteger(toIndex)) handleReorderProductImages(item.id, false, imageIndex, toIndex); }} className="absolute left-0.5 top-0.5 rounded-md bg-slate-950/85 p-1.5 text-white shadow touch-none cursor-grab" aria-label={`拖曳第 ${imageIndex + 1} 張圖片排序`} title="按住並拖曳換位"><GripVertical className="h-4 w-4" /></button><button type="button" onClick={() => updateItem({ galleryImages: item.galleryImages.filter((_, idx) => idx !== imageIndex) })} className="absolute right-0.5 top-0.5 rounded bg-black/60 p-0.5 text-white" aria-label={`刪除${item.title}圖片 ${imageIndex + 1}`}><X className="h-3 w-3" /></button></div>)}</div> : <p className="text-[10px] text-slate-500">請上傳屬於此商品的圖片。</p>}
                      </div>}
                      {!item.is_random_item && item.canChooseMember && <label className="block text-[11px] font-semibold text-slate-600">此商品可選團員 <span className="text-rose-500">*</span><input required type="text" value={item.memberOptionsText} onChange={event => updateItem({ memberOptionsText: event.target.value })} placeholder="輸入團員名稱，以逗號分隔" className="mt-1 w-full px-3 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-rose-500" /><span className="block mt-1 text-[10px] text-slate-400">例如：娜璉、定延、Momo、Sana</span></label>}
                      {item.canChooseMember && parseMemberOptions(item.memberOptionsText).length > 0 && <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                          <span className="text-[10px] font-bold text-slate-700">成員款限量（選填）</span>
                          <span className="text-[9px] text-slate-400">留空代表不限量；售完後該成員款無法選購。</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6">
                          {parseMemberOptions(item.memberOptionsText).map(member => <label key={`${item.id}-${member}`} className="min-w-0 rounded-lg border border-slate-200 bg-white p-1.5 text-[10px] font-semibold text-slate-600">
                            <span className="mb-0.5 block truncate">{member}</span>
                            <input type="number" min={1} step={1} value={item.memberStockLimits?.[member] ?? ''} onChange={event => updateItem({ memberStockLimits: { ...(item.memberStockLimits || {}), [member]: event.target.value === '' ? undefined : Number(event.target.value) } })} placeholder="不限" aria-label={`${member}限量`} className="w-full rounded-md border border-slate-300 px-1.5 py-1 text-xs focus:outline-rose-500" />
                          </label>)}
                        </div>
                      </div>}
                      {item.primary && <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="flex items-center justify-between gap-2"><span className="text-[11px] font-bold text-slate-700">「{item.title || `商品 ${index + 1}`}」專屬圖片 <span className="text-rose-500">*</span><span className="ml-2 font-normal text-slate-500">拖曳左上角握把排序，第一張為主圖</span></span><label className={`rounded-lg bg-slate-900 px-3 py-2 text-[10px] font-bold text-white ${isUploadingImages || primaryProductImages.length >= 12 ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>{isUploadingImages ? '上傳中' : '上傳圖片'}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple disabled={isUploadingImages || primaryProductImages.length >= 12} className="sr-only" onChange={handlePrimaryProductImagesSelected} /></label></div>
                        {primaryProductImages.length > 0 ? <div className="flex flex-wrap gap-2">{primaryProductImages.map((image, imageIndex) => <div key={`${image}-${imageIndex}`} data-product-image-group={item.id} data-product-image-index={imageIndex} className="group relative h-16 w-16 overflow-hidden rounded-lg border border-slate-200 bg-white cursor-grab active:cursor-grabbing"><img src={image} alt={`${item.title} 圖片 ${imageIndex + 1}`} draggable={false} className="h-full w-full object-cover" />{imageIndex === 0 ? <span className="absolute inset-x-0 bottom-0 bg-rose-600/90 py-0.5 text-center text-[8px] font-bold text-white">主圖</span> : <button type="button" onClick={() => updateItem({ galleryImages: [image, ...primaryProductImages.filter((_, idx) => idx !== imageIndex)] })} className="absolute inset-x-0 bottom-0 bg-slate-900/80 py-0.5 text-center text-[8px] font-bold text-white">設為主圖</button>}<button type="button" onClick={event => event.stopPropagation()} onPointerDown={event => { if (event.button !== 0) return; event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); }} onPointerUp={event => { event.preventDefault(); event.stopPropagation(); const target = event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY)?.closest('[data-product-image-group]') as HTMLElement | null; const toIndex = Number(target?.dataset.productImageIndex); if (target?.dataset.productImageGroup === item.id && Number.isInteger(toIndex)) handleReorderProductImages(item.id, true, imageIndex, toIndex); }} className="absolute left-0.5 top-0.5 rounded-md bg-slate-950/85 p-1.5 text-white shadow touch-none cursor-grab" aria-label={`拖曳第 ${imageIndex + 1} 張圖片排序`} title="按住並拖曳換位"><GripVertical className="h-4 w-4" /></button><button type="button" onClick={() => updateItem({ galleryImages: primaryProductImages.filter((_, idx) => idx !== imageIndex) })} className="absolute right-0.5 top-0.5 rounded bg-black/60 p-0.5 text-white" aria-label={`刪除${item.title}圖片 ${imageIndex + 1}`}><X className="h-3 w-3" /></button></div>)}</div> : <p className="text-[10px] text-slate-500">請上傳屬於此商品的圖片。</p>}
                      </div>}
                    </article>
                  );
                })}
              </section>

              {/* PAYMENT METHOD SELECTION */}
              <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <CreditCard className="w-4 h-4 text-rose-500" />
                    <span>選擇付款方式 (指定收款帳戶) <span className="text-rose-500">*</span></span>
                  </label>
                  <span className="text-[11px] text-slate-500 font-medium">共 3 種官方收款方式</span>
                </div>

                <div className="space-y-2">
                  <select
                    required
                    value={paymentMethod}
                    onChange={e => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs sm:text-sm font-bold rounded-xl border border-slate-300 bg-white focus:outline-rose-500 text-slate-900 cursor-pointer"
                  >
                    <option value="">請選擇收款方式</option>
                    <option value="824 連線 111009346292">824 連線 111009346292</option>
                    <option value="391 一卡通 0000002518629057">391 一卡通 0000002518629057</option>
                    <option value="(396)街口901131004">(396)街口901131004</option>
                  </select>

                  <div className="grid grid-cols-3 gap-1.5 pt-1 sm:gap-2.5">
                    {[
                      {
                        name: '824 連線',
                        val: '824 連線 111009346292',
                        sub: 'LINE Bank (代碼 824)',
                        color: 'from-emerald-50 to-teal-50 border-emerald-200 text-emerald-900'
                      },
                      {
                        name: '391 一卡通',
                        val: '391 一卡通 0000002518629057',
                        sub: '一卡通 (代碼 391)',
                        color: 'from-rose-50 to-red-50 border-rose-200 text-rose-900'
                      },
                      {
                        name: '(396) 街口支付',
                        val: '(396)街口901131004',
                        sub: '街口支付 (代碼 396)',
                        color: 'from-orange-50 to-amber-50 border-orange-200 text-orange-900'
                      }
                    ].map((item) => (
                      <button
                        key={item.val}
                        type="button"
                        onClick={() => setPaymentMethod(item.val)}
                        className={`min-w-0 p-2 sm:p-3 rounded-xl border text-left transition-all relative ${
                          paymentMethod === item.val
                            ? 'border-rose-500 bg-white ring-2 ring-rose-200 shadow-xs'
                            : 'border-slate-200 bg-white/80 hover:bg-white text-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="min-w-0 truncate text-[10px] font-bold text-slate-900 sm:text-xs">{item.name}</span>
                          {paymentMethod === item.val && (
                            <span className="ml-1 h-3.5 w-3.5 shrink-0 rounded-full bg-rose-600 text-white flex items-center justify-center text-[9px] sm:h-4 sm:w-4 sm:text-[10px]">
                              ✓
                            </span>
                          )}
                        </div>
                        <div className="mt-1 break-all font-mono text-[9px] font-semibold leading-tight text-slate-700 sm:text-[11px]">
                          {item.val}
                        </div>
                        <div className="mt-0.5 text-[8px] leading-tight text-slate-400 sm:text-[10px]">{item.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* POB Benefit */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  官方預購特典說明 (POB) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="例：每本專輯贈送 JYP SHOP 獨家自拍小卡 1 張 (9款隨機)"
                  value={pobDetail}
                  onChange={e => setPobDetail(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-rose-500"
                />
              </div>

              <div className="space-y-3 p-4 bg-slate-50/80 rounded-2xl border border-slate-200">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-rose-500" />
                    <span>團務主圖與細節圖 (已加入 {galleryImages.length} 張)</span>
                  </label>
                  <span className="text-[11px] text-slate-500">此圖片會顯示在周邊介紹團務卡片；拖曳排序，第一張為主圖</span>
                </div>

                {/* Upload image files directly from this device */}
                <div className="flex justify-end">
                  <input
                    ref={imageFileInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    onChange={handleImageFilesSelected}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => imageFileInput.current?.click()}
                    disabled={isUploadingImages || galleryImages.length >= 12}
                    className="px-5 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs sm:text-sm font-bold shrink-0 flex items-center justify-center gap-1 disabled:opacity-60"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isUploadingImages ? '上傳中' : '上傳圖片'}</span>
                  </button>
                </div>
                {imageUploadError && <p role="alert" className="text-xs font-semibold text-rose-700">{imageUploadError}</p>}

                {/* Thumbnails grid */}
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 pt-2">
                  {galleryImages.map((img, idx) => (
                    <div
                      key={idx}
                      data-gallery-index={idx}
                      draggable={galleryImages.length > 1}
                      onDragStart={event => {
                        setDraggedImageIndex(idx);
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragOver={event => {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                      }}
                      onDrop={event => {
                        event.preventDefault();
                        const fromIndex = draggedImageIndex ?? Number(event.dataTransfer.getData('text/plain'));
                        if (Number.isInteger(fromIndex)) handleReorderGalleryImage(fromIndex, idx);
                      }}
                      onDragEnd={() => setDraggedImageIndex(null)}
                      title="拖曳調整圖片順序"
                      className={`relative group aspect-square rounded-xl overflow-hidden border-2 cursor-grab active:cursor-grabbing transition-all ${
                        activePreviewIndex === idx ? 'border-rose-500 ring-2 ring-rose-200' : 'border-slate-200'
                      } ${draggedImageIndex === idx ? 'opacity-40' : ''}`}
                      onClick={() => setActivePreviewIndex(idx)}
                    >
                      <img
                        src={img}
                        alt={`thumb-${idx}`}
                        draggable={false}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                      />
                      {idx === 0 && (
                        <span className="absolute top-1 left-1 bg-rose-600 text-white text-[9px] px-1 py-0.2 rounded font-bold">
                          主圖
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={event => event.stopPropagation()}
                        onPointerDown={event => {
                          if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
                          event.stopPropagation();
                          setDraggedImageIndex(idx);
                          event.currentTarget.setPointerCapture(event.pointerId);
                        }}
                        onPointerUp={event => {
                          if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
                          event.stopPropagation();
                          const target = event.currentTarget.ownerDocument
                            .elementFromPoint(event.clientX, event.clientY)
                            ?.closest('[data-gallery-index]') as HTMLElement | null;
                          const toIndex = Number(target?.dataset.galleryIndex);
                          if (Number.isInteger(toIndex) && target) handleReorderGalleryImage(idx, toIndex);
                          else setDraggedImageIndex(null);
                        }}
                        onPointerCancel={() => setDraggedImageIndex(null)}
                        className="absolute bottom-1 left-1 p-1 bg-black/60 text-white rounded cursor-grab active:cursor-grabbing touch-none"
                        aria-label={`拖曳第 ${idx + 1} 張圖片排序`}
                        title="拖曳調整圖片順序"
                      >
                        <GripVertical className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveImage(idx);
                        }}
                        className="absolute top-1 right-1 p-1 bg-black/60 hover:bg-rose-600 text-white rounded-md opacity-0 group-hover:opacity-100 transition-opacity"
                        title="刪除此圖"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Description & dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    官方出貨時間
                  </label>
                  <input
                    type="text"
                    value={releaseDateText}
                    onChange={e => setReleaseDateText(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-rose-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">自動下架日期（選填）</label>
                  <input type="date" value={unpublishAt} onChange={e => setUnpublishAt(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-rose-500 font-mono" />
                  <p className="text-[10px] text-slate-400 mt-1">日期過後商品會移至後台「已下架／到期」。</p>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  詳細商品介紹與跟團規範
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-rose-500"
                />
              </div>

              {/* Hot toggle */}
              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="hot-check"
                  checked={isHot}
                  onChange={e => setIsHot(e.target.checked)}
                  className="rounded text-rose-600 focus:ring-rose-500 w-4 h-4"
                />
                <label htmlFor="hot-check" className="text-xs font-semibold text-slate-700 cursor-pointer">
                  標記為熱門推薦團務（顯示於首頁精選與熱門標籤）
                </label>
              </div>

              {/* Submit CTA */}
              <div className="sticky bottom-2 z-30 -mx-2 flex items-center gap-3 border-t border-slate-100 bg-white/95 px-2 pb-2 pt-3 backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  取消返回
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-white text-xs sm:text-sm font-bold rounded-xl shadow-md shadow-rose-200 flex items-center justify-center gap-2"
                >
                  <span>{editingProduct
                    ? (isEditingGroup
                      ? `更新團務並儲存 ${additionalProducts.length + 1} 款商品`
                      : additionalProducts.length ? `更新商品並新增 ${additionalProducts.length} 款同團商品` : `儲存周邊介紹 (NT$ ${Number(price).toLocaleString()})`)
                    : `建立 1 個團務（${additionalProducts.filter(item => item.title.trim() && item.price > 0).length + 1} 款可選商品）`}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>

          {/* RIGHT LIVE PREVIEW (5 cols) */}
          <div className="lg:col-span-5 sticky top-24 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                前台卡片即時預覽效果
              </span>
              <span className="text-xs text-rose-600 font-semibold bg-rose-50 px-2.5 py-0.5 rounded-full">
                團務主圖 ({galleryImages.length} 張)
              </span>
            </div>

            {/* Rendered Mock Card */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden flex flex-col justify-between">
              <div>
                <div className="relative aspect-square w-full bg-slate-100 overflow-hidden">
                  {galleryImages.length > 0 ? <img
                      src={galleryImages[activePreviewIndex] || galleryImages[0]}
                      alt={`${campaign || '團務'} 主圖預覽`}
                      className="w-full h-full object-cover transition-all duration-300"
                      referrerPolicy="no-referrer"
                    /> : <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400"><ImageIcon className="h-10 w-10" /><span className="text-xs">上傳團務主圖後預覽</span></div>}
                  <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-slate-900 shadow-xs">
                      {artist}
                    </span>
                    {isHot && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white shadow-xs flex items-center gap-1">
                        <Flame className="w-3 h-3" /> 熱門成團
                      </span>
                    )}
                  </div>
                  <div className="absolute bottom-2.5 right-2.5 bg-slate-900/80 text-white text-[10px] px-2 py-0.5 rounded font-mono">
                    圖 {activePreviewIndex + 1}/{galleryImages.length}
                  </div>
                </div>

                {/* Thumbnails in preview */}
                {galleryImages.length > 1 && (
                  <div className="flex gap-1.5 p-2 bg-slate-50 border-b border-slate-100 overflow-x-auto">
                    {galleryImages.map((img, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActivePreviewIndex(idx)}
                        className={`w-10 h-10 rounded-lg overflow-hidden shrink-0 border-2 transition-all ${
                          activePreviewIndex === idx ? 'border-rose-500' : 'border-transparent opacity-60 hover:opacity-100'
                        }`}
                      >
                      <img src={img} alt="sub" className="w-full h-full object-cover" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="p-4 space-y-2">
                  <h4 className="text-sm font-bold text-slate-900 line-clamp-2">
                    {title || '（尚未輸入周邊名稱）'}
                  </h4>

                  {/* Multi-currency tags */}
                  <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
                    {krwPrice ? <span>韓幣 ₩{krwPrice.toLocaleString()}</span> : null}
                    {jpyPrice ? <span>日幣 ¥{jpyPrice.toLocaleString()}</span> : null}
                  </div>

                  <div className="p-2 rounded-lg bg-rose-50 text-[11px] text-rose-900 leading-tight border border-rose-100">
                    🎁 {pobDetail || '官方特典明細'}
                  </div>

                  <p className="text-xs text-slate-500 line-clamp-2">
                    {description}
                  </p>

                </div>
              </div>

              <div className="p-4 pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-base font-extrabold text-slate-900 font-mono">
                    NT$ {Number(price || 0).toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  disabled
                  className="w-full py-2 bg-slate-900 text-white rounded-xl text-xs font-bold opacity-90 cursor-not-allowed"
                >
                  前台顯示：立即跟團
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
