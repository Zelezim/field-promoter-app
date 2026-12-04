/**
 * Password screens: "Forgot my password" and "Set your password" (invite or recovery link).
 * The email link returns to the app with a type and either a token or an error in the URL.
 * Everything here is pure: it reads the URL and validates text. The page decides what to show.
 */

export const MIN_PASSWORD = 6;

const AUTH_PARAMS = [
  "code", "type", "error", "error_code", "error_description", "access_token", "refresh_token",
  "expires_in", "expires_at", "token_type", "provider_token", "provider_refresh_token",
];

/**
 * What the link in the email brings.
 * @param {string} [href]
 * @returns {{ kind: "recovery" | "invite" | "error" | "none", error?: "expired" | "invalid" | "other", hasCode: boolean }}
 */
export function inspectAuthUrl(href = "") {
  let url;
  try {
    url = new URL(href);
  } catch {
    return { kind: "none", hasCode: false };
  }
  const hash = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
  // The demo router also keeps its query inside the hash: "#/set-password?type=recovery".
  const inner = url.hash.includes("?") ? new URLSearchParams(url.hash.split("?")[1]) : new URLSearchParams();
  const pick = (key) => hash.get(key) || inner.get(key) || url.searchParams.get(key);
  const hasCode = Boolean(pick("code"));
  const error = pick("error") || pick("error_code");
  const description = pick("error_description");
  if (error || (description && /expir|invalid|otp/i.test(description))) {
    return { kind: "error", error: classifyLinkError(error, description), hasCode };
  }
  const type = (pick("type") || "").toLowerCase();
  if (type === "recovery") return { kind: "recovery", hasCode };
  if (type === "invite" || type === "signup") return { kind: "invite", hasCode };
  return { kind: "none", hasCode };
}

function decode(text) {
  if (!text) return "";
  try {
    return decodeURIComponent(String(text).replace(/\+/g, " ")).trim();
  } catch {
    return String(text).replace(/\+/g, " ").trim();
  }
}

/** expired (used or too old) | invalid | other. */
export function classifyLinkError(error, description) {
  const text = `${error || ""} ${decode(description)}`.toLowerCase();
  if (/otp_expired|expired|expir/.test(text)) return "expired";
  if (/access_denied|invalid|otp/.test(text)) return "invalid";
  return "other";
}

/** null when the new password is fine, otherwise a code: empty | short | confirm | mismatch. */
export function validateNewPassword(password, confirmation) {
  if (!password) return "empty";
  if (password.length < MIN_PASSWORD) return "short";
  if (!confirmation) return "confirm";
  if (password !== confirmation) return "mismatch";
  return null;
}

/** Same link without tokens or the auth type, so nothing sensitive stays in the address bar. */
export function cleanAuthUrl(href) {
  const url = new URL(href);
  for (const key of AUTH_PARAMS) url.searchParams.delete(key);
  url.hash = "";
  return `${url.pathname}${url.search}`;
}

/** Plain shape check; the server decides whether the account exists. */
export const looksLikeEmail = (text) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(text ?? "").trim());

/** One answer for every address, so the form cannot be used to find out who has an account. */
export const FORGOT_NOTICE = {
  pt: "Se essa conta existir, enviamos um link para definir a senha.",
  en: "If that account exists, we sent a link to set the password.",
};
