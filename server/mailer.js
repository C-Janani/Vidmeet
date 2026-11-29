// Email delivery using Resend HTTPS API.
// Render Free blocks outbound SMTP, so we use HTTPS instead.

const env = process.env;
const PROD = env.NODE_ENV === "production";
const consoleMode = env.MAIL_MODE === "console" && !PROD;

export const mailMode = () =>
  consoleMode
    ? "console"
    : env.RESEND_API_KEY
      ? "resend"
      : "not-configured";

export class MailError extends Error {
  constructor(message, detail) {
    super(message);
    this.status = 503;
    this.code = "mail_failed";
    this.detail = detail;
  }
}

export async function sendMail({
  to,
  subject,
  html,
  text,
  attachments,
}) {
  if (consoleMode) {
    console.log(
      `[DEV MAIL] To: ${to}\nSubject: ${subject}\n${text || html}`
    );
    return { mode: "console" };
  }

  if (!env.RESEND_API_KEY) {
    throw new MailError(
      "Email service is not configured. Please try again later."
    );
  }

  const from =
    env.MAIL_FROM || "VIDMEET <onboarding@resend.dev>";

  const payload = {
    from,
    to: Array.isArray(to) ? to : [to],
    subject,
    html,
    text,
    reply_to: env.SUPPORT_EMAIL || undefined,
  };

  if (attachments?.length) {
    payload.attachments = attachments.map((file) => {
      let content = file.content;

      if (Buffer.isBuffer(content)) {
        content = content.toString("base64");
      } else if (typeof content === "string") {
        content = Buffer.from(content).toString("base64");
      }

      return {
        filename: file.filename,
        content,
        content_type: file.contentType || file.content_type,
      };
    });
  }

  try {
    const response = await fetch(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );

    const result = await response.json();

    if (!response.ok) {
      const reason =
        result.message || result.error || "Resend API request failed";

      console.error(`[mail] Resend failed: ${reason}`);

      throw new MailError(
        PROD
          ? "We could not send the verification email right now. Please try again later."
          : `Email could not be sent: ${reason}`,
        reason
      );
    }

    console.log(`[mail] Email accepted by Resend: ${result.id}`);

    return {
      mode: "resend",
      messageId: result.id,
    };
  } catch (error) {
    if (error instanceof MailError) throw error;

    console.error("[mail] Resend connection failed:", error.message);

    throw new MailError(
      "We could not send the verification email right now. Please try again later.",
      error.message
    );
  }
}

export async function trySendMail(msg) {
  try {
    await sendMail(msg);
    return true;
  } catch {
    return false;
  }
}

export async function checkMailSetup() {
  if (consoleMode) {
    console.warn(
      "[mail] Development console mode: emails and OTPs print in terminal."
    );
    return;
  }

  if (!env.RESEND_API_KEY) {
    console.warn(
      "[mail] Resend is not configured. Set RESEND_API_KEY in environment variables."
    );
    return;
  }

  console.log("[mail] Resend API configured.");
}