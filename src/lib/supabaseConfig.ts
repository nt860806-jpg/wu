export type SupabaseDeploymentEnvironment = 'local' | 'preview' | 'production';

export interface SupabaseConfiguration {
  deploymentEnvironment: SupabaseDeploymentEnvironment;
  url: string;
  anonKey: string;
}

export interface SupabaseEnvironmentValues {
  VITE_DEPLOY_ENV?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

const PRODUCTION_SUPABASE_URL = 'https://tiyiunqlakedwusawmag.supabase.co';

export function readSupabaseConfiguration(env: SupabaseEnvironmentValues, vercelEnvironment = ''): { config?: SupabaseConfiguration; error?: string } {
  const deploymentEnvironment = env.VITE_DEPLOY_ENV?.trim() as SupabaseDeploymentEnvironment | undefined;
  const url = env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim();

  if (!deploymentEnvironment || !['local', 'preview', 'production'].includes(deploymentEnvironment)) {
    return { error: '缺少有效的 VITE_DEPLOY_ENV（local、preview 或 production）。' };
  }
  if (vercelEnvironment === 'preview' && deploymentEnvironment !== 'preview') {
    return { error: 'Vercel Preview 必須使用 VITE_DEPLOY_ENV=preview，已停止啟動。' };
  }
  if (vercelEnvironment === 'production' && deploymentEnvironment !== 'production') {
    return { error: 'Vercel Production 必須使用 VITE_DEPLOY_ENV=production，已停止啟動。' };
  }
  if (!url || !anonKey) {
    return { error: '缺少 Supabase 設定。請確認 VITE_SUPABASE_URL 與 VITE_SUPABASE_ANON_KEY 已在此環境設定。' };
  }
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    return { error: 'VITE_SUPABASE_URL 格式不正確。' };
  }
  if (deploymentEnvironment === 'preview' && url === PRODUCTION_SUPABASE_URL) {
    return { error: 'Preview 環境不得連接正式 Supabase。請設定獨立測試專案的 URL 與 anon key。' };
  }
  if (deploymentEnvironment === 'production' && url !== PRODUCTION_SUPABASE_URL) {
    return { error: 'Production 環境 Supabase URL 不符合正式專案設定。' };
  }

  return { config: { deploymentEnvironment, url, anonKey } };
}

export const getSupabaseStartupErrorMarkup = (message: string) => `
  <main style="min-height:100vh;display:grid;place-items:center;padding:24px;background:#f8fafc;font-family:system-ui,sans-serif;color:#172033">
    <section style="max-width:560px;padding:28px;border:1px solid #fecdd3;border-radius:18px;background:white;box-shadow:0 10px 30px #0f172a12">
      <h1 style="margin:0 0 12px;font-size:22px">網站環境設定錯誤</h1>
      <p style="margin:0;line-height:1.7">${message}</p>
    </section>
  </main>
`;
