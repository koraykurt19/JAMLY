import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import nodemailer from "nodemailer";
import { buildEmailMessage, EMAIL_TEMPLATE_VERSION } from "../src/lib/server/mailer";

process.env.NEXT_PUBLIC_SITE_URL = "https://getjamly.com";
process.env.NEXT_PUBLIC_PRE_REGISTER_SITE_URL = "https://getjamly.com";

for (const locale of ["tr", "en"] as const) {
  for (const template of ["waitlist_verification", "waitlist_welcome", "waitlist_invite"] as const) {
    test(`${template}/${locale}: actual SMTP MIME includes the supplied logo and readable inline styles`, async () => {
      const message = await buildEmailMessage({
        template,
        locale,
        to: "listener@example.com",
        subject: locale === "tr" ? "Jamly erken kaydını doğrula" : "Confirm your Jamly early access",
        payload: {
          queuePosition: 42,
          referralCode: "JAMLY-DEMO",
          verifyUrl: "https://getjamly.com/verify?token=demo",
          preRegisterUrl: "https://getjamly.com",
          inviteCode: "BETA-DEMO"
        }
      });
      const html = String(message.html);
      assert.match(html, /<h1 style="[^"]*color:#f8fafc;/);
      assert.match(html, /<a style="[^"]*background:#37b7f2;[^"]*color:#071018;/);
      assert.match(html, /<html lang="(?:tr|en)">/);
      assert.ok(!html.includes("localhost"), "Production links must not point to localhost");

      // Stream transport exercises Nodemailer's real MIME generation without sending mail.
      const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
      const result = await transport.sendMail(message);
      const mime = result.message.toString();
      assert.match(mime, /Content-Type: multipart\/related;/i);
      assert.match(mime, /Content-ID: <jamly-email-wordmark>/i);
      assert.match(mime, /Content-Disposition: inline; filename=jamly-email-wordmark.png/i);
      assert.ok(mime.includes(`X-Jamly-Template-Version: ${EMAIL_TEMPLATE_VERSION}`));
      assert.ok(mime.replace(/=\r?\n/g, "").includes("cid:jamly-email-wordmark"));
      const logo = await readFile(join(process.cwd(), "public/brand/jamly-email-wordmark.png"));
      assert.ok(mime.replace(/\s/g, "").includes(logo.toString("base64")), "The exact logo must be embedded");
    });
  }
}
