import { Injectable } from "@nestjs/common";
import nodemailer from "nodemailer";
import { resolveMailConfig } from "../../config/runtime.js";

/**
 * Sends transactional staff emails through Gmail SMTP. Configuration is read
 * lazily so tests can override the provider without touching process.env.
 */
@Injectable()
export class MailService {
  async sendPasswordResetOtp(to: string, code: string): Promise<void> {
    const config = resolveMailConfig();
    if (!config) throw new Error("GMAIL_USER and GMAIL_PASS are required to send password reset codes");

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: config.user, pass: config.pass },
    });

    await transporter.sendMail({
      from: config.from,
      to,
      subject: "Your password reset code",
      text: `Your password reset code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
      html: `<p>Your password reset code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. If you did not request this, you can ignore this email.</p>`,
    });
  }
}
