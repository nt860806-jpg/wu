import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const ADMIN_EMAILS = new Set(['asd0578236@gmail.com', 'nt860806@gmail.com']);
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const PRODUCTION_SUPABASE_URL = 'https://tiyiunqlakedwusawmag.supabase.co';

function getR2Client() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return null;
  return new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  });
}

function isSafeImageKey(key) {
  return typeof key === 'string'
    && key.length <= 240
    && !key.startsWith('/')
    && !key.includes('..')
    && /^[A-Za-z0-9/_-]+\.(?:jpe?g|png|webp|gif)$/i.test(key);
}

function isOwnAvatarKey(key, userId) {
  return key.startsWith(`member-avatars/${userId}/`);
}

async function getAuthenticatedUser(req) {
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('Supabase server environment is not configured.');
  if (process.env.VERCEL_ENV === 'preview' && (process.env.VITE_DEPLOY_ENV !== 'preview'
    || supabaseUrl === PRODUCTION_SUPABASE_URL
    || supabaseUrl !== process.env.VITE_SUPABASE_URL?.replace(/\/+$/, ''))) {
    throw new Error('Preview Supabase environment is unsafe or inconsistent.');
  }
  if (process.env.VERCEL_ENV === 'production' && (process.env.VITE_DEPLOY_ENV !== 'production'
    || supabaseUrl !== PRODUCTION_SUPABASE_URL
    || supabaseUrl !== process.env.VITE_SUPABASE_URL?.replace(/\/+$/, ''))) {
    throw new Error('Production Supabase environment is unsafe or inconsistent.');
  }
  const authorization = req.headers.authorization || '';
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return null;
  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  return response.json();
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: '不支援的請求' });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user?.id || !user.email) return res.status(401).json({ error: '請先登入後再上傳圖片。' });

    const { key, contentType, size, operation = 'put' } = req.body || {};
    if (!isSafeImageKey(key)) return res.status(400).json({ error: '圖片路徑格式不正確。' });
    const isAdmin = ADMIN_EMAILS.has(user.email.toLowerCase());
    if (!isAdmin && !isOwnAvatarKey(key, user.id)) return res.status(403).json({ error: '沒有上傳此圖片的權限。' });
    if (operation !== 'put' && operation !== 'delete') return res.status(400).json({ error: '不支援的圖片操作。' });
    if (operation === 'put' && (!IMAGE_TYPES.has(contentType) || !Number.isFinite(size) || size <= 0 || size > MAX_IMAGE_BYTES)) {
      return res.status(400).json({ error: '圖片格式或大小不符合限制。' });
    }

    const client = getR2Client();
    const bucket = process.env.R2_BUCKET_NAME;
    const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.replace(/\/$/, '');
    if (!client || !bucket || !publicBaseUrl) return res.status(503).json({ error: '圖片服務尚未完成設定。' });

    if (operation === 'delete') {
      const uploadUrl = await getSignedUrl(client, new DeleteObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 300 });
      return res.status(200).json({ uploadUrl });
    }

    const uploadUrl = await getSignedUrl(client, new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }), { expiresIn: 300 });
    const publicUrl = `${publicBaseUrl}/${key.split('/').map(encodeURIComponent).join('/')}`;
    return res.status(200).json({ uploadUrl, publicUrl });
  } catch (error) {
    console.error('R2 image signing failed', error);
    if (error?.message === 'Supabase server environment is not configured.') {
      return res.status(503).json({ error: '圖片服務的 Supabase 環境尚未設定。' });
    }
    return res.status(500).json({ error: '圖片服務暫時無法使用。' });
  }
}
