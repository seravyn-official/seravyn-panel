
import nodemailer from "nodemailer";

function getEmailTransport() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    throw new Error("SMTP email configuration is incomplete");
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid SMTP port");
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user,
      pass
    }
  });
}

export async function sendOtpEmail(email, otp, purpose) {
  if (
    typeof email !== "string" ||
    typeof otp !== "string" ||
    !/^\d{6}$/.test(otp)
  ) {
    throw new Error("Invalid OTP email information");
  }

  const allowedPurposes = {
    forgot_password: "Password Reset",
    change_password: "Password Change",
    change_email: "Email Address Verification"
  };

  const subject = allowedPurposes[purpose];

  if (!subject) {
    throw new Error("Invalid OTP email purpose");
  }

  const from = process.env.SMTP_FROM || process.env.SMTP_USER;

  if (!from) {
    throw new Error("SMTP sender email is missing");
  }

  const transporter = getEmailTransport();

  await transporter.sendMail({
    from,
    to: email,
    subject: `SERAVYN - ${subject} OTP`,
    text: [
      `Your SERAVYN verification code is: ${otp}`,
      "",
      "This OTP is valid for 5 minutes.",
      "Do not share this code with anyone.",
      "",
      "If you did not request this, please ignore this email."
    ].join("\n"),
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #ddd;border-radius:12px;">
        <h2 style="color:#222;">SERAVYN</h2>
        <h3>${subject}</h3>
        <p>Your verification code is:</p>
        <div style="font-size:32px;font-weight:bold;letter-spacing:8px;padding:16px;background:#f4f4f4;text-align:center;border-radius:8px;">
          ${otp}
        </div>
        <p>This OTP is valid for <strong>5 minutes</strong>.</p>
        <p style="color:#777;">Do not share this code with anyone.</p>
      </div>
    `
  });

  return true;
}
