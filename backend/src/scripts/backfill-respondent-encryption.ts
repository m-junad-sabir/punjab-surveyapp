import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { DataSource } from "typeorm";
import {
  blindIndex,
  encryptField,
  validateFieldCryptoKeys,
} from "../utils/fieldCrypto";

interface RespondentContactRow {
  id: string;
  email_normalized: string | null;
  email_encrypted: string | null;
  email_hash: string | null;
  phone_e164: string | null;
  phone_encrypted: string | null;
  phone_hash: string | null;
}

function loadBackendEnvironment(): void {
  const envPath = resolve(__dirname, "../..", ".env");
  if (!existsSync(envPath)) return;

  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;

    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

async function backfillRespondentEncryption(): Promise<number> {
  const connectionOptions = process.env.DATABASE_URL
    ? { url: process.env.DATABASE_URL }
    : {
        host: process.env.DB_HOST || "localhost",
        port: Number.parseInt(process.env.DB_PORT ?? "", 10) || 5432,
        username: process.env.DB_USERNAME || "postgres",
        password: process.env.DB_PASSWORD,
        database: process.env.DB_DATABASE,
      };
  const dataSource = new DataSource({
    type: "postgres",
    ...connectionOptions,
    entities: [],
    synchronize: false,
    logging: false,
  });

  try {
    await dataSource.initialize();
    return await dataSource.transaction(async (manager) => {
      await manager.query(
        "LOCK TABLE public.respondents IN SHARE ROW EXCLUSIVE MODE",
      );
      const rows: RespondentContactRow[] = await manager.query(
        `SELECT id,
                email_normalized,
                email_encrypted,
                email_hash,
                phone_e164,
                phone_encrypted,
                phone_hash
           FROM public.respondents
          WHERE (email_normalized IS NOT NULL
                 AND (email_encrypted IS NULL OR email_hash IS NULL))
             OR (phone_e164 IS NOT NULL
                 AND (phone_encrypted IS NULL OR phone_hash IS NULL))
          ORDER BY id
          FOR UPDATE`,
      );

      for (const row of rows) {
        const emailEncrypted =
          row.email_normalized === null
            ? row.email_encrypted
            : (row.email_encrypted ?? encryptField(row.email_normalized));
        const emailHash =
          row.email_normalized === null
            ? row.email_hash
            : (row.email_hash ?? blindIndex(row.email_normalized));
        const phoneEncrypted =
          row.phone_e164 === null
            ? row.phone_encrypted
            : (row.phone_encrypted ?? encryptField(row.phone_e164));
        const phoneHash =
          row.phone_e164 === null
            ? row.phone_hash
            : (row.phone_hash ?? blindIndex(row.phone_e164));

        await manager.query(
          `UPDATE public.respondents
              SET email_encrypted = $2,
                  email_hash = $3,
                  phone_encrypted = $4,
                  phone_hash = $5
            WHERE id = $1`,
          [row.id, emailEncrypted, emailHash, phoneEncrypted, phoneHash],
        );
      }

      return rows.length;
    });
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

async function main(): Promise<void> {
  loadBackendEnvironment();

  try {
    validateFieldCryptoKeys();
    const count = await backfillRespondentEncryption();
    console.log(
      `Respondent encryption backfill completed for ${count} row(s).`,
    );
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error(
      `Respondent encryption backfill failed (${errorName}); no respondent values were logged.`,
    );
    process.exitCode = 1;
  }
}

void main();
