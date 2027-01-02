/// <reference types="vite/client" />

declare const __VERCEL_ENV__: string;

interface ImportMetaEnv {
  readonly VITE_DEPLOY_ENV?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
