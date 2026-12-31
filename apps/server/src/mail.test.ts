import nodemailer from "nodemailer";
import { expect, it } from "vitest";

// Exercise the installed mail library's real message composition without
// sending any message or permitting file/URL access.
it("composes a verification message using a structured recipient and safe plain text", async () => {
  const transport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const to = "pilot@example.invalid";
  const token = "test-only-marker";
  const result = await transport.sendMail({
    from: "noreply@example.invalid",
    to: { address: to, name: "" },
    subject: "Verify your LogDrishti email",
    text: "http://localhost:5173/#verify=" + token,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  expect(result.envelope.to).toEqual([to]);
  if (!Buffer.isBuffer(result.message))
    throw new Error("Expected a buffered MIME message");
  expect(result.message.toString()).toContain(token);
  transport.close();
});

import { createGmailMail, createMail } from "./mail.js";
import { vi } from "vitest";

const gmail = {
  from: "sender@example.invalid",
  clientId: "client-id",
  clientSecret: "test-secret",
  refreshToken: "test-refresh",
};
const googleToken = (name: string) =>
  Response.json({ access_token: name, expires_in: 3600, token_type: "Bearer" });

it("sends Gmail MIME via HTTPS and shares the cached token across concurrent sends", async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    if (url === "https://oauth2.googleapis.com/token")
      return googleToken("test-access");
    return Response.json({ id: "mail-id" });
  });
  const send = createGmailMail(gmail, request);
  await Promise.all([
    send("one@example.invalid", "Verify", "test-token-one"),
    send("two@example.invalid", "Reset", "test-token-two"),
  ]);
  const tokens = request.mock.calls.filter(
    ([url]) => url === "https://oauth2.googleapis.com/token",
  );
  expect(tokens).toHaveLength(1);
  expect(tokens[0]?.[1]?.body).toEqual(
    new URLSearchParams({
      client_id: gmail.clientId,
      client_secret: gmail.clientSecret,
      refresh_token: gmail.refreshToken,
      grant_type: "refresh_token",
    }),
  );
  const sent = request.mock.calls.filter(
    ([url]) =>
      url === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
  );
  expect(sent).toHaveLength(2);
  for (const [, init] of sent) {
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer test-access",
    });
    expect(init?.redirect).toBe("error");
    const raw = JSON.parse(String(init?.body)).raw;
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    const mime = Buffer.from(raw, "base64url").toString();
    expect(mime).toContain("sender@example.invalid");
    expect(mime).toMatch(/test-token-(one|two)/);
    expect(mime).not.toContain(gmail.clientSecret);
  }
});

it("refreshes on a definite unauthorized response, but not on ambiguous send failures", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(googleToken("first"))
    .mockResolvedValueOnce(new Response("secret response", { status: 401 }))
    .mockResolvedValueOnce(googleToken("second"))
    .mockResolvedValueOnce(Response.json({ id: "ok" }))
    .mockRejectedValueOnce(new Error("secret socket error"));
  const send = createGmailMail(gmail, request);
  await send("test@example.invalid", "Verify", "test");
  expect(request).toHaveBeenCalledTimes(4);
  await expect(send("test@example.invalid", "Verify", "test")).rejects.toThrow(
    "Gmail message delivery failed",
  );
  expect(request).toHaveBeenCalledTimes(5);
});

it("fails closed on missing config and hides remote OAuth errors", async () => {
  expect(() => createMail({ MAIL_PROVIDER: "gmail-api" }, true)).toThrow(
    "Gmail API credentials or sender are invalid",
  );
  expect(() => createMail({ MAIL_PROVIDER: "unknown" }, true)).toThrow(
    "MAIL_PROVIDER",
  );
  expect(() => createMail({}, true)).toThrow("Production SMTP");
  expect(() =>
    createMail(
      {
        SMTP_HOST: "smtp.example.invalid",
        SMTP_FROM: "LogDrishti <sender@example.invalid>",
      },
      true,
    ),
  ).not.toThrow();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response("secret body", { status: 400 }))
    .mockResolvedValueOnce(googleToken("recovered"))
    .mockResolvedValueOnce(Response.json({ id: "ok" }));
  const send = createGmailMail(gmail, request);
  await expect(send("test@example.invalid", "Verify", "test")).rejects.toThrow(
    "Gmail OAuth token refresh failed",
  );
  expect(request).toHaveBeenCalledTimes(1);
  await send("test@example.invalid", "Verify", "test");
  expect(request).toHaveBeenCalledTimes(3);
});
