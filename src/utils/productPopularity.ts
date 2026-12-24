import { Order, Product } from '../types';

const campaignKey = (artist: string, campaign: string) =>
  `${artist.trim().toLowerCase()}::${campaign.trim().toLowerCase()}`;

/** Returns the three best-selling products per campaign when that campaign has more than five available products. */
export function getTopSellingProductIds(availableProducts: Product[], orders: Order[]): Set<string> {
  const productsByCampaign = new Map<string, Product[]>();
  for (const product of availableProducts) {
    const key = campaignKey(product.artist, product.campaign || '');
    const campaignProducts = productsByCampaign.get(key) || [];
    campaignProducts.push(product);
    productsByCampaign.set(key, campaignProducts);
  }

  const eligibleCampaigns = new Set(
    [...productsByCampaign.entries()]
      .filter(([, campaignProducts]) => campaignProducts.length > 5)
      .map(([key]) => key),
  );
  if (!eligibleCampaigns.size) return new Set();

  const purchasedQuantityByProduct = new Map<string, number>();
  for (const order of orders) {
    if (order.orderStatus === 'cancelled') continue;
    for (const item of order.items || []) {
      const key = campaignKey(item.artist, item.campaign || order.campaign || '');
      if (!eligibleCampaigns.has(key)) continue;
      purchasedQuantityByProduct.set(
        item.productId,
        (purchasedQuantityByProduct.get(item.productId) || 0) + Math.max(0, item.quantity || 0),
      );
    }
  }

  const topSellingProductIds = new Set<string>();
  for (const [key, campaignProducts] of productsByCampaign) {
    if (!eligibleCampaigns.has(key)) continue;
    campaignProducts
      .map((product, originalIndex) => ({
        product,
        quantity: purchasedQuantityByProduct.get(product.id) || 0,
        originalIndex,
      }))
      .filter(entry => entry.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity || a.originalIndex - b.originalIndex)
      .slice(0, 3)
      .forEach(entry => topSellingProductIds.add(entry.product.id));
  }
  return topSellingProductIds;
}
