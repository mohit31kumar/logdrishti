import nodemailer from "nodemailer";
import { z } from "@logdrishti/shared";

export type SendMail = (
  to: string,
  subject: string,
  text: string,
) => Promise<void>;
const email = z.email();
const tokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  token_type: z.string().refine((value) => value.toLowerCase() === "bearer"),
});
const messageResponse = z.object({ id: z.string().min(1) });
const safeMessage = (
  from: string,
  to: string,
  subject: string,
  text: string,
) => ({
  from: { address: from, name: "LogDrishti" },
  to: { address: email.parse(to), name: "" },
  subject,
  text,
  disableFileAccess: true,
  disableUrlAccess: true,
});

type GmailOptions = {
  from: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
};

// Only fixed Google HTTPS endpoints; no provider error bodies, mail content,
// access tokens, or refresh tokens are included in exceptions or logs.
export function createGmailMail(
  options: GmailOptions,
  request: typeof fetch = fetch,
): SendMail {
  if (
    !email.safeParse(options.from).success ||
    !options.clientId.trim() ||
    !options.clientSecret.trim() ||
    !options.refreshToken.trim()
  )
    throw new Error("Gmail API credentials or sender are invalid");
  const stream = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  let cached: { value: string; refreshAt: number } | undefined;
  let pending: Promise<string> | undefined;
  async function accessToken(): Promise<string> {
    if (cached && Date.now() < cached.refreshAt) return cached.value;
    pending ??= (async () => {
      try {
        const response = await request("https://oauth2.googleapis.com/token", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          body: new URLSearchParams({
            client_id: options.clientId,
            client_secret: options.clientSecret,
            refresh_token: options.refreshToken,
            grant_type: "refresh_token",
          }),
        });
        if (!response.ok) throw new Error();
        const token = tokenResponse.parse(await response.json());
        cached = {
          value: token.access_token,
          refreshAt: Date.now() + Math.max(0, token.expires_in * 1000 - 60000),
        };
        return token.access_token;
      } catch {
        throw new Error("Gmail OAuth token refresh failed");
      }
    })().finally(() => {
      pending = undefined;
    });
    return pending;
  }
  return async (to, subject, text) => {
    // Nodemailer composes safe MIME without using SMTP.
    const result = await stream.sendMail(
      safeMessage(options.from, to, subject, text),
    );
    if (!Buffer.isBuffer(result.message))
      throw new Error("Mail composition failed");
    const body = JSON.stringify({ raw: result.message.toString("base64url") });
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await accessToken();
      let response: Response;
      try {
        response = await request(
          "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
          {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(15000),
            headers: {
              Authorization: "Bearer " + token,
              "Content-Type": "application/json",
            },
            body,
          },
        );
      } catch {
        // Delivery can be ambiguous after a timeout; never blindly resend.
        throw new Error("Gmail message delivery failed");
      }
      if (response.status === 401 && attempt === 0) {
        if (cached?.value === token) cached = undefined;
        await response.body?.cancel().catch(() => {});
        continue;
      }
      try {
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw new Error();
        }
        messageResponse.parse(await response.json());
        return;
      } catch {
        throw new Error("Gmail message delivery failed");
      }
    }
    throw new Error("Gmail message delivery failed");
  };
}

export function createMail(
  env: NodeJS.ProcessEnv,
  production: boolean,
  request: typeof fetch = fetch,
): SendMail {
  const provider = env.MAIL_PROVIDER ?? "smtp";
  if (provider === "gmail-api") {
    return createGmailMail(
      {
        from: env.GMAIL_FROM ?? "",
        clientId: env.GMAIL_CLIENT_ID ?? "",
        clientSecret: env.GMAIL_CLIENT_SECRET ?? "",
        refreshToken: env.GMAIL_REFRESH_TOKEN ?? "",
      },
      request,
    );
  }
  if (provider !== "smtp")
    throw new Error("MAIL_PROVIDER must be smtp or gmail-api");
  if (production && (!env.SMTP_HOST || !env.SMTP_FROM))
    throw new Error("Production SMTP requires SMTP_HOST and SMTP_FROM");
  const port = Number(env.SMTP_PORT ?? 587);
  if (env.SMTP_HOST && (!Number.isInteger(port) || port < 1 || port > 65535))
    throw new Error("SMTP_PORT must be a valid TCP port");
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD))
    throw new Error(
      "Configure both SMTP credentials, or neither for unauthenticated SMTP",
    );
  const smtp = env.SMTP_HOST
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: port !== 465,
        disableFileAccess: true,
        disableUrlAccess: true,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 20000,
        auth: env.SMTP_USER
          ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
          : undefined,
      })
    : undefined;
  return async (to, subject, text) => {
    if (!smtp || !env.SMTP_FROM) throw new Error("SMTP not configured");
    // Preserve plain SMTP sender strings (including display name) on native installs.
    await smtp.sendMail({
      ...safeMessage(env.SMTP_FROM, to, subject, text),
      from: env.SMTP_FROM,
    });
  };
}
