// "Forgot my password" and "Set your password" screens. The demo has no accounts: nothing is sent and nothing is
// saved, but the screens, the link handling and the validation are the real ones.
import { FORGOT_NOTICE, inspectAuthUrl, MIN_PASSWORD } from "../shared/password.js";
import { esc } from "./format.js";
import { t } from "./i18n.js";
import { L } from "./text.js";

const base = import.meta.env?.BASE_URL ?? "/";

export const logoUrl = `${base}logo.svg`;

function frame(state, title, body) {
  const lang = state.lang;
  return `
    <div class="auth">
      <section class="auth-card" data-testid="auth-card">
        <a class="auth-brand" href="#/login"><img src="${esc(logoUrl)}" alt="" width="40" height="40" /><span><b>${esc(t(lang, "product"))}</b><small>${esc(t(lang, "brand"))}</small></span></a>
        <h2>${esc(title)}</h2>
        ${body}
        <p class="auth-foot"><a href="#/login">← ${esc(L(lang, "Voltar ao login", "Back to sign-in"))}</a></p>
      </section>
    </div>`;
}

const errorText = (lang, code) => ({
  empty: L(lang, "Digite a nova senha.", "Type the new password."),
  short: L(lang, `A senha precisa de pelo menos ${MIN_PASSWORD} caracteres.`, `The password needs at least ${MIN_PASSWORD} characters.`),
  confirm: L(lang, "Repita a senha para confirmar.", "Repeat the password to confirm."),
  mismatch: L(lang, "As senhas não são iguais.", "The passwords do not match."),
  email: L(lang, "Digite um e-mail válido.", "Type a valid email."),
}[code] || "");

export function renderForgot(state) {
  const lang = state.lang;
  const sent = state.ui.authNotice === "forgot";
  return frame(state, L(lang, "Esqueci minha senha", "Forgot my password"), `
    <p class="quiet">${esc(L(lang, "Digite o e-mail do seu cadastro. Se a conta existir, enviamos um link para definir a senha.", "Type the email on your account. If it exists, we send a link to set the password."))}</p>
    <form data-form="forgot" novalidate>
      <label class="field">${esc(L(lang, "E-mail", "Email"))}
        <input type="email" name="email" autocomplete="email" placeholder="nome@vale-verde.example" data-testid="forgot-email" />
      </label>
      ${state.ui.authError ? `<p class="note warn" role="alert">${esc(errorText(lang, state.ui.authError))}</p>` : ""}
      ${sent ? `<p class="note ok" role="status" data-testid="forgot-notice">${esc(FORGOT_NOTICE[lang])}</p>` : ""}
      <button type="submit" class="primary" data-testid="forgot-send">${esc(L(lang, "Enviar link", "Send link"))}</button>
    </form>
    <p class="quiet small">${esc(L(lang, "Demonstração: nenhum e-mail é enviado. Para ver a tela de destino, use os atalhos abaixo.", "Demo: no email is sent. To see the landing screen, use the shortcuts below."))}</p>
    <p class="auth-shortcuts"><a href="#/set-password?type=invite">${esc(L(lang, "Simular link de convite", "Simulate invite link"))}</a> · <a href="#/set-password?type=recovery">${esc(L(lang, "link de recuperação", "recovery link"))}</a> · <a href="#/set-password?error=access_denied&error_code=otp_expired">${esc(L(lang, "link vencido", "expired link"))}</a></p>`);
}

export function renderSetPassword(state, href) {
  const lang = state.lang;
  const link = inspectAuthUrl(href);
  if (state.ui.authNotice === "password-set") {
    return frame(state, L(lang, "Senha definida", "Password set"), `
      <p class="note ok" role="status" data-testid="password-done">${esc(L(lang, "Pronto. Na demonstração nada foi salvo; em produção você entra com a nova senha.", "Done. In the demo nothing is saved; in production you sign in with the new password."))}</p>
      <a class="primary link-primary" href="#/login">${esc(L(lang, "Ir para o login", "Go to sign-in"))}</a>`);
  }
  if (link.kind === "error" || link.kind === "none") {
    const why = link.kind === "none"
      ? L(lang, "Este endereço não traz um link de convite ou de recuperação.", "This address carries no invite or recovery link.")
      : link.error === "expired"
        ? L(lang, "O link venceu ou já foi usado. Peça um novo.", "The link expired or was already used. Ask for a new one.")
        : L(lang, "O link não é válido. Peça um novo.", "The link is not valid. Ask for a new one.");
    return frame(state, L(lang, "Link indisponível", "Link unavailable"), `
      <p class="note warn" role="alert" data-testid="link-error">${esc(why)}</p>
      <a class="primary link-primary" href="#/forgot">${esc(L(lang, "Pedir novo link", "Request a new link"))}</a>`);
  }
  const invite = link.kind === "invite";
  return frame(state, invite ? L(lang, "Defina sua senha", "Set your password") : L(lang, "Nova senha", "New password"), `
    <p class="quiet">${esc(invite ? L(lang, "Bem-vindo. Escolha a senha de acesso.", "Welcome. Choose your sign-in password.") : L(lang, "Escolha a nova senha de acesso.", "Choose your new sign-in password."))}</p>
    <form data-form="set-password" novalidate>
      <label class="field">${esc(L(lang, "Nova senha", "New password"))}
        <input type="password" name="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" data-testid="new-password" />
      </label>
      <label class="field">${esc(L(lang, "Repita a senha", "Repeat the password"))}
        <input type="password" name="confirm" autocomplete="new-password" data-testid="confirm-password" />
      </label>
      <small class="quiet">${esc(L(lang, `Mínimo de ${MIN_PASSWORD} caracteres.`, `At least ${MIN_PASSWORD} characters.`))}</small>
      ${state.ui.authError ? `<p class="note warn" role="alert">${esc(errorText(lang, state.ui.authError))}</p>` : ""}
      <button type="submit" class="primary" data-testid="password-save">${esc(L(lang, "Salvar senha", "Save password"))}</button>
    </form>`);
}
