import React, { useEffect, useState } from 'react';
import { 
  Search, 
  ShoppingBag, 
  Sparkles, 
  X, 
  Check, 
  ShieldCheck, 
  ArrowRight,
  Tag
} from 'lucide-react';
import { Product, Artist, ProductCategory } from '../types';
import { PageHeader } from '../components/PageHeader';
import { isProductAvailable, supabase } from '../lib/supabase';
import { useArtistGroups } from '../hooks/useArtistGroups';
import { getBonusCardGroups } from '../utils/bonusCards';
import { sortMembersForArtist } from '../utils/memberOrdering';
import { getProductImageForSelection, getProductImagesForSelection, getProductListingCover, getProductListingGallery, getProductListingKey, getProductThumbnailUrl, sortProductListingItems } from '../utils/productImages';

const startGallerySwipe = (event: React.TouchEvent<HTMLElement>) => {
  event.currentTarget.dataset.galleryTouchX = String(event.touches[0]?.clientX ?? 0);
};

const finishGallerySwipe = (
  event: React.TouchEvent<HTMLElement>,
  imageCount: number,
  currentIndex: number,
  setIndex: (index: number) => void,
) => {
  const startX = Number(event.currentTarget.dataset.galleryTouchX);
  const deltaX = event.changedTouches[0]?.clientX - startX;
  if (imageCount < 2 || !Number.isFinite(deltaX) || Math.abs(deltaX) < 40) return;
  setIndex((currentIndex + (deltaX < 0 ? 1 : -1) + imageCount) % imageCount);
};

interface ProductsPageProps {
  products: Product[];
  selectedProduct: Product | null;
  onSelectProduct: (product: Product | null) => void;
  onAddToCart: (product: Product, member: string | undefined, qty: number) => void;
  onInstantBuy: (product: Product, member: string | undefined, qty: number) => void;
}

interface ProductListing {
  key: string;
  products: Product[];
  representative: Product;
}

export const ProductsPage: React.FC<ProductsPageProps> = ({
  products,
  selectedProduct,
  onSelectProduct,
  onAddToCart,
  onInstantBuy,
}) => {
  const { activeGroups } = useArtistGroups();
  // 雙層篩選架構：第一層 Artist，第二層 Campaign (Requirement 6)
  const [selectedArtist, setSelectedArtist] = useState<Artist>('ALL');
  const [selectedCampaign, setSelectedCampaign] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'hot' | 'unpublish' | 'price-asc' | 'price-desc'>('hot');

  // Detail Modal state
  const [selectedListingItems, setSelectedListingItems] = useState<string[]>([]);
  const [listingQuantities, setListingQuantities] = useState<Record<string, number>>({});
  const [listingQuantityDrafts, setListingQuantityDrafts] = useState<Record<string, string>>({});
  const [listingMembers, setListingMembers] = useState<Record<string, string[]>>({});
  const [listingImageIndices, setListingImageIndices] = useState<Record<string, number>>({});
  const [modalImageIndex, setModalImageIndex] = useState(0);
  const [previewListingProductId, setPreviewListingProductId] = useState<string | null>(null);
  const [addedToast, setAddedToast] = useState(false);
  const [stockRemainingByProduct, setStockRemainingByProduct] = useState<Record<string, number>>({});
  const [memberStockRemaining, setMemberStockRemaining] = useState<Record<string, number>>({});
  const [stockInventoryLoaded, setStockInventoryLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    const loadInventory = async () => {
      const [{ data, error }, { data: memberData, error: memberError }] = await Promise.all([
        supabase.rpc('get_public_product_inventory'),
        supabase.rpc('get_public_product_member_inventory'),
      ]);
      if (!active) return;
      if (!error && data) {
        setStockRemainingByProduct(Object.fromEntries(data.map((row: { product_id: string; remaining_quantity: number }) => [row.product_id, Number(row.remaining_quantity)])));
      }
      if (!memberError && memberData) {
        setMemberStockRemaining(Object.fromEntries(memberData.map((row: { product_id: string; member_option: string; remaining_quantity: number }) => [`${row.product_id}::${row.member_option}`, Number(row.remaining_quantity)])));
      }
      setStockInventoryLoaded(true);
    };
    void loadInventory();
    const timer = window.setInterval(() => void loadInventory(), 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const remainingFor = (item: Product) => item.stockLimit === undefined
    ? Infinity
    : (stockInventoryLoaded ? stockRemainingByProduct[item.id] ?? item.stockLimit : 0);
  const remainingForMember = (item: Product, member?: string) => {
    if (!member || item.memberStockLimits?.[member] === undefined) return Infinity;
    return stockInventoryLoaded ? memberStockRemaining[`${item.id}::${member}`] ?? item.memberStockLimits[member] : 0;
  };
  const remainingForSelection = (item: Product, member?: string) => Math.min(remainingFor(item), remainingForMember(item, member));
  const listingQuantityKey = (item: Product, member?: string) => `${item.id}::${member || ''}`;
  const listingQuantityFor = (item: Product, member?: string) => listingQuantities[listingQuantityKey(item, member)] || 1;
  const withRemainingStock = (item: Product): Product => ({
    ...item,
    stockRemaining: item.stockLimit === undefined ? undefined : remainingFor(item),
    memberStockRemaining: Object.fromEntries(Object.keys(item.memberStockLimits || {}).map(member => [member, remainingForMember(item, member)])),
  });

  const artists: Artist[] = ['ALL', ...activeGroups.map(group => group.name)];
  const categories: ProductCategory[] = [
    'ALL', 
    '手燈/應援物', 
    '演唱會/巡迴周邊', 
    '回歸專輯與特典', 
    '年曆與會員禮', 
    '快閃店限定',
    '服飾生活周邊'
  ];

  // Products disappear from the storefront according to their unpublish date or status.
  const activeAvailableProducts = products.filter(isProductAvailable);

  // Dynamic campaigns based on first tier (selectedArtist)
  const availableCampaigns = Array.from(
    new Set(
      activeAvailableProducts
        .filter(p => selectedArtist === 'ALL' || p.artist === selectedArtist)
        .map(p => p.campaign)
        .filter(Boolean)
    )
  );

  const handleSelectArtist = (art: Artist) => {
    setSelectedArtist(art);
    setSelectedCampaign('ALL'); // Reset campaign whenever artist changes
  };

  // Two-tier filtering adhering strictly to Artist -> Campaign
  const productListings: ProductListing[] = Array.from(
    activeAvailableProducts.reduce((groups, product) => {
      const key = getProductListingKey(product);
      const listing = groups.get(key) || { key, products: [], representative: product };
      listing.products.push(product);
      groups.set(key, listing);
      return groups;
    }, new Map<string, ProductListing>()).values()
  ).map(listing => {
    const orderedProducts = sortProductListingItems(listing.products);
    return { ...listing, products: orderedProducts, representative: orderedProducts[0] || listing.representative };
  });

  const matchesFilters = (item: Product) => {
    if (selectedArtist !== 'ALL' && item.artist !== selectedArtist) return false;
    if (selectedCampaign !== 'ALL' && item.campaign !== selectedCampaign) return false;
    if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return item.title.toLowerCase().includes(q)
        || item.description.toLowerCase().includes(q)
        || item.artist.toLowerCase().includes(q)
        || item.campaign?.toLowerCase().includes(q) || false;
    }
    return true;
  };

  // Filter and sort at the campaign-listing level so all options stay together.
  const sorted = productListings.filter(listing => listing.products.some(matchesFilters)).sort((a, b) => {
    const first = a.representative;
    const second = b.representative;
    if (sortBy === 'hot') return (second.isHot ? 1 : 0) - (first.isHot ? 1 : 0);
    if (sortBy === 'unpublish') return (first.unpublishAt || '9999-12-31').localeCompare(second.unpublishAt || '9999-12-31');
    if (sortBy === 'price-asc') return Math.min(...a.products.map(p => p.price)) - Math.min(...b.products.map(p => p.price));
    if (sortBy === 'price-desc') return Math.max(...b.products.map(p => p.price)) - Math.max(...a.products.map(p => p.price));
    return 0;
  });

  const openModalForProduct = (p: Product) => {
    onSelectProduct(p);
    const listing = productListings.find(candidate => candidate.products.some(item => item.id === p.id));
    const listingItems = listing?.products || [p];
    setSelectedListingItems([]);
    setListingQuantities(Object.fromEntries(listingItems.flatMap(item => item.memberOptions?.length && !item.is_random_item
      ? item.memberOptions.map(member => [listingQuantityKey(item, member), 1])
      : [[listingQuantityKey(item), 1]])));
    setListingMembers(Object.fromEntries(listingItems.map(item => [item.id, []])));
    setListingQuantityDrafts({});
    setPreviewListingProductId(p.id);
    setModalImageIndex(0);
  };

  const selectedListingProducts = selectedProduct
    ? (productListings.find(listing => listing.products.some(item => item.id === selectedProduct.id))?.products || [selectedProduct])
    : [];
  const selectedBonusGroups = selectedProduct
    ? getBonusCardGroups(selectedListingProducts, selectedProduct.artist, selectedProduct.campaign)
    : [];
  const selectedListingSelections = selectedListingProducts.flatMap(item => {
    if (!selectedListingItems.includes(item.id)) return [];
    if (item.memberOptions?.length && !item.is_random_item) {
      return (listingMembers[item.id] || []).map(member => ({ item, member }));
    }
    return [{ item, member: undefined as string | undefined }];
  });
  const maxListingQuantityFor = (item: Product, member?: string) => {
    const selectedMembers = listingMembers[item.id] || [];
    const otherMemberQuantity = item.memberOptions?.length && !item.is_random_item
      ? selectedMembers.filter(selected => selected !== member).reduce((sum, selected) => sum + listingQuantityFor(item, selected), 0)
      : 0;
    const overallRemaining = Math.min(item.purchaseLimit || Infinity, remainingFor(item)) - otherMemberQuantity;
    return Math.max(0, Math.min(remainingForSelection(item, member), overallRemaining));
  };
  const renderListingQuantityControl = (item: Product, member?: string) => {
    const key = listingQuantityKey(item, member);
    const maxQuantity = maxListingQuantityFor(item, member);
    const quantity = listingQuantityFor(item, member);
    return (
      <div key={key} className="mt-2 flex flex-wrap items-end gap-2">
        <label className="text-[10px] font-semibold text-slate-600">
          數量{item.purchaseLimit ? `（限購 ${item.purchaseLimit} 件）` : ''}
          <input
            type="number"
            min={1}
            max={maxQuantity}
            inputMode="numeric"
            disabled={maxQuantity < 1}
            value={maxQuantity < 1 ? 1 : listingQuantityDrafts[key] ?? String(Math.min(quantity, maxQuantity))}
            onFocus={event => event.currentTarget.select()}
            onChange={event => {
              const raw = event.target.value;
              setListingQuantityDrafts(current => ({ ...current, [key]: raw }));
              const parsed = Number(raw);
              if (raw && Number.isFinite(parsed)) {
                setListingQuantities(current => ({ ...current, [key]: Math.min(maxQuantity, Math.max(1, Math.floor(parsed))) }));
              }
            }}
            onBlur={event => {
              const raw = event.currentTarget.value;
              const nextQuantity = maxQuantity > 0
                ? raw ? Math.min(maxQuantity, Math.max(1, Math.floor(Number(raw) || 1))) : 1
                : 1;
              setListingQuantities(current => ({ ...current, [key]: nextQuantity }));
              setListingQuantityDrafts(current => ({ ...current, [key]: String(nextQuantity) }));
            }}
            className="mt-1 block w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono disabled:bg-slate-100"
          />
        </label>
        <span className="pb-1 text-[10px] text-slate-500">小計 <strong className="font-mono text-slate-900">NT$ {(item.price * Math.min(quantity, maxQuantity || 1)).toLocaleString()}</strong></span>
      </div>
    );
  };
  const modalPreviewProduct = selectedListingProducts.find(item => item.id === previewListingProductId) || selectedProduct;
  const selectedListingImages = modalPreviewProduct ? getProductImagesForSelection(modalPreviewProduct) : [];

  const toggleListingProduct = (productId: string) => {
    setPreviewListingProductId(productId);
    setModalImageIndex(0);
    const product = selectedListingProducts.find(item => item.id === productId);
    if (selectedListingItems.includes(productId)) {
      setSelectedListingItems(current => current.filter(id => id !== productId));
      setListingMembers(current => ({ ...current, [productId]: [] }));
      return;
    }
    setSelectedListingItems(current => [...current, productId]);
    if (product?.memberOptions?.length && !product.is_random_item) {
      setListingMembers(current => ({ ...current, [productId]: [] }));
    }
  };

  const toggleListingMember = (item: Product, member: string) => {
    const currentMembers = listingMembers[item.id] || [];
    const nextMembers = currentMembers.includes(member)
      ? currentMembers.filter(value => value !== member)
      : [...currentMembers, member];
    setListingMembers(current => ({ ...current, [item.id]: nextMembers }));
    setSelectedListingItems(current => nextMembers.length
      ? (current.includes(item.id) ? current : [...current, item.id])
      : current.filter(id => id !== item.id));
  };

  const handleModalAddToCart = () => {
    if (!selectedProduct) return;
    if (!isProductAvailable(selectedProduct)) {
      onSelectProduct(null);
      window.alert('此團務已下架，請選擇其他開放中的團務。');
      return;
    }
    if (!selectedListingSelections.length) return;
    selectedListingSelections.forEach(({ item, member }) => {
      onAddToCart(withRemainingStock(item), member, Math.min(listingQuantityFor(item, member), maxListingQuantityFor(item, member)));
    });
    setSelectedListingItems([]);
    setListingMembers(current => Object.fromEntries(Object.keys(current).map(id => [id, []])));
    setAddedToast(true);
    setTimeout(() => {
      setAddedToast(false);
    }, 1200);
  };

  const handleModalInstantBuy = () => {
    if (!selectedProduct) return;
    if (!isProductAvailable(selectedProduct)) {
      onSelectProduct(null);
      window.alert('此團務已下架，請選擇其他開放中的團務。');
      return;
    }
    if (!selectedListingSelections.length) return;
    selectedListingSelections.forEach(({ item, member }) => {
      onInstantBuy(withRemainingStock(item), member, Math.min(listingQuantityFor(item, member), maxListingQuantityFor(item, member)));
    });
    setSelectedListingItems([]);
    setListingMembers(current => Object.fromEntries(Object.keys(current).map(id => [id, []])));
    onSelectProduct(null);
  };

  return (
    <div className="space-y-10">
      {/* 頁面標題與描述 (Requirement 2) */}
      <PageHeader
        title="周邊介紹"
        description="提供 JYP 旗下藝人官方正版周邊與限定特典代購。商品下架前皆可隨時跟團下單。"
        tag="官方正版周邊"
        actionText="前往會員中心"
        onActionClick={() => window.location.hash = '#order-status'}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Search & Filters Controls */}
        <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
          {/* Search bar & Sort selector */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="搜尋商品名稱、主題、藝人 (例: CANDYBONG, 棒球外套, SOUNDWAVE, 10th_Anniversary)"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-200 focus:outline-rose-500 bg-slate-50/50"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-slate-500 hidden sm:inline">排序方式：</span>
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as any)}
                className="px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 bg-white text-slate-700 focus:outline-rose-500 font-medium"
              >
                <option value="hot">🔥 熱門推薦優先</option>
                <option value="unpublish">⏰ 下架時間優先</option>
                <option value="price-asc">💵 價格由低至高</option>
                <option value="price-desc">💎 價格由高至低</option>
              </select>
            </div>
          </div>

          {/* 第一層（根目錄/團體）Artist * 篩選 (Requirement 6) */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-600 inline-block" />
                藝人團體 (Artist) <span className="text-rose-500">*</span>
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                當前選取：{selectedArtist}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {artists.map(art => (
                <button
                  key={art}
                  type="button"
                  onClick={() => handleSelectArtist(art)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    selectedArtist === art
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {art}
                </button>
              ))}
            </div>
          </div>

          {/* 第二層（分類主題/批號）Campaign * 篩選 (Requirement 6) */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-slate-500" />
                主題 <span className="text-rose-500">*</span>
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                {selectedCampaign === 'ALL' ? '全部主題' : selectedCampaign}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedCampaign('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  selectedCampaign === 'ALL'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                全部主題 (ALL)
              </button>
              {availableCampaigns.map(camp => (
                <button
                  key={camp}
                  type="button"
                  onClick={() => setSelectedCampaign(camp)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all font-mono ${
                    selectedCampaign === camp
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {camp}
                </button>
              ))}
            </div>
          </div>

          {/* 輔助分類 (Category selector) */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
              周邊品項屬性
            </span>
            <div className="flex flex-wrap gap-1.5">
              {categories.map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                    selectedCategory === cat
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Active Hierarchy Notification Pill */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-slate-50 p-3 rounded-2xl border border-slate-200 text-slate-600">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              已依架構篩選：
              <strong className="text-slate-900 font-mono ml-1">{selectedArtist}</strong>
              <span className="mx-1 text-slate-400">&gt;</span>
              <strong className="text-rose-600 font-mono">{selectedCampaign}</strong>
            </span>
          </div>
          <span className="text-[11px] text-slate-500 bg-white px-2.5 py-1 rounded-lg border border-slate-200">
            ⚡ 商品依下架日期自動停止跟團
          </span>
        </div>

        {/* Products Grid */}
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>現正開放跟團：共 <strong className="text-slate-900 font-bold">{sorted.length}</strong> 團務，團內可選多種商品</span>
          </div>

          {sorted.length === 0 ? (
            <div className="bg-white rounded-3xl p-16 text-center space-y-3 border border-slate-200">
              <ShoppingBag className="w-12 h-12 text-slate-300 mx-auto" />
              <p className="text-base font-bold text-slate-800">查無符合條件的進行中周邊商品</p>
              <p className="text-xs text-slate-500">
                該主題之商品可能已下架，或請嘗試切換「全部團體」與「全部主題」重試。
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedArtist('ALL');
                  setSelectedCampaign('ALL');
                  setSelectedCategory('ALL');
                  setSearchQuery('');
                }}
                className="px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-xl mt-2 shadow-xs"
              >
                重設所有篩選條件
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {sorted.map(listing => {
                const product = listing.representative;
                const prices = listing.products.map(item => item.price);
                const minPrice = Math.min(...prices);
                const maxPrice = Math.max(...prices);
                const releaseTimes = Array.from(new Set(listing.products.map(item => item.releaseDateText?.trim()).filter((value): value is string => Boolean(value))));
                const unpublishTimes = Array.from(new Set(listing.products.map(item => item.unpublishAt?.trim()).filter((value): value is string => Boolean(value))));
                const listingCover = getProductListingCover(listing.products);
                const listingImages = getProductListingGallery(listing.products);
                const listingImageIndex = Math.min(listingImageIndices[listing.key] || 0, listingImages.length - 1);
                return (
                  <div
                    key={listing.key}
                    className="bg-white rounded-3xl border border-slate-200/90 shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group"
                  >
                    <div>
                      {/* Product Thumbnail */}
                      <div className="relative aspect-square w-full overflow-hidden bg-slate-100">
                        <div
                          data-gallery-track
                          className="absolute inset-0 flex overflow-x-auto overscroll-x-contain snap-x snap-mandatory touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                          onScroll={event => {
                            const nextIndex = Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth);
                            if (nextIndex !== listingImageIndex) setListingImageIndices(current => ({ ...current, [listing.key]: nextIndex }));
                          }}
                        >
                          {listingImages.map((image, imageIndex) => (
                            <img
                              key={`${image}-${imageIndex}`}
                              src={image}
                              alt={`${product.listingGroupId ? product.campaign || product.title : product.title} 圖片 ${imageIndex + 1}`}
                              className="h-full w-full shrink-0 snap-center object-cover"
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              decoding="async"
                            />
                          ))}
                        </div>
                        {/* Two-tier badge */}
                        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 items-start">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/95 text-slate-900 border border-slate-200 shadow-xs backdrop-blur-xs">
                            {product.artist}
                          </span>
                          {product.campaign && (
                            <span className="text-[9px] font-bold font-mono px-2 py-0.5 rounded-full bg-rose-600 text-white shadow-xs">
                              {product.campaign}
                            </span>
                          )}
                          {product.isHot && (
                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-white shadow-xs">
                              熱門跟團
                            </span>
                          )}
                        </div>
                        <div className="absolute bottom-2.5 right-2.5 bg-slate-900/80 text-white text-[10px] px-2 py-0.5 rounded-lg backdrop-blur-xs">
                          {product.category}
                        </div>
                        {listingImages.length > 1 && (
                          <div className="absolute bottom-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-950/45 px-3 py-2" aria-label="團務主圖切換">
                            {listingImages.map((_, imageIndex) => (
                              <button
                                key={imageIndex}
                                type="button"
                                aria-label={`顯示第 ${imageIndex + 1} 張團務主圖`}
                                aria-pressed={listingImageIndex === imageIndex}
                                onClick={event => {
                                  const track = event.currentTarget.parentElement?.parentElement?.querySelector<HTMLElement>('[data-gallery-track]');
                                  if (track) track.scrollTo({ left: imageIndex * track.clientWidth, behavior: 'smooth' });
                                  setListingImageIndices(current => ({ ...current, [listing.key]: imageIndex }));
                                }}
                                className={`h-2.5 w-2.5 rounded-full border border-white/80 transition-all ${listingImageIndex === imageIndex ? 'scale-110 bg-white' : 'bg-white/50'}`}
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Content */}
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="min-w-0 flex-1 text-sm font-bold text-slate-900 line-clamp-2 leading-snug group-hover:text-rose-600 transition-colors">
                            {product.listingGroupId ? product.campaign || product.title : product.title}
                          </h3>
                          <div className="w-[46%] shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[9px] leading-tight text-slate-600">
                            <p className="break-words"><span className="font-bold text-slate-700">官方出貨：</span>{releaseTimes.length ? releaseTimes.join('、') : '未設定'}</p>
                            <p className="mt-1 break-words"><span className="font-bold text-slate-700">預計下架：</span><span className="font-semibold text-rose-600">{unpublishTimes.length ? unpublishTimes.join('、') : '未設定'}</span></p>
                          </div>
                        </div>

                        {/* Special POB Benefit Tag */}
                        {product.pobDetail?.trim() && product.pobDetail.trim() !== '無' && (
                          <div className="p-2 rounded-xl bg-rose-50/70 border border-rose-100 text-[11px] text-rose-900 leading-tight">
                            <strong>🎁 官方特典：</strong>{product.pobDetail}
                          </div>
                        )}

                        {/* Description snippet */}
                        <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                          {product.description}
                        </p>
                      </div>
                    </div>

                    {/* Bottom Pricing & CTA */}
                    <div className="p-4 pt-3 border-t border-slate-100 space-y-2.5">
                      <div className="flex items-baseline justify-between">
                        <span className="text-base font-extrabold text-slate-900 font-mono">
                          {minPrice === maxPrice ? `NT$ ${minPrice.toLocaleString()}` : `NT$ ${minPrice.toLocaleString()} 起`}
                        </span>
                        {listing.products.length > 1 && <span className="text-[10px] text-slate-400">最高 NT$ {maxPrice.toLocaleString()}</span>}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => openModalForProduct(product)}
                          className="col-span-2 w-full py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors flex items-center justify-center gap-1"
                        >
                          <span>立即跟團・選擇本團商品</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* DETAIL MODAL */}
      {selectedProduct && isProductAvailable(selectedProduct) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          onClick={event => {
            if (event.target === event.currentTarget) onSelectProduct(null);
          }}
        >
          <div role="dialog" aria-modal="true" aria-label="團務商品選擇" className="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl p-6 sm:p-8 space-y-6 relative animate-in fade-in zoom-in-95 duration-150">
            <button
              type="button"
              onClick={() => onSelectProduct(null)}
              aria-label="關閉商品詳情"
              className="sticky top-3 z-30 ml-auto mr-0 -mb-12 flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-rose-600 text-white shadow-lg transition-colors hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-300 sm:absolute sm:right-4 sm:top-4 sm:mr-0"
            >
              <X className="h-6 w-6" strokeWidth={3} />
            </button>

            <div className="grid grid-cols-1 items-stretch gap-6 sm:grid-cols-2">
              {/* Image */}
              <div className="flex h-full flex-col gap-2">
                <div
                  className="group relative aspect-square flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 touch-pan-y sm:aspect-auto sm:min-h-[520px]"
                  onTouchStart={event => startGallerySwipe(event)}
                  onTouchEnd={event => finishGallerySwipe(event, selectedListingImages.length, Math.min(modalImageIndex, selectedListingImages.length - 1), setModalImageIndex)}
                >
                  <img
                    src={selectedListingImages[Math.min(modalImageIndex, selectedListingImages.length - 1)] || (modalPreviewProduct ? getProductImageForSelection(modalPreviewProduct) : selectedProduct.imageUrl)}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl"
                    referrerPolicy="no-referrer"
                  />
                  <img
                    src={selectedListingImages[Math.min(modalImageIndex, selectedListingImages.length - 1)] || (modalPreviewProduct ? getProductImageForSelection(modalPreviewProduct) : selectedProduct.imageUrl)}
                    alt={modalPreviewProduct?.title || selectedProduct.title}
                    className="relative z-10 h-full w-full object-contain"
                    referrerPolicy="no-referrer"
                  />
                  {selectedListingImages.length > 1 && (
                    <span className="absolute bottom-3 right-3 z-20 rounded-full bg-slate-950/75 px-3 py-1.5 text-xs font-bold text-white shadow">
                      {Math.min(modalImageIndex, selectedListingImages.length - 1) + 1} / {selectedListingImages.length}　左右滑動看圖片
                    </span>
                  )}
                </div>
                {selectedListingImages.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto pb-1" aria-label={`${modalPreviewProduct?.title || '商品'}圖片`}>
                    {selectedListingImages.map((image, imageIndex) => (
                      <button
                        key={`${image}-${imageIndex}`}
                        type="button"
                        onClick={() => setModalImageIndex(imageIndex)}
                        aria-label={`預覽第 ${imageIndex + 1} 張商品圖片`}
                        aria-pressed={modalImageIndex === imageIndex}
                        className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 ${modalImageIndex === imageIndex ? 'border-rose-500' : 'border-slate-200'}`}
                      >
                        <img src={getProductThumbnailUrl(image)} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Specs */}
              <div className="space-y-4 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                      {selectedProduct.artist}
                    </span>
                    {selectedProduct.campaign && (
                      <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-slate-900 text-white">
                        {selectedProduct.campaign}
                      </span>
                    )}
                    <span className="text-xs text-slate-500">
                      {selectedProduct.category}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-slate-900">
                    {selectedProduct.listingGroupId ? selectedProduct.campaign || selectedProduct.title : selectedProduct.title}
                  </h3>

                  <div className="text-xl font-extrabold text-rose-600 font-mono">
                    {selectedListingProducts.length > 1 ? `共 ${selectedListingProducts.length} 款可選商品` : `NT$ ${selectedProduct.price.toLocaleString()}`}
                  </div>

                  {selectedProduct.pobDetail?.trim() && selectedProduct.pobDetail.trim() !== '無' && (
                    <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-100 text-xs text-rose-950 space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-rose-600" />
                        <span>官方特典通路說明</span>
                      </div>
                      <p className="text-[11px] leading-relaxed">{selectedProduct.pobDetail}</p>
                    </div>
                  )}

                  {selectedBonusGroups.some(group => group.imageUrl || group.description || group.cards?.some(card => card.imageUrl)) && (
                    <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3" aria-label="官方特典示意圖">
                      <h4 className="flex items-center gap-1.5 text-xs font-bold text-amber-950"><Sparkles className="h-3.5 w-3.5 text-amber-700" />官方特典示意圖</h4>
                      {selectedBonusGroups.filter(group => group.imageUrl || group.description || group.cards?.some(card => card.imageUrl)).map(group => (
                        <div key={group.id} className="space-y-2 rounded-lg border border-amber-100 bg-white/80 p-2">
                          <p className="text-[11px] font-bold text-amber-950">{group.name}</p>
                          {group.imageUrl && <img src={group.imageUrl} alt={`${group.name}特典示意圖`} className="max-h-44 w-full rounded-lg border border-amber-100 bg-white object-contain" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
                          {group.cards?.some(card => card.imageUrl) && <div className="flex flex-wrap gap-2">{group.cards.filter(card => card.imageUrl).map(card => <figure key={`${group.id}-${card.member}`} className="w-16"><img src={card.imageUrl} alt={`${group.name} ${card.member}特典卡`} className="h-16 w-16 rounded-lg border border-amber-100 object-cover" loading="lazy" decoding="async" referrerPolicy="no-referrer" /><figcaption className="mt-0.5 truncate text-center text-[9px] text-slate-600">{card.member}</figcaption></figure>)}</div>}
                          {group.description && <p className="whitespace-pre-wrap text-[10px] leading-relaxed text-slate-600">{group.description}</p>}
                        </div>
                      ))}
                    </section>
                  )}
                </div>

                <section className="space-y-3 border-t border-slate-100 pt-4">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">選擇這團要跟的商品</h4>
                    <p className="text-xs text-slate-500 mt-1">可以在同一團一次勾選多個品項；成員／尺寸不會預先勾選，至少選一項才可加入購物車或直接跟團。</p>
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {selectedListingProducts.map(item => {
                      const checked = selectedListingItems.includes(item.id);
                      const availableMembers = item.is_random_item ? [] : (item.memberOptions || []).filter(member => remainingForSelection(item, member) > 0);
                      const selectedMembers = listingMembers[item.id] || [];
                      return (
                        <article
                          key={item.id}
                          onClick={event => {
                            if (event.target instanceof Element && event.target.closest('button, input, select, textarea, label')) return;
                            setPreviewListingProductId(item.id);
                            setModalImageIndex(0);
                          }}
                          title="點擊預覽此商品圖片"
                          className={`cursor-pointer rounded-2xl border p-3 transition-colors ${checked ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-white'}`}
                        >
                          <div className="flex items-start gap-2.5">
                            <input type="checkbox" checked={checked} disabled={remainingFor(item) < 1 || (item.memberOptions?.length && !item.is_random_item ? availableMembers.length === 0 : false)} onChange={() => toggleListingProduct(item.id)} aria-label={`選擇商品 ${item.title}`} className="mt-1 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 disabled:cursor-not-allowed disabled:opacity-40" />
                            <button
                              type="button"
                              onClick={() => { setPreviewListingProductId(item.id); setModalImageIndex(0); }}
                              aria-label={`預覽商品圖片：${item.title}`}
                              aria-pressed={previewListingProductId === item.id}
                              className={`h-11 w-11 shrink-0 overflow-hidden rounded-lg border-2 bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${previewListingProductId === item.id ? 'border-rose-500' : 'border-slate-200'}`}
                            >
                              <img src={getProductThumbnailUrl(getProductImageForSelection(item))} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                                <div className="min-w-0">
                                  <h5 className="break-words text-xs font-bold text-slate-900">{item.title}</h5>
                                </div>
                                <div className="flex shrink-0 flex-col items-end gap-1">
                                  <strong className="whitespace-nowrap text-right text-xs font-mono text-rose-600">NT$ {item.price.toLocaleString()}</strong>
                                  {item.isTopSelling && <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white">熱門商品</span>}
                                </div>
                              </div>
                              {(item.krwPrice || item.jpyPrice) && <div className="mt-1 flex gap-3 text-[10px] text-slate-500 font-mono">{item.krwPrice ? <span>韓幣 ₩{item.krwPrice.toLocaleString()}</span> : null}{item.jpyPrice ? <span>日圓 ¥{item.jpyPrice.toLocaleString()}</span> : null}</div>}
                              {item.stockLimit !== undefined && <p className={`mt-1 text-[10px] font-semibold ${remainingFor(item) < 1 ? 'text-rose-600' : 'text-slate-500'}`}>{remainingFor(item) < 1 ? '已售完' : `限量剩餘 ${remainingFor(item)} 件`}</p>}
                              {checked && item.is_random_item && <p className="mt-2 text-[10px] leading-relaxed text-violet-700">隨機商品不選擇團員；加入購物車後可填寫代拆志願或選擇不代拆，志願僅供配貨參考。</p>}
                              {checked && !item.is_random_item && item.memberOptions && item.memberOptions.length > 0 && <div className="mt-2 space-y-2">
                                <p className="text-[10px] font-semibold text-slate-600">選擇成員／尺寸（可複選）</p>
                                <div className="grid grid-cols-1 gap-2">
                                  {sortMembersForArtist(item.artist, item.memberOptions).map(member => {
                                    const isMemberSelected = selectedMembers.includes(member);
                                    const memberRemaining = remainingForSelection(item, member);
                                    const canAddMember = maxListingQuantityFor(item, member) > 0;
                                    return (
                                      <div key={member} className="rounded-xl border border-slate-200 bg-white p-2">
                                        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                                          <input type="checkbox" checked={isMemberSelected} disabled={!isMemberSelected && (!canAddMember || memberRemaining < 1)} onChange={() => toggleListingMember(item, member)} className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 disabled:cursor-not-allowed disabled:opacity-40" />
                                          <span>{member}</span>
                                          {item.memberStockLimits?.[member] !== undefined && <span className="text-[10px] font-normal text-slate-500">剩餘 {memberRemaining} 件</span>}
                                        </label>
                                        {isMemberSelected && renderListingQuantityControl(item, member)}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>}
                              {checked && (item.is_random_item || !item.memberOptions || item.memberOptions.length === 0) && renderListingQuantityControl(item)}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  <div className="space-y-1 rounded-xl bg-slate-50 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-600">已選 {selectedListingSelections.length} 項規格</span>
                      <strong className="text-xs text-slate-900">合計 NT$ {selectedListingSelections.reduce((sum, selection) => sum + selection.item.price * listingQuantityFor(selection.item, selection.member), 0).toLocaleString()}</strong>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-x-3 text-[10px] font-semibold">
                      <span className="text-blue-700">韓幣 ₩ {selectedListingSelections.reduce((sum, selection) => sum + (selection.item.krwPrice || 0) * listingQuantityFor(selection.item, selection.member), 0).toLocaleString()}</span>
                      <span className="text-violet-700">日幣 ¥ {selectedListingSelections.reduce((sum, selection) => sum + (selection.item.jpyPrice || 0) * listingQuantityFor(selection.item, selection.member), 0).toLocaleString()}</span>
                    </div>
                  </div>
                </section>

                {/* Actions */}
                <div className="space-y-2 pt-2">
                  {addedToast && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                      <Check className="w-4 h-4" />
                      <span>已成功加入跟團購物車！</span>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleModalAddToCart}
                      disabled={selectedListingSelections.length === 0}
                      className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed text-slate-900 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <ShoppingBag className="w-4 h-4" />
                      <span>加入購物車</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleModalInstantBuy}
                      disabled={selectedListingSelections.length === 0}
                      className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold shadow-xs transition-colors"
                    >
                      直接填單跟團
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Description & specs */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                商品詳細介紹與預計時程
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                {selectedProduct.description}
              </p>
              <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-600 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0">官方出貨時間：<strong>{selectedProduct.releaseDateText}</strong></span>
                <span className="shrink-0 whitespace-nowrap">預計下架：<strong className="text-rose-600">{selectedProduct.unpublishAt || '未設定'}</strong></span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
