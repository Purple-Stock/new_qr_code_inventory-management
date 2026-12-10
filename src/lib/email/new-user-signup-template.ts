import {
  EMAIL_BRAND,
  EMAIL_INK,
  EMAIL_MUTED,
  escapeHtml,
  resolveAppUrl,
  wrapTransactionalEmail,
} from "@/lib/email/chrome";

export type NewUserSignupSource = "signup" | "team_member" | "super_admin";

const SOURCE_LABEL: Record<NewUserSignupSource, string> = {
  signup: "Cadastro público",
  team_member: "Usuário criado na equipe",
  super_admin: "Criado pelo super admin",
};

function displayOrDash(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "—";
}

function detailRow(label: string, value: string, last: boolean): string {
  const padding = last ? "0 0 24px" : "0 0 10px";
  return `<tr>
                  <td style="padding:${padding};font-family:Arial,Helvetica,sans-serif;font-size:13px;color:${EMAIL_MUTED};">
                    <strong style="color:${EMAIL_INK};">${label}:</strong> ${escapeHtml(value)}
                  </td>
                </tr>`;
}

export function buildNewUserSignupEmail(params: {
  email: string;
  phone?: string | null;
  companyName?: string | null;
  source: NewUserSignupSource;
  appUrl?: string | null;
}): { subject: string; html: string; text: string } {
  const email = params.email.trim();
  const phone = displayOrDash(params.phone);
  const companyName = displayOrDash(params.companyName);
  const sourceLabel = SOURCE_LABEL[params.source];
  const appUrl = resolveAppUrl(params.appUrl);

  const text = [
    "Novo usuário cadastrado no Purple Stock.",
    `E-mail: ${email}`,
    `Telefone: ${phone}`,
    `Empresa: ${companyName}`,
    `Origem: ${sourceLabel}`,
    appUrl,
  ].join("\n");

  const innerHtml = `
                <tr>
                  <td style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:28px;line-height:1.15;font-weight:700;color:${EMAIL_BRAND};letter-spacing:-0.02em;">
                    Novo usuário cadastrado
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 22px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.7;color:${EMAIL_MUTED};">
                    Alguém acabou de criar uma conta. Seguem os dados para você acompanhar.
                  </td>
                </tr>
                ${detailRow("E-mail", email, false)}
                ${detailRow("Telefone", phone, false)}
                ${detailRow("Empresa", companyName, false)}
                ${detailRow("Origem", sourceLabel, true)}
                <tr>
                  <td style="padding:0 0 8px;">
                    <a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:14px 22px;border-radius:8px;background:${EMAIL_BRAND};color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;">
                      Abrir o app
                    </a>
                  </td>
                </tr>
  `;

  return {
    subject: `Novo cadastro no Purple Stock: ${email}`,
    html: wrapTransactionalEmail({ kicker: "Novo cadastro", innerHtml }),
    text,
  };
}
