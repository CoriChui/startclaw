import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const testUser = await prisma.user.upsert({
    where: { email: 'test@startclaw.ai' },
    update: {},
    create: {
      email: 'test@startclaw.ai',
      name: 'Test User',
      googleId: 'google-test-id-12345',
      plan: 'FREE',
    },
  });

  console.log('Seeded test user:', testUser.email);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e: unknown) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
