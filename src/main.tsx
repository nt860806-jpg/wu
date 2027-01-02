import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import './index.css';
import { getSupabaseStartupErrorMarkup, readSupabaseConfiguration } from './lib/supabaseConfig';

const root = document.getElementById('root')!;
const { error } = readSupabaseConfiguration(import.meta.env, __VERCEL_ENV__);

if (error) {
  root.innerHTML = getSupabaseStartupErrorMarkup(error);
} else {
  void import('./App.tsx').then(({ default: App }) => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  }).catch(() => {
    root.innerHTML = getSupabaseStartupErrorMarkup('網站無法啟動，請確認部署設定後重新整理。');
  });
}
