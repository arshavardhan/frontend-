// Where to send the user after they sign in. Only an allow-listed set of
// internal hash routes is ever stored or followed, so a crafted link cannot
// redirect someone off-site or to an arbitrary page after login.

const KEY = 'teklozy_return_after_login';

const ALLOWED = /^#(clubs|events(\/teklozy-hackathon-2026)?|hackathon-payment(\?order_id=[A-Za-z0-9_-]{3,45})?|hackathon-admin-payments|privacy-center|grievance-desk|grievance)$/;

export function isAllowedReturn(hash: string | null | undefined): hash is string {
  return typeof hash === 'string' && hash.length <= 80 && ALLOWED.test(hash);
}

export function rememberReturnAfterLogin(hash: string): void {
  try {
    if (isAllowedReturn(hash)) window.sessionStorage.setItem(KEY, hash);
  } catch { /* storage unavailable: the user simply lands on the home page */ }
}

export function takeReturnAfterLogin(): string | null {
  try {
    const value = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    return isAllowedReturn(value) ? value : null;
  } catch {
    return null;
  }
}
