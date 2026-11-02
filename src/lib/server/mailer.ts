import { readFile } from "node:fs/promises";
import { join } from "node:path";
import nodemailer from "nodemailer";
import { createServiceClient } from "@/lib/server/rate-limit";
import { createServiceRoleClient } from "@/lib/server/supabase-service";
import { JAMLY_EMAILS } from "@/lib/jamly-contacts";

/**
 * Outbound email.
 *
 * Messages are rendered, written to `email_outbox`, then delivered immediately
 * when SMTP credentials are configured. If delivery fails, the queued outbox row
 * keeps the failure state so it can be retried by an admin job later.
 *
 * In development the rendered message is logged so the verification link is
 * reachable without a mail server.
 */

export type EmailTemplate =
  | "waitlist_verification"
  | "waitlist_welcome"
  | "waitlist_invite"
  | "badge_earned";

type EnqueueInput = {
  template: EmailTemplate;
  to: string;
  locale: "tr" | "en";
  subject: string;
  payload: Record<string, unknown>;
  kind?: "transactional" | "marketing";
};

export function siteOrigin() {
  return (
    process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "") ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim().replace(/^/, "https://") ||
    "http://localhost:3000"
  );
}

export function preRegisterOrigin() {
  return (
    process.env.NEXT_PUBLIC_PRE_REGISTER_SITE_URL?.trim().replace(/\/$/, "") ||
    process.env.PRE_REGISTER_SITE_URL?.trim().replace(/\/$/, "") ||
    siteOrigin()
  );
}

export function emailSender() {
  const address = process.env.EMAIL_FROM_ADDRESS?.trim() || JAMLY_EMAILS.noreply;
  const name = process.env.EMAIL_FROM_NAME?.trim() || "Jamly";
  return `${name} <${address}>`;
}

export function emailReplyTo() {
  return process.env.EMAIL_REPLY_TO_ADDRESS?.trim() || JAMLY_EMAILS.support;
}

export async function enqueueEmail(input: EnqueueInput) {
  const client = createServiceClient();

  if (!client) {
    logRenderedEmail(input);
    return { queued: false as const, reason: "not_configured" as const };
  }

  const { data, error } = await client.rpc("enqueue_email", {
    p_template: input.template,
    p_to_email: input.to,
    p_subject: input.subject,
    p_payload: input.payload,
    p_locale: input.locale,
    p_kind: input.kind ?? "transactional"
  });

  if (error) {
    // A failed notification must never fail the user's action.
    console.error("email_enqueue_failed", { template: input.template, message: error.message });
    logRenderedEmail(input);
    return { queued: false as const, reason: "enqueue_failed" as const };
  }

  const id = data as unknown as string;
  if (isSuppressedRecipient(input.to)) {
    await markEmailSuppressed(id, "suppressed_test_recipient");
    logRenderedEmail(input);
    return { queued: true as const, id, delivery: "suppressed" as const };
  }

  const delivery = await deliverEmail(input);

  if (!delivery.configured) {
    logRenderedEmail(input);
    return { queued: true as const, id, delivery: "not_configured" as const };
  }

  await markEmailDelivery(id, delivery);
  return { queued: true as const, id, delivery: delivery.ok ? "sent" as const : "failed" as const };
}

const verificationCopy = {
  tr: {
    subject: "Jamly erken kaydını doğrula",
    heading: "Erken kaydını doğrula"
  },
  en: {
    subject: "Confirm your Jamly early access",
    heading: "Confirm your early access"
  }
} as const;

export async function queueWaitlistVerificationEmail(input: {
  email: string;
  locale: "tr" | "en";
  token: string;
  queuePosition: number;
  referralCode: string;
}) {
  const copy = verificationCopy[input.locale];
  const verifyUrl = `${preRegisterOrigin()}/verify?token=${encodeURIComponent(input.token)}`;

  return enqueueEmail({
    template: "waitlist_verification",
    to: input.email,
    locale: input.locale,
    subject: copy.subject,
    payload: {
      heading: copy.heading,
      verifyUrl,
      queuePosition: input.queuePosition,
      referralCode: input.referralCode
    }
  });
}

export async function queueWaitlistInviteEmail(input: {
  email: string;
  locale: "tr" | "en";
  queuePosition: number;
  referralCode: string;
  inviteCode?: string | null;
  reservedUsername?: string | null;
}) {
  const tr = input.locale === "tr";
  return enqueueEmail({
    template: "waitlist_invite",
    to: input.email,
    locale: input.locale,
    subject: tr ? "Jamly beta davetin hazır" : "Your Jamly beta invite is ready",
    payload: {
      heading: tr ? "Beta davetin hazır" : "Your beta invite is ready",
      queuePosition: input.queuePosition,
      referralCode: input.referralCode,
      inviteCode: input.inviteCode ?? null,
      reservedUsername: input.reservedUsername ?? null,
      preRegisterUrl: preRegisterOrigin(),
      supportEmail: JAMLY_EMAILS.support
    }
  });
}

export async function queueWaitlistWelcomeEmail(input: {
  email: string;
  locale: "tr" | "en";
  queuePosition: number;
  referralCode: string;
}) {
  return enqueueEmail({
    template: "waitlist_welcome",
    to: input.email,
    locale: input.locale,
    subject: input.locale === "tr" ? "Jamly’ye hoş geldin!" : "Welcome to Jamly!",
    payload: { queuePosition: input.queuePosition, referralCode: input.referralCode, preRegisterUrl: preRegisterOrigin() }
  });
}

type RenderedEmail = {
  html: string;
  text: string;
};

export const EMAIL_TEMPLATE_VERSION = "2026-11-02.1";

/** Shared by SMTP delivery and the MIME smoke test; the logo travels with the email. */
export async function buildEmailMessage(input: EnqueueInput): Promise<nodemailer.SendMailOptions> {
  const rendered = renderEmail(input);
  return {
    from: emailSender(),
    to: input.to,
    replyTo: emailReplyTo(),
    subject: input.subject,
    text: rendered.text,
    html: rendered.html,
    headers: { "X-Jamly-Template-Version": EMAIL_TEMPLATE_VERSION },
    attachments: [{
      filename: "jamly-email-wordmark.png",
      content: await readFile(join(process.cwd(), "public/brand/jamly-email-wordmark.png")),
      contentType: "image/png",
      contentDisposition: "inline",
      cid: "jamly-email-wordmark"
    }]
  };
}

export function renderEmail(input: EnqueueInput): RenderedEmail {
  if (input.template === "waitlist_verification") {
    const verifyUrl = String(input.payload.verifyUrl ?? "");
    const queuePosition = String(input.payload.queuePosition ?? "");
    const referralCode = String(input.payload.referralCode ?? "");
    const tr = input.locale === "tr";
    const title = tr ? "Jamly erken kaydını doğrula" : "Confirm your Jamly early access";
    const lead = tr
      ? "Kurucu üye sıranı ayırmak için e-posta adresini doğrula."
      : "Confirm your email address to keep your founding member spot.";
    const position = tr ? `Sıra numaran: #${queuePosition}` : `Your queue position: #${queuePosition}`;
    const referral = tr ? `Davet kodun: ${referralCode}` : `Your invite code: ${referralCode}`;
    const cta = tr ? "E-postamı doğrula" : "Confirm my email";
    const footer = tr
      ? "Bu isteği sen başlatmadıysan bu e-postayı yok sayabilirsin."
      : "If you did not request this, you can ignore this email.";

    return {
      text: [title, lead, position, referral, verifyUrl, footer].join("\n\n"),
      html: baseEmailHtml({
        locale: input.locale,
        title,
        preheader: lead,
        body: `
          <p>${escapeHtml(lead)}</p>
          <p><strong>${escapeHtml(position)}</strong><br>${escapeHtml(referral)}</p>
          <p><a class="button" href="${escapeAttribute(verifyUrl)}">${escapeHtml(cta)}</a></p>
          <p class="muted">${escapeHtml(footer)}</p>
        `
      })
    };
  }

  if (input.template === "waitlist_welcome") {
    const tr = input.locale === "tr";
    const title = tr ? "İyi müzik, birlikte başlar." : "Great music starts together.";
    const lead = tr
      ? "Jamly’ye hoş geldin! E-posta adresin doğrulandı ve erken kayıt sıran ayrıldı. Müzik üreten insanlarla buluşacağın bu yolculukta yerini aldın."
      : "Welcome to Jamly! Your email is verified and your early access spot is reserved. You are on your way to connecting with people who make music.";
    const position = String(input.payload.queuePosition ?? "");
    const code = String(input.payload.referralCode ?? "");
    const url = String(input.payload.preRegisterUrl ?? preRegisterOrigin());
    const next = tr ? "Beta davetleri dalgalar halinde gönderilecek. Sıran geldiğinde bu adrese haber vereceğiz."
      : "Beta invitations will go out in waves. We will email you here when it is your turn.";
    const details = [position ? (tr ? `Sıra numaran: #${position}` : `Your queue position: #${position}`) : "",
      code ? (tr ? `Davet kodun: ${code}` : `Your invite code: ${code}`) : ""].filter(Boolean);
    return {
      text: [title, lead, ...details, next, url].join("\n\n"),
      html: baseEmailHtml({ locale: input.locale, title, preheader: lead, body: `
        <p>${escapeHtml(lead)}</p>
        ${details.length ? `<p><strong>${details.map(escapeHtml).join("<br>")}</strong></p>` : ""}
        <p>${escapeHtml(next)}</p>
        <p><a class="button" href="${escapeAttribute(url)}">${tr ? "Erken kayıt sayfasına git" : "Visit early access"}</a></p>` })
    };
  }

  if (input.template === "waitlist_invite") {
    const tr = input.locale === "tr";
    const title = tr ? "Jamly beta davetin hazır" : "Your Jamly beta invite is ready";
    const lead = tr
      ? "Ön kaydın incelendi ve bir sonraki beta dalgası için davetin hazır."
      : "Your pre-register signal has been reviewed and you are ready for a beta wave.";
    const queuePosition = String(input.payload.queuePosition ?? "");
    const referralCode = String(input.payload.referralCode ?? "");
    const inviteCode = String(input.payload.inviteCode ?? "");
    const reservedUsername = String(input.payload.reservedUsername ?? "");
    const preRegisterUrl = String(input.payload.preRegisterUrl ?? preRegisterOrigin());
    const supportEmail = String(input.payload.supportEmail ?? JAMLY_EMAILS.support);
    const next = tr
      ? "Ürün erişimi ayrı admin onayı ile açılır. Bu e-posta tek başına giriş izni vermez; aynı e-posta adresini kullanmaya devam et."
      : "Product access opens through separate admin approval. This email alone does not grant sign-in access; keep using the same email address.";
    const cta = tr ? "Ön kayıt durumunu aç" : "Open pre-register status";
    const usernameLine = reservedUsername
      ? tr
        ? `Rezerve kullanıcı adın: @${reservedUsername}`
        : `Reserved username: @${reservedUsername}`
      : "";
    const inviteCodeLine = inviteCode
      ? tr
        ? `Beta davet kodun: ${inviteCode}`
        : `Beta invite code: ${inviteCode}`
      : "";
    const footer = tr
      ? `Soruların için ${supportEmail} adresine yazabilirsin.`
      : `For questions, contact ${supportEmail}.`;

    return {
      text: [
        title,
        lead,
        queuePosition ? (tr ? `Sıra numaran: #${queuePosition}` : `Queue position: #${queuePosition}`) : "",
        referralCode ? (tr ? `Davet kodun: ${referralCode}` : `Invite code: ${referralCode}`) : "",
        inviteCodeLine,
        usernameLine,
        next,
        preRegisterUrl,
        footer
      ].filter(Boolean).join("\n\n"),
      html: baseEmailHtml({
        locale: input.locale,
        title,
        preheader: lead,
        body: `
          <p>${escapeHtml(lead)}</p>
          <p>
            ${queuePosition ? `<strong>${escapeHtml(tr ? `Sıra numaran: #${queuePosition}` : `Queue position: #${queuePosition}`)}</strong><br>` : ""}
            ${referralCode ? `${escapeHtml(tr ? `Davet kodun: ${referralCode}` : `Invite code: ${referralCode}`)}<br>` : ""}
            ${inviteCodeLine ? `${escapeHtml(inviteCodeLine)}<br>` : ""}
            ${usernameLine ? `${escapeHtml(usernameLine)}` : ""}
          </p>
          <p>${escapeHtml(next)}</p>
          <p><a class="button" href="${escapeAttribute(preRegisterUrl)}">${escapeHtml(cta)}</a></p>
          <p class="muted">${escapeHtml(footer)}</p>
        `
      })
    };
  }

  const fallback = JSON.stringify(input.payload, null, 2);
  return {
    text: fallback,
    html: baseEmailHtml({
        locale: input.locale,
      title: input.subject,
      preheader: input.subject,
      body: `<pre>${escapeHtml(fallback)}</pre>`
    })
  };
}

function baseEmailHtml(input: { locale: "tr" | "en"; title: string; preheader: string; body: string }) {
  const tr = input.locale === "tr";
  // Inline core styles: mail clients may discard the head stylesheet.
  const body = input.body
    .replaceAll('<p>', '<p style="margin:0 0 22px;color:#cbd5e1;font-size:16px;line-height:1.7;">')
    .replaceAll('<p class="muted">', '<p style="margin:24px 0 0;color:#94a3b8;font-size:13px;line-height:1.6;">')
    .replaceAll('<strong>', '<strong style="color:#f8fafc;">')
    .replaceAll('<a class="button"', '<a style="display:inline-block;background:#37b7f2;border:1px solid #37b7f2;border-radius:8px;padding:15px 24px;color:#071018;font-size:15px;font-weight:700;text-decoration:none;text-align:center;mso-padding-alt:15px 24px;"');
  return `<!doctype html>
<html lang="${input.locale}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(input.title)}</title>
<style>@media only screen and (max-width:600px){.outer{padding:24px 12px!important}.content{padding:30px 24px!important}h1{font-size:28px!important}}</style>
</head>
<body style="margin:0;padding:0;background:#080b12;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#080b12"><tr><td class="outer" align="center" style="padding:48px 20px;">
<!--[if mso]><table role="presentation" width="560"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 8px 28px;"><a href="${escapeAttribute(preRegisterOrigin())}" style="display:inline-block;text-decoration:none;"><img src="cid:jamly-email-wordmark" width="168" height="36" alt="Jamly" border="0" style="display:block;width:168px;max-width:100%;height:auto;border:0;"></a></td></tr>
<tr><td height="4" bgcolor="#37b7f2" style="height:4px;background:linear-gradient(90deg,#2d8cff,#52e0db);font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td class="content" bgcolor="#101624" style="padding:40px;border:1px solid #243044;border-top:0;border-radius:0 0 16px 16px;overflow-wrap:anywhere;word-break:break-word;">
<p style="margin:0 0 18px;color:#52e0db;font-size:11px;font-weight:bold;letter-spacing:2px;">JAMLY / EARLY ACCESS</p>
<h1 style="margin:0 0 24px;color:#f8fafc;font-size:34px;line-height:1.2;letter-spacing:-1px;">${escapeHtml(input.title)}</h1>
${body}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding-top:16px;border-top:1px solid #243044;color:#94a3b8;font-size:13px;line-height:1.6;">${tr ? "Bir sorunun mu var?" : "Need a hand?"} <a href="mailto:${JAMLY_EMAILS.support}" style="color:#52e0db;text-decoration:underline;">${tr ? "Bize yaz" : "Contact us"}</a></td></tr></table>
</td></tr>
<tr><td align="center" style="padding:24px 16px;color:#94a3b8;font-size:12px;line-height:1.7;">${tr ? "Müziğin buluşma noktası." : "Where music connects."}<br>${tr ? "Bu e-posta Jamly erken kayıt sürecinle ilgili gönderildi." : "This email relates to your Jamly early access registration."}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}

type DeliveryResult =
  | { configured: false }
  | { configured: true; ok: true; providerMessageId: string | null }
  | { configured: true; ok: false; error: string };

async function deliverEmail(input: EnqueueInput): Promise<DeliveryResult> {
  const host = process.env.EMAIL_SMTP_HOST?.trim();
  const port = Number(process.env.EMAIL_SMTP_PORT?.trim() || "587");
  const user = process.env.EMAIL_SMTP_USER?.trim();
  const pass = process.env.EMAIL_SMTP_PASSWORD?.trim();
  if (!host || !user || !pass) return { configured: false };

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: parseBoolean(process.env.EMAIL_SMTP_SECURE) ?? port === 465,
      auth: { user, pass }
    });

    const result = await transporter.sendMail(await buildEmailMessage(input));

    return {
      configured: true,
      ok: true,
      providerMessageId: typeof result.messageId === "string" ? result.messageId : null
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error ?? "unknown_error");
    console.error("email_delivery_failed", { template: input.template, message });
    return { configured: true, ok: false, error: message };
  }
}

async function markEmailDelivery(
  id: string,
  delivery: Exclude<DeliveryResult, { configured: false }>
) {
  const client = createServiceRoleClient();
  if (!client) return;

  const update = delivery.ok
    ? {
        status: "sent",
        attempts: 1,
        last_error: null,
        provider_message_id: delivery.providerMessageId,
        sent_at: new Date().toISOString()
      }
    : {
        status: "failed",
        attempts: 1,
        last_error: delivery.error.slice(0, 500),
        provider_message_id: null,
        sent_at: null
      };

  const { error } = await (client as never as {
    from(table: "email_outbox"): {
      update(values: typeof update): { eq(column: "id", value: string): Promise<{ error: Error | null }> };
    };
  })
    .from("email_outbox")
    .update(update)
    .eq("id", id);
  if (error) {
    console.error("email_outbox_update_failed", { id, message: error.message });
  }
}

async function markEmailSuppressed(id: string, reason: string) {
  const client = createServiceRoleClient();
  if (!client) return;

  const { error } = await (client as never as {
    from(table: "email_outbox"): {
      update(values: {
        status: "suppressed";
        attempts: 0;
        last_error: string;
        provider_message_id: null;
        sent_at: null;
      }): { eq(column: "id", value: string): Promise<{ error: Error | null }> };
    };
  })
    .from("email_outbox")
    .update({
      status: "suppressed",
      attempts: 0,
      last_error: reason,
      provider_message_id: null,
      sent_at: null
    })
    .eq("id", id);

  if (error) {
    console.error("email_outbox_suppress_failed", { id, message: error.message });
  }
}

function isSuppressedRecipient(email: string) {
  const domain = email.split("@").at(-1)?.trim().toLowerCase();
  if (!domain) return false;

  const defaults = ["example.com", "example.net", "example.org", "invalid.test", "test"];
  const configured = process.env.EMAIL_SUPPRESSED_RECIPIENT_DOMAINS?.split(",") ?? defaults;
  return configured.map((item) => item.trim().toLowerCase()).filter(Boolean).includes(domain);
}

function parseBoolean(value: string | undefined) {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes"].includes(normalized)) return true;
  if (["0", "false", "no"].includes(normalized)) return false;
  return null;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttribute(value: string) {
  return escapeHtml(value).replaceAll("'", "&#39;");
}

function logRenderedEmail(input: EnqueueInput) {
  if (process.env.NODE_ENV === "production") return;
  console.info(
    `\n[email:${input.template}] -> ${input.to}\n  subject: ${input.subject}\n  payload: ${JSON.stringify(
      input.payload,
      null,
      2
    )}\n`
  );
}
