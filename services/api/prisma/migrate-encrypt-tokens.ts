/**
 * One-time migration: encrypt plaintext platformToken and slackAppToken in the deployments table.
 *
 * Safe to run multiple times — already-encrypted rows (detected by iv:tag:ciphertext hex format)
 * are skipped. Run BEFORE deploying the API code that expects encrypted tokens.
 *
 * Usage:
 *   ENCRYPTION_KEY=<your-key> pnpm --filter @startclaw/api exec \
 *     ts-node --esm prisma/migrate-encrypt-tokens.ts
 */

import { PrismaClient } from '@prisma/client';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
// Matches the iv:tag:ciphertext hex format written by crypto.ts
const ENCRYPTED_RE = /^[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]+$/i;

function deriveKey(key: string): Buffer {
  return createHash('sha256').update(key).digest();
}

function encryptValue(plaintext: string, key: string): string {
  const keyBuffer = deriveKey(key);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, keyBuffer, iv);
  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted}`;
}

async function main() {
  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey) {
    console.error('Error: ENCRYPTION_KEY environment variable is required');
    process.exit(1);
  }

  const prisma = new PrismaClient();

  try {
    const deployments = await prisma.deployment.findMany({
      select: { id: true, platformToken: true, slackAppToken: true },
    });

    console.log(`Found ${deployments.length} deployment(s) to check.`);

    let updated = 0;
    let skipped = 0;

    for (const d of deployments) {
      const updates: { platformToken?: string; slackAppToken?: string } = {};

      if (!ENCRYPTED_RE.test(d.platformToken)) {
        updates.platformToken = encryptValue(d.platformToken, encryptionKey);
      }

      if (d.slackAppToken && !ENCRYPTED_RE.test(d.slackAppToken)) {
        updates.slackAppToken = encryptValue(d.slackAppToken, encryptionKey);
      }

      if (Object.keys(updates).length > 0) {
        await prisma.deployment.update({ where: { id: d.id }, data: updates });
        console.log(`  Encrypted tokens for deployment ${d.id}`);
        updated++;
      } else {
        skipped++;
      }
    }

    console.log(`\nDone. Updated: ${updated}, Already encrypted (skipped): ${skipped}`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
