// Supabase client + authentication helpers.
// The URL and the PUBLIC (anon / publishable) key are injected at build time
// from environment variables (see scripts/build.js and .env.example).
// The service-role / secret key must never be used here; the build refuses it.
import { createClient } from '@supabase/supabase-js';

/* global __SUPABASE_URL__, __SUPABASE_ANON_KEY__ */
export const CLOUD_URL = typeof __SUPABASE_URL__ !== 'undefined' ? __SUPABASE_URL__ : '';
export const CLOUD_KEY = typeof __SUPABASE_ANON_KEY__ !== 'undefined' ? __SUPABASE_ANON_KEY__ : '';
export const cloudEnabled = !!(CLOUD_URL && CLOUD_KEY);

let client = null;
export function getClient() {
  if (!cloudEnabled) return null;
  if (!client) {
    client = createClient(CLOUD_URL, CLOUD_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        // implicit flow: e-mail links work even when opened on another device/browser
        flowType: 'implicit',
        storageKey: 'internTracker.auth',
      },
    });
  }
  return client;
}

/** Where e-mail links (confirm sign-up, reset password) should return to. */
export function appUrl() {
  return location.origin + location.pathname;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const MIN_PASSWORD = 8;

/** Turn Supabase / network errors into short friendly Malay messages. */
export function friendlyAuthError(err) {
  if (!err) return '';
  const code = err.code || '';
  const msg = String(err.message || err);
  if (err.name === 'AuthRetryableFetchError' || /failed to fetch|network|load failed/i.test(msg) || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return 'Tiada sambungan internet. Semak rangkaian anda dan cuba lagi.';
  }
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return 'E-mel atau kata laluan tidak betul.';
  if (code === 'email_not_confirmed' || /email not confirmed/i.test(msg)) return 'E-mel belum disahkan. Klik pautan dalam e-mel pengesahan (semak juga folder spam).';
  if (code === 'user_already_exists' || code === 'email_exists' || /already registered|already exists/i.test(msg)) return 'E-mel ini sudah didaftarkan. Sila log masuk.';
  if (code === 'weak_password' || /password should be|weak password/i.test(msg)) return `Kata laluan terlalu lemah. Guna sekurang-kurangnya ${MIN_PASSWORD} aksara dengan huruf dan nombor.`;
  if (code === 'same_password') return 'Kata laluan baharu mesti berbeza daripada yang lama.';
  if (code === 'signup_disabled' || /signups not allowed/i.test(msg)) return 'Pendaftaran akaun baharu sedang ditutup.';
  if (code === 'email_address_invalid' || /invalid email|unable to validate email/i.test(msg)) return 'Alamat e-mel tidak sah.';
  if (err.status === 429 || /rate limit|too many/i.test(msg)) return 'Terlalu banyak cubaan. Tunggu sebentar dan cuba lagi.';
  if (/session/i.test(msg) && /missing|expired/i.test(msg)) return 'Sesi tamat. Sila log masuk semula.';
  return 'Ralat: ' + msg;
}

export async function signUp(email, password, metadata = {}) {
  const { data, error } = await getClient().auth.signUp({ email, password, options: { emailRedirectTo: appUrl(), data: metadata } });
  if (error) throw error;
  // With e-mail confirmation on, an existing address returns a user with no identities.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    const e = new Error('User already registered');
    e.code = 'user_already_exists';
    throw e;
  }
  return { session: data.session, user: data.user };
}

export async function signIn(email, password) {
  const { data, error } = await getClient().auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function sendPasswordReset(email) {
  const { error } = await getClient().auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
  if (error) throw error;
}

export async function updatePassword(password) {
  const { error } = await getClient().auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut() {
  // 'local' = this device only; other devices stay signed in.
  const { error } = await getClient().auth.signOut({ scope: 'local' });
  if (error && !/session/i.test(error.message)) throw error;
}
