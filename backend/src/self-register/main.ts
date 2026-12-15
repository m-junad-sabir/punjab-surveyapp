import "reflect-metadata";
import { Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { isLocalDemoOtpSkipEnabled } from "./local-demo-mode";
import { SelfRegisterModule } from "./self-register.module";
import { validateFieldCryptoKeys } from "../utils/fieldCrypto";

async function bootstrap(): Promise<void> {
  validateFieldCryptoKeys();

  const localDemoOtpSkip = isLocalDemoOtpSkipEnabled();
  const guestSecret = process.env.GUEST_JWT_SECRET ?? "";
  const otpSecret = process.env.OTP_HMAC_SECRET ?? "";
  if (Buffer.byteLength(guestSecret, "utf8") < 32) {
    throw new Error("GUEST_JWT_SECRET must be set and at least 32 bytes long.");
  }
  if (Buffer.byteLength(otpSecret, "utf8") < 32) {
    throw new Error("OTP_HMAC_SECRET must be set and at least 32 bytes long.");
  }
  if (process.env.JWT_SECRET && process.env.JWT_SECRET === guestSecret) {
    throw new Error("GUEST_JWT_SECRET must differ from JWT_SECRET.");
  }

  const app = await NestFactory.create(SelfRegisterModule, {
    logger: ["log", "error", "warn"],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  const origins = (
    process.env.SELF_REGISTER_CORS_ORIGIN ?? "http://127.0.0.1:5174"
  )
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (
    localDemoOtpSkip &&
    origins.some(
      (origin) =>
        origin !== "http://127.0.0.1:5174" &&
        origin !== "http://localhost:5174",
    )
  ) {
    throw new Error(
      "Local demo OTP bypass requires a localhost-only CORS origin.",
    );
  }
  app.enableCors({ origin: origins, methods: "GET,POST,PUT,OPTIONS" });

  const port = Number.parseInt(process.env.SELF_REGISTER_PORT ?? "3003", 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SELF_REGISTER_PORT must be a valid TCP port.");
  }
  const host = localDemoOtpSkip ? "127.0.0.1" : undefined;
  await app.listen(port, host);
  new Logger("SelfRegister").log(
    `Self-registration API listening on http://${host ?? "localhost"}:${port}/guest/v1`,
  );
}

bootstrap().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "Unknown startup error.";
  console.error("Self-registration API failed to start:", message);
  process.exitCode = 1;
});
