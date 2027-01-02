import test from 'node:test';
import assert from 'node:assert/strict';
import { readSupabaseConfiguration, type SupabaseEnvironmentValues } from './supabaseConfig';

const validPreview = {
  VITE_DEPLOY_ENV: 'preview',
  VITE_SUPABASE_URL: 'https://isolated-test.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'test-anon-key',
} satisfies SupabaseEnvironmentValues;

test('Supabase config refuses to start when environment settings are missing', () => {
  assert.match(readSupabaseConfiguration({}).error || '', /VITE_DEPLOY_ENV/);
  assert.match(readSupabaseConfiguration({ ...validPreview, VITE_SUPABASE_ANON_KEY: '' }).error || '', /VITE_SUPABASE_URL/);
});

test('Preview config rejects the production Supabase URL', () => {
  const result = readSupabaseConfiguration({
    ...validPreview,
    VITE_SUPABASE_URL: 'https://tiyiunqlakedwusawmag.supabase.co',
  });
  assert.match(result.error || '', /不得連接正式 Supabase/);
});

test('Preview config accepts an independent Supabase project', () => {
  assert.equal(readSupabaseConfiguration(validPreview).config?.url, 'https://isolated-test.supabase.co');
});

test('Vercel Preview rejects Production-tagged variables even if they are present', () => {
  assert.match(readSupabaseConfiguration({
    ...validPreview,
    VITE_DEPLOY_ENV: 'production',
    VITE_SUPABASE_URL: 'https://tiyiunqlakedwusawmag.supabase.co',
  }, 'preview').error || '', /Vercel Preview 必須使用/);
});

test('Production config accepts only the configured production Supabase URL', () => {
  const result = readSupabaseConfiguration({
    VITE_DEPLOY_ENV: 'production',
    VITE_SUPABASE_URL: 'https://tiyiunqlakedwusawmag.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'production-anon-key',
  });
  assert.equal(result.config?.deploymentEnvironment, 'production');
  assert.match(readSupabaseConfiguration({ ...validPreview, VITE_DEPLOY_ENV: 'production' }).error || '', /不符合正式專案設定/);
});
