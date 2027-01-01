
import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: String(process.env.SMTP_SECURE).toLowerCase() === "true",
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

export async function sendOtpEmail(email, otp, purpose) {
  if (
    !process.env.SMTP_HOST ||
    !process.env.SMTP_USER ||
    !process.env.SMTP_PASS
  ) {
    throw new Error("SMTP environment variables are not configured");
  }

  const subjects = {
    forgot_password: "SERAVYN - Password Reset OTP",
    change_password: "SERAVYN - Password Change OTP",
    change_email: "SERAVYN - Email Change OTP",
    admin_forgot_password: "SERAVYN - Admin Password Reset OTP"
  };

  const headings = {
    forgot_password: "Password Reset",
    change_password: "Password Change Verification",
    change_email: "Email Change Verification",
    admin_forgot_password: "Admin Password Reset"
  };

  const subject =
    subjects[purpose] || "SERAVYN - Verification OTP";

  const heading =
    headings[purpose] || "Email Verification";

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:25px;border:1px solid #ddd;border-radius:12px;">
      <h2 style="color:#635bdb;">SERAVYN</h2>
      <h3>${heading}</h3>
      <p>Your verification OTP is:</p>
      <div style="font-size:32px;font-weight:bold;letter-spacing:8px;padding:18px;background:#f4f3ff;text-align:center;border-radius:8px;">
        ${otp}
      </div>
      <p>This OTP is valid for 5 minutes.</p>
      <p>If you did not request this code, please ignore this email.</p>
      <p>Regards,<br>SERAVYN Team</p>
    </div>
  `;

  return transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    html,
    text: `Your SERAVYN verification OTP is ${otp}. It is valid for 5 minutes.`
  });
}
