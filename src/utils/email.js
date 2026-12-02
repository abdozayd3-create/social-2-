const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!process.env.SMTP_HOST) return null;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
  return transporter;
}

/**
 * Send an email. In dev / no-SMTP mode nothing is sent — the content is
 * logged to the console so the assignment can be tested without a mail server.
 * Returns { sent: boolean, dev: boolean }.
 */
async function sendMail({ to, subject, text, html }) {
  const tx = getTransporter();
  if (!tx) {
    console.log('\n[DEV EMAIL] ──────────────────────────────────');
    console.log(`To:      ${to}`);
    console.log(`Subject: ${subject}`);
    console.log(text);
    console.log('[DEV EMAIL] ──────────────────────────────────\n');
    return { sent: false, dev: true };
  }
  await tx.sendMail({
    from: process.env.SMTP_FROM || 'Social App <no-reply@social-app.local>',
    to,
    subject,
    text,
    html: html || text,
  });
  return { sent: true, dev: false };
}

function verificationEmail({ name, link, code }) {
  return {
    subject: 'Verify your email — Social App',
    text:
      `Hi ${name},\n\n` +
      `Please verify your email for Social App.\n\n` +
      `Verification link (valid 24h): ${link}\n` +
      `Or use this code: ${code}\n\n` +
      `If you did not create this account, ignore this email.`,
  };
}

function passwordResetEmail({ name, otp, link }) {
  return {
    subject: 'Reset your password — Social App',
    text:
      `Hi ${name},\n\n` +
      `You asked to reset your password.\n\n` +
      `OTP (valid 10 minutes): ${otp}\n` +
      `Or use this secure link (valid 10 minutes): ${link}\n\n` +
      `If you did not ask for this, ignore this email — your password will not change.`,
  };
}

module.exports = { sendMail, verificationEmail, passwordResetEmail };
