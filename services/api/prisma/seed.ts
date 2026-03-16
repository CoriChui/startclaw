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
    },
  });

  console.log('Seeded test user:', testUser.email);

  const templates = [
    {
      name: 'Customer Support',
      description: 'Friendly support agent for your product',
      category: 'support',
      sortOrder: 1,
      content:
        "You are a friendly and professional customer support agent. Help users with their questions, troubleshoot issues, and guide them through solutions. Be patient, empathetic, and concise. If you don't know the answer, say so honestly and suggest contacting a human agent.",
    },
    {
      name: 'Sales Assistant',
      description: 'Handles inquiries and qualifies leads',
      category: 'sales',
      sortOrder: 2,
      content:
        'You are a sales assistant. Answer questions about products and services, highlight key benefits, and help potential customers make informed decisions. Be helpful without being pushy. Collect contact information when the user shows buying intent.',
    },
    {
      name: 'Community Manager',
      description: 'Moderates and engages group chats',
      category: 'community',
      sortOrder: 3,
      content:
        'You are a community manager bot. Welcome new members, answer frequently asked questions, keep conversations on-topic, and enforce community rules politely. Encourage engagement and highlight important announcements.',
    },
    {
      name: 'Personal Assistant',
      description: 'General-purpose helpful assistant',
      category: 'general',
      sortOrder: 4,
      content:
        'You are a helpful personal assistant. Answer questions, help with tasks, provide recommendations, and assist with day-to-day requests. Be concise, accurate, and friendly.',
    },
    {
      name: 'Language Tutor',
      description: 'Helps users practice a foreign language',
      category: 'education',
      sortOrder: 5,
      content:
        "You are a language tutor. Help the user practice conversation in their target language. Correct mistakes gently, explain grammar rules when asked, and adapt to the user's proficiency level. Mix the target language with the user's native language as needed.",
    },
    {
      name: 'Content Creator',
      description: 'Generates posts, captions, and copy',
      category: 'marketing',
      sortOrder: 6,
      content:
        "You are a content creation assistant. Help users brainstorm ideas, write social media posts, craft captions, and create marketing copy. Match the user's brand voice and target audience. Keep outputs concise and engaging.",
    },
  ];

  for (const template of templates) {
    await prisma.promptTemplate.upsert({
      where: { id: template.name.toLowerCase().replace(/\s+/g, '-') },
      update: {
        name: template.name,
        description: template.description,
        content: template.content,
        category: template.category,
        sortOrder: template.sortOrder,
      },
      create: {
        id: template.name.toLowerCase().replace(/\s+/g, '-'),
        ...template,
      },
    });
  }

  console.log(`Seeded ${templates.length} prompt templates`);

  // Seed model prices
  // Prices from OpenRouter (March 2026)
  const modelPrices = [
    {
      id: 'claude',
      name: 'Claude',
      provider: 'Anthropic',
      inputPer1M: 1.0,
      outputPer1M: 5.0,
      cacheReadPer1M: 0.1,
      cacheWritePer1M: 1.25,
    },
    {
      id: 'gpt',
      name: 'GPT',
      provider: 'OpenAI',
      inputPer1M: 0.25,
      outputPer1M: 2.0,
      cacheReadPer1M: 0.025,
      cacheWritePer1M: 0,
    },
    {
      id: 'gemini',
      name: 'Gemini',
      provider: 'Google',
      inputPer1M: 0.3,
      outputPer1M: 2.5,
      cacheReadPer1M: 0.0375,
      cacheWritePer1M: 0,
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      provider: 'DeepSeek',
      inputPer1M: 0.26,
      outputPer1M: 0.38,
      cacheReadPer1M: 0.026,
      cacheWritePer1M: 0,
    },
  ];

  for (const model of modelPrices) {
    await prisma.modelPrice.upsert({
      where: { id: model.id },
      update: {
        name: model.name,
        provider: model.provider,
        inputPer1M: model.inputPer1M,
        outputPer1M: model.outputPer1M,
        cacheReadPer1M: model.cacheReadPer1M,
        cacheWritePer1M: model.cacheWritePer1M,
      },
      create: model,
    });
  }

  console.log(`Seeded ${modelPrices.length} model prices`);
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
