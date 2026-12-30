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
