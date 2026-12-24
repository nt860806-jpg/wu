import React, { useEffect, useState } from 'react';
import { 
  Sparkles, 
  ArrowRight, 
  Search, 
  Truck, 
  ChevronRight,
  ChevronLeft,
  Heart,
  Settings2,
  Check,
  Tag
} from 'lucide-react';
import { Product, ActivePage, Artist } from '../types';
import { isProductAvailable, supabase } from '../lib/supabase';
import { THREADS_PROFILE_URL } from '../data/mockData';
import { useArtistGroups } from '../hooks/useArtistGroups';
import { getProductListingGallery, getProductListingKey, sortProductListingItems } from '../utils/productImages';

interface ProductListing {
  key: string;
  products: Product[];
  representative: Product;
}

interface HomepageAd {
  id: string;
  image_url: string;
}

interface HomePageProps {
  products: Product[];
  onNavigate: (page: ActivePage) => void;
  onSelectProduct: (product: Product) => void;
  onSearchOrder: (query: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  products,
  onNavigate,
  onSelectProduct,
  onSearchOrder,
}) => {
  const { activeGroups } = useArtistGroups();
  const [selectedArtistTab, setSelectedArtistTab] = useState<Artist>('ALL');
  const [homepageAds, setHomepageAds] = useState<HomepageAd[]>([]);
  const [homepageAdIndex, setHomepageAdIndex] = useState(0);
  const [listingImageIndices, setListingImageIndices] = useState<Record<string, number>>({});

  useEffect(() => {
    let isActive = true;
    void supabase.from('homepage_ads').select('id,image_url').eq('is_active', true).order('sort_order').then(({ data }) => {
      if (isActive) setHomepageAds((data || []) as HomepageAd[]);
    });
    return () => { isActive = false; };
  }, []);

  useEffect(() => {
    if (homepageAds.length < 2) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setHomepageAdIndex(index => (index + 1) % homepageAds.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [homepageAds.length]);
  
  // 專屬藝人專區：可以修改團體 (Requirement 8)
  const [myFavoriteArtists, setMyFavoriteArtists] = useState<string[]>(() => {
    try {
      const savedArtists = localStorage.getItem('my_favorite_artists');
      if (savedArtists) {
        const parsed: unknown = JSON.parse(savedArtists);
        if (Array.isArray(parsed)) {
          const validArtists = parsed.filter((artist): artist is string => typeof artist === 'string');
          if (validArtists.length) return [...new Set(validArtists)];
        }
      }
      const legacyArtist = localStorage.getItem('my_favorite_artist');
      return typeof legacyArtist === 'string' && legacyArtist ? [legacyArtist] : ['TWICE'];
    } catch {
      return ['TWICE'];
    }
  });
  const [isEditingArtist, setIsEditingArtist] = useState(false);

  const handleToggleMyArtist = (artist: string) => {
    const nextArtists = myFavoriteArtists.includes(artist)
      ? myFavoriteArtists.filter(item => item !== artist)
      : [...myFavoriteArtists, artist];
    if (!nextArtists.length) return;
    setMyFavoriteArtists(nextArtists);
    try {
      localStorage.setItem('my_favorite_artists', JSON.stringify(nextArtists));
      localStorage.setItem('my_favorite_artist', nextArtists[0]);
    } catch {
      // ignore
    }
  };

  // Only active group buys (Requirement 9: sold_out/purchased are hidden from catalog)
  const activeProducts = products.filter(isProductAvailable);
  const filteredProducts = selectedArtistTab === 'ALL' 
    ? activeProducts 
    : activeProducts.filter(p => p.artist === selectedArtistTab);
  const filteredListings: ProductListing[] = Array.from(
    filteredProducts.reduce((groups, product) => {
      const key = getProductListingKey(product);
      const listing = groups.get(key) || { key, products: [], representative: product };
      listing.products.push(product);
      groups.set(key, listing);
      return groups;
    }, new Map<string, ProductListing>()).values()
  ).map(listing => {
    const orderedProducts = sortProductListingItems(listing.products);
    return { ...listing, products: orderedProducts, representative: orderedProducts[0] || listing.representative };
  }
  );

  const selectedFavoriteArtists = myFavoriteArtists.filter(name => activeGroups.some(group => group.name === name));
  const visibleFavoriteArtists = selectedFavoriteArtists.length ? selectedFavoriteArtists : activeGroups.slice(0, 1).map(group => group.name);
  const getGroup = (name: string) => activeGroups.find(group => group.name === name);

  const getArtistColor = (artist: string) => {
    switch (artist) {
      case 'TWICE': return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'Stray Kids': return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'ITZY': return 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200';
      case 'NMIXX': return 'bg-sky-50 text-sky-700 border-sky-200';
      case 'DAY6': return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'Xdinary Heroes': return 'bg-purple-50 text-purple-700 border-purple-200';
      default: return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  };

  return (
    <div className="space-y-12 sm:space-y-16">
      {homepageAds.length > 0 && (
        <section aria-label="首頁廣告" className="w-full px-0 flex justify-center">
          <div className={`relative overflow-hidden rounded-3xl border border-slate-200 bg-slate-100 shadow-sm ${homepageAds.length > 1 ? 'w-[min(90vw,1000px)] aspect-[19/10]' : 'w-[min(75vw,700px)] aspect-[4/3]'}`}>
            <img src={homepageAds[homepageAdIndex % homepageAds.length].image_url} alt="首頁廣告" loading={homepageAdIndex === 0 ? 'eager' : 'lazy'} decoding="async" className={`absolute top-0 z-10 h-full object-contain ${homepageAds.length > 1 ? 'left-1/2 w-[70%] -translate-x-1/2' : 'left-0 w-full'}`} />
            {homepageAds.length > 1 && <>
              <button type="button" aria-label="上一張廣告" onClick={() => setHomepageAdIndex(index => (index - 1 + homepageAds.length) % homepageAds.length)} className="absolute left-2 top-1/2 z-20 -translate-y-1/2 rounded-full bg-slate-900/65 p-2 text-white shadow hover:bg-slate-900/85"><ChevronLeft className="h-5 w-5" /></button>
              <button type="button" aria-label="下一張廣告" onClick={() => setHomepageAdIndex(index => (index + 1) % homepageAds.length)} className="absolute right-2 top-1/2 z-20 -translate-y-1/2 rounded-full bg-slate-900/65 p-2 text-white shadow hover:bg-slate-900/85"><ChevronRight className="h-5 w-5" /></button>
              <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 gap-2 rounded-full bg-slate-900/35 px-3 py-2">
                {homepageAds.map((ad, index) => <button key={ad.id} type="button" aria-label={`第 ${index + 1} 張廣告`} onClick={() => setHomepageAdIndex(index)} className={`h-2.5 w-2.5 rounded-full ${index === homepageAdIndex % homepageAds.length ? 'bg-white' : 'bg-white/50'}`} />)}
              </div>
            </>}
          </div>
        </section>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        {/* TOP SOCIAL & QUICK ACTION BAR */}
        <section className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="https://line.me/R/ti/p/@278mcove"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs sm:text-sm font-semibold transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
              <span>LINE 官方帳號：<strong>@278mcove</strong></span>
            </a>
            <a
              href={THREADS_PROFILE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300 text-xs sm:text-sm font-semibold transition-colors"
            >
              <span>Threads 社群：<strong>___tototoo__once</strong></span>
            </a>
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto">
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="w-full md:w-auto px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5"
            >
              <Search className="w-3.5 h-3.5" />
              <span>會員中心 / 訂單進度查詢</span>
            </button>
          </div>
        </section>

        {/* 專屬藝人專區（可以修改團體）(Requirement 8) */}
        <section className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-md relative overflow-hidden space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-700/70 pb-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-rose-500 to-amber-400 flex items-center justify-center text-white font-black shadow-lg">
                <Heart className="w-6 h-6 fill-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xl sm:text-2xl font-bold tracking-tight">專屬藝人專區</h3>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-rose-500 text-white font-bold">
                    {visibleFavoriteArtists.length === 1
                      ? `${getGroup(visibleFavoriteArtists[0])?.fandom || visibleFavoriteArtists[0]} 專屬`
                      : `${visibleFavoriteArtists.length} 個本命團體`}
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  已選本命團體：<strong className="text-white text-sm">{visibleFavoriteArtists.map(artist => `${getGroup(artist)?.display_name || artist}${getGroup(artist)?.kr_name ? ` (${getGroup(artist)?.kr_name})` : ''}`).join('、')}</strong>
                </p>
              </div>
            </div>

            {/* 修改團體按鈕 */}
            <button
              type="button"
              onClick={() => setIsEditingArtist(!isEditingArtist)}
              className="px-4 py-2 bg-slate-700/80 hover:bg-slate-600 text-white text-xs sm:text-sm font-bold rounded-xl border border-slate-600 flex items-center gap-2 transition-colors self-start sm:self-auto"
            >
              <Settings2 className="w-4 h-4 text-rose-400" />
              <span>{isEditingArtist ? '收合修改選單' : '修改專屬團體'}</span>
            </button>
          </div>

          {/* 切換修改團體面板 */}
          {isEditingArtist && (
            <div className="p-4 bg-slate-800/90 rounded-2xl border border-slate-700 space-y-3 animate-in fade-in">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">可複選本命專屬藝人團體（至少保留一團）</span>
                <span className="text-[11px] text-rose-400">選擇會自動保存</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {activeGroups.map(group => {
                  const artist = group.name;
                  const isCurrent = selectedFavoriteArtists.includes(artist);
                  return (
                    <button
                      key={artist}
                      type="button"
                      onClick={() => handleToggleMyArtist(artist)}
                      className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between ${
                        isCurrent
                          ? 'bg-rose-600 text-white border-rose-500 shadow-md ring-2 ring-rose-400/50'
                          : 'bg-slate-700/50 text-slate-200 border-slate-600 hover:bg-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold">{artist}</span>
                        {isCurrent && <Check className="w-3.5 h-3.5 text-white" />}
                      </div>
                      <span className="text-[10px] text-slate-300 mt-1 font-mono">{group.fandom || group.display_name}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => setIsEditingArtist(false)} className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold">完成</button>
              </div>
            </div>
          )}

          {/* 專屬團體快速導覽與最新活動 */}
          <div className={`grid grid-cols-1 ${visibleFavoriteArtists.length > 1 ? 'md:grid-cols-2' : ''} gap-4 pt-1`}>
            {visibleFavoriteArtists.map(artist => {
              const artistInfo = getGroup(artist);
              if (!artistInfo) return null;
              const artistProducts = activeProducts.filter(product => product.artist === artist);
              return (
                <div key={artist} className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                  <div className="flex items-center gap-2">
                    <Tag className="w-4 h-4 text-rose-400" />
                    <h4 className="text-sm font-bold text-white">{artistInfo.display_name} 官方重點團務動態</h4>
                  </div>
                <p className="text-xs text-slate-300 leading-relaxed">{artistInfo.description}</p>
                  <div className="pt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedArtistTab(artist);
                        onNavigate('products');
                      }}
                      className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl transition-colors flex items-center gap-1"
                    >
                        <span>直達 {artistInfo.display_name} 周邊專區</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs text-slate-400 self-center">
                      現正開放 {artistProducts.length} 款周邊
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* HOT PRODUCTS / CURRENT GROUP BUYS */}
        <section className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <span className="text-xs font-bold text-rose-600 uppercase tracking-wider bg-rose-50 px-3 py-1 rounded-full border border-rose-200/60">
                ACTIVE GROUP BUYS
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight mt-2">
                現正進行中官方團務
              </h2>
            </div>

            {/* Artist filter tabs */}
            <div className="flex flex-wrap items-center gap-2">
              {(['ALL', ...activeGroups.map(group => group.name)] as Artist[]).map(artist => (
                <button
                  key={artist}
                  type="button"
                  onClick={() => setSelectedArtistTab(artist)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    selectedArtistTab === artist
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {artist}
                </button>
              ))}
            </div>
          </div>

          {/* Product Cards Grid / Empty State */}
          {filteredProducts.length === 0 ? (
            <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
              <p className="text-base font-bold text-slate-800">查無符合條件的進行中周邊商品</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {filteredListings.slice(0, 8).map(listing => {
              const product = listing.representative;
              const listingImages = getProductListingGallery(listing.products);
              const listingImageIndex = Math.min(listingImageIndices[listing.key] || 0, listingImages.length - 1);
              const releaseTimes = Array.from(new Set(listing.products.map(item => item.releaseDateText?.trim()).filter((value): value is string => Boolean(value))));
              const unpublishTimes = Array.from(new Set(listing.products.map(item => item.unpublishAt?.trim()).filter((value): value is string => Boolean(value))));
              const prices = listing.products.map(item => item.price);
              const minPrice = Math.min(...prices);
              const maxPrice = Math.max(...prices);
              return (
                <div
                  key={listing.key}
                  className="group bg-white rounded-2xl border border-slate-200/90 shadow-xs hover:shadow-lg transition-all duration-200 overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    {/* Image & Badges */}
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
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                          />
                        ))}
                      </div>
                      <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shadow-xs ${getArtistColor(product.artist)}`}>
                          {product.artist}
                        </span>
                        {product.campaign && (
                          <span className="text-[9px] font-bold font-mono px-2 py-0.5 rounded-full bg-rose-600 text-white shadow-xs">
                            {product.campaign}
                          </span>
                        )}
                      </div>
                      <div className="absolute bottom-2.5 right-2.5 bg-slate-900/80 backdrop-blur-xs text-white text-[10px] font-medium px-2 py-0.5 rounded-md">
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
                          <p><span className="font-semibold text-slate-700">官方出貨：</span>{releaseTimes.length ? releaseTimes.join('、') : '未設定'}</p>
                          <p className="mt-1"><span className="font-semibold text-slate-700">預計下架：</span>{unpublishTimes.length ? unpublishTimes.join('、') : '未設定'}</p>
                        </div>
                      </div>

                      {/* POB Feature */}
                      {product.pobDetail?.trim() && product.pobDetail.trim() !== '無' && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded-lg border border-amber-200/60 leading-tight">
                          🎁 {product.pobDetail}
                        </p>
                      )}

                    </div>
                  </div>

                  {/* Price & CTA */}
                  <div className="p-4 pt-2 border-t border-slate-100 space-y-3">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <span className="text-base font-extrabold text-slate-900 font-mono">
                          {minPrice === maxPrice ? `NT$ ${minPrice.toLocaleString()}` : `NT$ ${minPrice.toLocaleString()} 起`}
                        </span>
                        {listing.products.length > 1 && <span className="text-[10px] text-slate-400">最高 NT$ {maxPrice.toLocaleString()}</span>}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectProduct(product)}
                      className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-rose-600 text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shadow-xs"
                    >
                      <span>選成員 / 立即跟團</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
                })}
              </div>

              <div className="text-center pt-4">
                <button
                  type="button"
                  onClick={() => onNavigate('products')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-slate-300 hover:border-slate-400 bg-white text-slate-800 text-xs sm:text-sm font-semibold shadow-xs transition-colors"
                >
                  <span>查看全部 JYP 藝人周邊目錄 (共 {filteredListings.length} 團)</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </section>

        {/* GROUP BUY PROCESS STEPPER */}
        {filteredProducts.length > 0 && (
          <section className="bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 text-white rounded-3xl p-8 sm:p-12 space-y-8">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <span className="text-xs font-bold text-rose-400 uppercase tracking-wider">
              HOW IT WORKS
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              透明安心的 4 步跟團流程
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              { step: '01', title: '選定周邊與成員規格', desc: '選擇心儀藝人、款式與成員版本（可選排卡或不代拆），確認商品資訊與價格。' },
              { step: '02', title: '選擇轉帳或貨付', desc: '選擇轉帳可在會員中心訂單查看匯款資料；貨付請先聯繫官方 LINE 確認。轉帳填寫末五碼後，約 1-2 天完成對帳。' },
              { step: '03', title: '官方下單與國際空運', desc: '收到訂單後安排向官方採購，定期於官網更新物流進度。' },
              { step: '04', title: '抵台品檢安排寄送', desc: '海關清關完成後進行品檢，依下單時選擇的寄送方式安排出貨。' },
            ].map((st, i) => (
              <div key={i} className="p-6 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                <span className="text-2xl font-black font-mono text-rose-400">{st.step}</span>
                <h3 className="text-base font-bold text-white">{st.title}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{st.desc}</p>
              </div>
            ))}
          </div>
          </section>
        )}

        {/* BOTTOM CTA CALLOUT */}
        <section className="bg-rose-50/70 border border-rose-200/80 rounded-3xl p-8 sm:p-12 text-center space-y-6">
          <div className="max-w-2xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              準備好為你的本命應援了嗎？
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              加入 追星便利店，跟上每一次回歸與巡迴演唱會的感動！如有任何商品諮詢或特殊代購需求，歡迎隨時聯繫團長客服。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-white text-xs sm:text-sm font-bold shadow-md shadow-rose-200 transition-all"
            >
              進入周邊介紹專區選購
            </button>
            <button
              type="button"
              onClick={() => onNavigate('contact')}
              className="px-6 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs sm:text-sm font-semibold transition-colors"
            >
              聯繫客服小幫手
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
