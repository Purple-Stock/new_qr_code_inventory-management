/** App brand tokens from login, signup, and TeamLayout (`#6B21A8` / `#7C3AED` / purple-50). */
export const EMAIL_BRAND = "#6B21A8";
export const EMAIL_BRAND_ACCENT = "#7C3AED";
export const EMAIL_CANVAS = "#faf5ff";
export const EMAIL_WASH = "#f3e8ff";
export const EMAIL_LINE = "#e9d5ff";
export const EMAIL_INK = "#111827";
export const EMAIL_MUTED = "#4b5563";

export function escapeHtml(value: string): string {
  return value
    .split("&")
    .join("&amp;")
    .split("<")
    .join("&lt;")
    .split(">")
    .join("&gt;")
    .split('"')
    .join("&quot;")
    .split("'")
    .join("&#39;");
}

export function resolveAppUrl(raw?: string | null): string {
  const trimmed = raw?.trim();
  if (trimmed) {
    return trimmed.replace(/\/+$/, "");
  }
  return "https://app.purplestock.com.br";
}

export function wrapTransactionalEmail(params: {
  kicker: string;
  innerHtml: string;
  year?: number;
}): string {
  const year = params.year ?? new Date().getFullYear();
  return `
<div style="margin:0;padding:0;background:${EMAIL_CANVAS};">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="${EMAIL_CANVAS}" style="background:${EMAIL_CANVAS};margin:0;padding:0;width:100%;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:640px;width:100%;">
          <tr>
            <td style="padding:0 0 18px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                <tr>
                  <td align="left">
                    <span style="display:inline-block;padding:10px 16px;border-radius:999px;background:${EMAIL_WASH};border:1px solid ${EMAIL_LINE};color:${EMAIL_BRAND};font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">
                      Purple Stock
                    </span>
                  </td>
                  <td align="right" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:${EMAIL_MUTED};">
                    ${escapeHtml(params.kicker)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="border-radius:24px;background:#ffffff;border:1px solid ${EMAIL_LINE};padding:36px 32px 28px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                ${params.innerHtml}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 8px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.7;color:${EMAIL_MUTED};text-align:center;">
              Purple Stock • ${year}<br />
              Controle de estoque com QR Code.<br />
              <a href="https://www.purplestock.com.br" style="color:${EMAIL_BRAND_ACCENT};text-decoration:none;font-weight:700;">www.purplestock.com.br</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>
  `.trim();
}
