import { Product } from '../types';

/** New uploads have a companion 480px WebP under /thumbs; old images keep their original URL. */
export function getProductThumbnailUrl(url: string | undefined | null): string {
  if (!url) return '';
  const storageMarker = '/storage/v1/object/public/product-images/';
  const storageIndex = url.indexOf(storageMarker);
  const fullMarkerIndex = storageIndex >= 0
    ? url.indexOf('/full/', storageIndex + storageMarker.length)
    : url.indexOf('/full/');
  if (fullMarkerIndex < 0) return url;
  const suffix = url.slice(fullMarkerIndex + '/full/'.length);
  const fileName = suffix.split(/[?#]/, 1)[0];
  const id = fileName.replace(/\.[^.]+$/, '');
  if (!id || id.includes('/')) return url;
  const base = url.slice(0, fullMarkerIndex);
  const queryIndex = url.search(/[?#]/);
  const query = queryIndex >= 0 ? url.slice(queryIndex) : '';
  return `${base}/thumbs/${id}.webp${query}`;
}

export function getProductListingKey(product: Pick<Product, 'id' | 'listingGroupId' | 'artist' | 'campaign'>): string {
  return `${product.artist.trim().toLowerCase()}::${product.campaign.trim().toLowerCase()}::${product.listingGroupId || product.id}`;
}

/** Keep SKU options in saved listing order; legacy numbered titles fall back to their leading item number. */
export function sortProductListingItems(products: Product[]): Product[] {
  return products.map((product, index) => ({ product, index })).sort((a, b) => {
    const aOrder = Number.isFinite(a.product.listingOrder) ? a.product.listingOrder : undefined;
    const bOrder = Number.isFinite(b.product.listingOrder) ? b.product.listingOrder : undefined;
    if (aOrder !== undefined && bOrder !== undefined && aOrder !== bOrder) return aOrder - bOrder;
    if (aOrder !== undefined && bOrder === undefined) return -1;
    if (aOrder === undefined && bOrder !== undefined) return 1;
    const aNumber = Number(a.product.title.match(/^\s*(\d+)(?=\s|[.)、-]|$)/)?.[1]);
    const bNumber = Number(b.product.title.match(/^\s*(\d+)(?=\s|[.)、-]|$)/)?.[1]);
    if (Number.isFinite(aNumber) && Number.isFinite(bNumber) && aNumber !== bNumber) return aNumber - bNumber;
    if (Number.isFinite(aNumber) && !Number.isFinite(bNumber)) return -1;
    if (!Number.isFinite(aNumber) && Number.isFinite(bNumber)) return 1;
    return a.index - b.index;
  }).map(entry => entry.product);
}

/** Return only the first full-resolution image for a listing card; the remaining gallery stays for the detail view. */
export function getProductListingCover(products: Product[]): string {
  for (const product of products) {
    if (product.listingImageUrl) return product.listingImageUrl;
    if (product.listingGallery?.[0]) return product.listingGallery[0];
  }
  for (const product of products) {
    if (product.gallery?.[0]) return product.gallery[0];
    if (product.imageUrl) return product.imageUrl;
  }
  return '';
}

/** Images configured for the whole group listing, shown on storefront cards. */
export function getProductListingGallery(products: Product[]): string[] {
  const images = products.flatMap(product => [
    ...(product.listingGallery || []),
    ...(!product.listingGallery?.length && product.listingImageUrl ? [product.listingImageUrl] : []),
  ]).filter(Boolean);
  if (images.length) return Array.from(new Set(images));
  const cover = getProductListingCover(products);
  return cover ? [cover] : [];
}

export function getProductImageForSelection(product: Pick<Product, 'imageUrl'>): string {
  return product.imageUrl;
}

export function getProductImagesForSelection(product: Pick<Product, 'imageUrl' | 'gallery'>): string[] {
  const selectedImage = getProductImageForSelection(product);
  const images = product.gallery?.filter(Boolean) || [];
  return Array.from(new Set([selectedImage, ...images].filter(Boolean)));
}

/** Group listing cover and detail images come before individual product images. */
export function getProductListingImages(products: Product[]): string[] {
  const listingImages = products.flatMap(product => [
    product.listingImageUrl,
    ...(product.listingGallery || []),
  ]);
  const productImages = products.flatMap(product =>
    product.gallery?.length ? product.gallery : [product.imageUrl]
  );
  return Array.from(new Set([...listingImages, ...productImages].filter((image): image is string => Boolean(image))));
}
