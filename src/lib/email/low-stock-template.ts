import {
  EMAIL_BRAND,
  EMAIL_BRAND_ACCENT,
  EMAIL_INK,
  EMAIL_MUTED,
  EMAIL_WASH,
  EMAIL_LINE,
  escapeHtml,
  resolveAppUrl,
  wrapTransactionalEmail,
} from "@/lib/email/chrome";

export { resolveAppUrl };

function formatQuantity(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value);
}

export function buildLowStockEmail(params: {
  itemName: string | null | undefined;
  itemSku?: string | null;
  nextStock: number;
  minimumStock: number;
  teamId: number;
  appUrl?: string | null;
}): { itemName: string; subject: string; html: string; text: string } {
  const itemName = params.itemName?.trim() || "Item sem nome";
  const sku = params.itemSku?.trim() || "";
  const skuSuffix = sku ? ` (SKU ${sku})` : "";
  const unitLabel = params.nextStock === 1 ? "unidade" : "unidades";
  const current = formatQuantity(params.nextStock);
  const minimum = formatQuantity(params.minimumStock);
  const appUrl = resolveAppUrl(params.appUrl);
  const ctaUrl = `${appUrl}/teams/${params.teamId}/stock-in`;

  const text = [
    `O item ${itemName}${skuSuffix} chegou a ${current} ${unitLabel}.`,
    `O estoque mínimo configurado é ${minimum}.`,
    "Acesse o Purple Stock para repor o estoque.",
    ctaUrl,
  ].join("\n");

  const safeName = escapeHtml(itemName);
  const safeSku = sku ? escapeHtml(sku) : "";
  const safeCtaUrl = escapeHtml(ctaUrl);
  const skuRow = safeSku
    ? `<tr>
                  <td style="padding:0 0 20px;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:${EMAIL_MUTED};">
                    SKU ${safeSku}
                  </td>
                </tr>`
    : `<tr><td style="padding:0 0 20px;"></td></tr>`;

  const innerHtml = `
                <tr>
                  <td style="padding:0 0 18px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td bgcolor="${EMAIL_BRAND}" style="width:56px;height:56px;border-radius:16px;background:${EMAIL_BRAND};text-align:center;line-height:56px;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:700;color:#ffffff;">
                          PS
                        </td>
                        <td style="padding-left:14px;font-family:Arial,Helvetica,sans-serif;">
                          <div style="display:inline-block;padding:6px 12px;border-radius:999px;background:#fef9c3;border:1px solid #fde047;color:#a16207;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">
                            Estoque baixo
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:28px;line-height:1.15;font-weight:700;color:${EMAIL_BRAND};letter-spacing:-0.02em;">
                    ${safeName}
                  </td>
                </tr>
                ${skuRow}
                <tr>
                  <td style="padding:0 0 22px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.7;color:${EMAIL_MUTED};">
                    O item chegou a <strong style="color:${EMAIL_INK};">${current} ${unitLabel}</strong>. Hora de repor antes de faltar na operação.
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 24px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                      <tr>
                        <td width="50%" valign="top" style="padding-right:8px;">
                          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#fef9c3;border:1px solid #fde047;border-radius:16px;">
                            <tr>
                              <td style="padding:18px 16px;font-family:Arial,Helvetica,sans-serif;">
                                <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#a16207;padding-bottom:6px;">Estoque atual</div>
                                <div style="font-size:28px;line-height:1;font-weight:700;color:#a16207;">${current}</div>
                              </td>
                            </tr>
                          </table>
                        </td>
                        <td width="50%" valign="top" style="padding-left:8px;">
                          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${EMAIL_WASH};border:1px solid ${EMAIL_LINE};border-radius:16px;">
                            <tr>
                              <td style="padding:18px 16px;font-family:Arial,Helvetica,sans-serif;">
                                <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${EMAIL_BRAND};padding-bottom:6px;">Mínimo</div>
                                <div style="font-size:28px;line-height:1;font-weight:700;color:${EMAIL_BRAND_ACCENT};">${minimum}</div>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 8px;">
                    <a href="${safeCtaUrl}" style="display:inline-block;padding:14px 22px;border-radius:8px;background:${EMAIL_BRAND};color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;">
                      Repor estoque
                    </a>
                  </td>
                </tr>
  `;

  return {
    itemName,
    subject: `Estoque baixo: ${itemName}`,
    html: wrapTransactionalEmail({ kicker: "Alerta de estoque", innerHtml }),
    text,
  };
}
