// Sets up the portfolio_server login without the password ever reaching Supabase in plain text.
// node scripts/portfolio/role-password.mjs [--host aws-0-ap-south-1.pooler.supabase.com] [--ref <project-ref>]
// Prints an ALTER ROLE statement with a SCRAM-SHA-256 verifier (run it in the SQL editor) and writes the
// full pooler URL (transaction mode, port 6543) to .env.portfolio.local (gitignored). Copy that into the
// portfolio's PORTFOLIO_DATABASE_URL, then delete the file.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const host = arg("--host", "aws-0-ap-south-1.pooler.supabase.com");
const ref = arg("--ref", "afnbeducdjrrwugthzhy");
const role = "portfolio_server";

/** Postgres SCRAM-SHA-256 verifier: SCRAM-SHA-256$<iter>:<salt>$<StoredKey>:<ServerKey> (RFC 5803). */
export function scramVerifier(password, salt = randomBytes(16), iterations = 4096) {
  const salted = pbkdf2Sync(password.normalize("NFKC"), salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

const password = randomBytes(32).toString("base64url");
const url = `postgresql://${role}.${ref}:${password}@${host}:6543/postgres`;
const file = join(import.meta.dirname, "..", "..", ".env.portfolio.local");
writeFileSync(
  file,
  `# portfolio_server login for the portfolio's Vercel env (PORTFOLIO_DATABASE_URL). Delete after copying.\nPORTFOLIO_DATABASE_URL=${url}\n`,
);
console.error(`wrote ${file}`);
console.log(`alter role ${role} with login password '${scramVerifier(password)}';`);
