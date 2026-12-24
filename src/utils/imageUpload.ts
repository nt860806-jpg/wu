import { supabase } from '../lib/supabase';

const R2_PUBLIC_BASE_URL = 'https://pub-4b54d727356342b9a41a230d6e0ad769.r2.dev';

async function requestR2Signature(key: string, operation: 'put' | 'delete', contentType?: string, size?: number) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('請先登入後再上傳圖片。');
  const response = await fetch('/api/r2-presign', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ key, operation, contentType, size }),
  });
  const result = await response.json();
  if (!response.ok || !result.uploadUrl) throw new Error(result.error || '圖片服務暫時無法使用。');
  return result as { uploadUrl: string; publicUrl?: string };
}

/** Upload directly to R2 using a five-minute, single-object URL issued by the server. */
export async function uploadImageToR2(blob: Blob, key: string, contentType: string): Promise<string> {
  const signed = await requestR2Signature(key, 'put', contentType, blob.size);
  const response = await fetch(signed.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
    body: blob,
  });
  if (!response.ok || !signed.publicUrl) throw new Error('圖片上傳失敗，請稍後重試。');
  return signed.publicUrl;
}

/** Delete an owned R2 image without exposing storage credentials to the browser. */
export async function deleteImageFromR2(publicUrl: string): Promise<boolean> {
  if (!publicUrl.startsWith(`${R2_PUBLIC_BASE_URL}/`)) return false;
  const key = decodeURIComponent(publicUrl.slice(R2_PUBLIC_BASE_URL.length + 1).split(/[?#]/, 1)[0]);
  const signed = await requestR2Signature(key, 'delete');
  const response = await fetch(signed.uploadUrl, { method: 'DELETE' });
  if (!response.ok) throw new Error('圖片刪除失敗。');
  return true;
}

export async function prepareImageUpload(
  file: File,
  maxEdge = 1400,
): Promise<{ blob: Blob; extension: string; contentType: string }> {
  const originalExtension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  // Keep animated GIFs intact; canvas conversion would discard their animation.
  if (file.type === 'image/gif' || typeof document === 'undefined') {
    return { blob: file, extension: originalExtension, contentType: file.type };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Unable to read image'));
    });
    image.src = objectUrl;
    await loaded;

    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return { blob: file, extension: originalExtension, contentType: file.type };
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const compressed = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
    if (!compressed || compressed.size >= file.size) {
      return { blob: file, extension: originalExtension, contentType: file.type };
    }
    return { blob: compressed, extension: 'webp', contentType: 'image/webp' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Create a small WebP preview for cards, carts, and order summaries. */
export async function prepareImageThumbnail(file: File, maxEdge = 480): Promise<Blob | null> {
  if (file.type === 'image/gif' || typeof document === 'undefined') return null;
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Unable to read image'));
    });
    image.src = objectUrl;
    await loaded;

    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.68));
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
