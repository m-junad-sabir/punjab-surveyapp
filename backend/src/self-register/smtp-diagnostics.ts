const SMTP_COMMANDS = new Set([
  "AUTH",
  "AUTH LOGIN",
  "AUTH PLAIN",
  "AUTH XOAUTH2",
  "CONN",
  "DATA",
  "EHLO",
  "MAIL FROM",
  "QUIT",
  "RCPT TO",
  "SEND",
  "STARTTLS",
]);

interface SmtpFailure {
  code?: unknown;
  command?: unknown;
  responseCode?: unknown;
}

export function describeSmtpFailure(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "code=unknown command=unknown responseCode=unknown";
  }

  const failure = error as SmtpFailure;
  const code =
    typeof failure.code === "string" && /^[A-Z0-9_]{1,40}$/.test(failure.code)
      ? failure.code
      : "unknown";
  const command =
    typeof failure.command === "string" &&
    SMTP_COMMANDS.has(failure.command.toUpperCase())
      ? failure.command.toUpperCase()
      : "unknown";
  const responseCode =
    typeof failure.responseCode === "number" &&
    Number.isInteger(failure.responseCode) &&
    failure.responseCode >= 100 &&
    failure.responseCode <= 599
      ? String(failure.responseCode)
      : "unknown";

  return `code=${code} command=${command} responseCode=${responseCode}`;
}
