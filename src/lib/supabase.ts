import { createClient } from '@supabase/supabase-js';
import { readSupabaseConfiguration } from './supabaseConfig';

const { config, error } = readSupabaseConfiguration(import.meta.env, __VERCEL_ENV__);
if (!config) throw new Error(error || 'Supabase 設定錯誤。');

export const SUPABASE_URL = config.url;
export const supabase = createClient(config.url, config.anonKey);

export const ADMIN_EMAILS = ['asd0578236@gmail.com', 'nt860806@gmail.com'];

export const getTaipeiDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());

export const isProductAvailable = (product: { status: string; unpublishAt?: string | null; archived?: boolean }) => {
  if (product.archived || !['active', 'closing_soon'].includes(product.status)) return false;
  if (!product.unpublishAt) return true;
  return product.unpublishAt >= getTaipeiDate();
};
