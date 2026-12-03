import { describeSmtpFailure } from "./smtp-diagnostics";

describe("describeSmtpFailure", () => {
  it("reports safe SMTP fields without exposing message contents", () => {
    const details = describeSmtpFailure({
      code: "EAUTH",
      command: "AUTH",
      responseCode: 535,
      message: "private SMTP password and recipient@example.com",
    });

    expect(details).toBe("code=EAUTH command=AUTH responseCode=535");
    expect(details).not.toContain("password");
    expect(details).not.toContain("recipient");
  });

  it("filters unexpected values and handles non-object errors", () => {
    expect(
      describeSmtpFailure({
        code: "EAUTH recipient@example.com",
        command: "RCPT TO <recipient@example.com>",
        responseCode: 700,
      }),
    ).toBe("code=unknown command=unknown responseCode=unknown");
    expect(describeSmtpFailure("SMTP failure")).toBe(
      "code=unknown command=unknown responseCode=unknown",
    );
  });
});
