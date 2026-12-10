import {
  EMAIL_BRAND,
  EMAIL_BRAND_ACCENT,
  EMAIL_INK,
  EMAIL_MUTED,
  escapeHtml,
  resolveAppUrl,
  wrapTransactionalEmail,
} from "@/lib/email/chrome";

export const WELCOME_WHATSAPP_URL = "https://wa.me/5511995597242";
export const WELCOME_CALENDLY_URL =
  "https://calendly.com/matheus-puppe/purple-stock";

export function buildWelcomeEmail(params: {
  companyName?: string | null;
  appUrl?: string | null;
}): { subject: string; html: string; text: string } {
  const companyName = params.companyName?.trim() || "";
  const appUrl = resolveAppUrl(params.appUrl);
  const intro = companyName
    ? `Sua conta da ${companyName} está pronta.`
    : "Sua conta está pronta.";

  const text = [
    companyName
      ? `Bem-vindo ao Purple Stock, ${companyName}.`
      : "Bem-vindo ao Purple Stock.",
    intro,
    "Se quiser uma mão para começar, me chama no WhatsApp ou marca 15 minutos na agenda.",
    `WhatsApp: ${WELCOME_WHATSAPP_URL}`,
    `Agendar conversa: ${WELCOME_CALENDLY_URL}`,
    `Abrir o app: ${appUrl}`,
  ].join("\n");

  const safeCompany = escapeHtml(companyName);
  const safeIntro = companyName
    ? `Sua conta da <strong style="color:${EMAIL_INK};">${safeCompany}</strong> está pronta.`
    : "Sua conta está pronta.";
  const safeWhatsapp = escapeHtml(WELCOME_WHATSAPP_URL);
  const safeCalendly = escapeHtml(WELCOME_CALENDLY_URL);
  const safeAppUrl = escapeHtml(appUrl);

  const innerHtml = `
                <tr>
                  <td style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:28px;line-height:1.15;font-weight:700;color:${EMAIL_BRAND};letter-spacing:-0.02em;">
                    Bem-vindo ao Purple Stock
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 22px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.7;color:${EMAIL_MUTED};">
                    ${safeIntro} Se quiser uma mão para começar, me chama no WhatsApp ou marca 15 minutos na agenda.
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 12px;">
                    <a href="${safeWhatsapp}" style="display:inline-block;padding:14px 22px;border-radius:8px;background:${EMAIL_BRAND};color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;">
                      Falar no WhatsApp
                    </a>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 24px;">
                    <a href="${safeCalendly}" style="display:inline-block;padding:14px 22px;border-radius:8px;background:${EMAIL_BRAND_ACCENT};color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;">
                      Agendar 15 min
                    </a>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.7;color:${EMAIL_MUTED};">
                    WhatsApp: <a href="${safeWhatsapp}" style="color:${EMAIL_BRAND};text-decoration:none;font-weight:700;">${safeWhatsapp}</a><br />
                    Agenda: <a href="${safeCalendly}" style="color:${EMAIL_BRAND};text-decoration:none;font-weight:700;">${safeCalendly}</a><br />
                    App: <a href="${safeAppUrl}" style="color:${EMAIL_BRAND};text-decoration:none;font-weight:700;">${safeAppUrl}</a>
                  </td>
                </tr>
  `;

  return {
    subject: "Bem-vindo ao Purple Stock",
    html: wrapTransactionalEmail({ kicker: "Boas-vindas", innerHtml }),
    text,
  };
}
