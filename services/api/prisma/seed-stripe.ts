import Stripe from 'stripe';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;

if (!STRIPE_SECRET_KEY) {
  console.error('STRIPE_SECRET_KEY environment variable is required');
  process.exit(1);
}

const stripe = new Stripe(STRIPE_SECRET_KEY);

interface ProductConfig {
  name: string;
  type: 'subscription' | 'one_time';
  amount: number;
  interval?: 'month';
  envVar: string;
  frontendEnvVar?: string;
  metadata: { startclaw_product: string };
}

const PRODUCTS: ProductConfig[] = [
  {
    name: 'StartClaw Bot Pro',
    type: 'subscription',
    amount: 5000,
    interval: 'month',
    envVar: 'STRIPE_PRO_PRICE_ID',
    frontendEnvVar: 'NEXT_PUBLIC_STRIPE_PRO_PRICE_ID',
    metadata: { startclaw_product: 'pro' },
  },
  {
    name: 'StartClaw Bot Enterprise',
    type: 'subscription',
    amount: 20000,
    interval: 'month',
    envVar: 'STRIPE_ENTERPRISE_PRICE_ID',
    frontendEnvVar: 'NEXT_PUBLIC_STRIPE_ENTERPRISE_PRICE_ID',
    metadata: { startclaw_product: 'enterprise' },
  },
  {
    name: 'StartClaw Top-up $5',
    type: 'one_time',
    amount: 500,
    envVar: 'STRIPE_TOPUP_5_PRICE_ID',
    metadata: { startclaw_product: 'topup_5' },
  },
  {
    name: 'StartClaw Top-up $10',
    type: 'one_time',
    amount: 1000,
    envVar: 'STRIPE_TOPUP_10_PRICE_ID',
    metadata: { startclaw_product: 'topup_10' },
  },
  {
    name: 'StartClaw Top-up $20',
    type: 'one_time',
    amount: 2000,
    envVar: 'STRIPE_TOPUP_20_PRICE_ID',
    metadata: { startclaw_product: 'topup_20' },
  },
];

async function findOrCreateProduct(config: ProductConfig): Promise<string> {
  // Search for existing product by metadata
  const existing = await stripe.products.search({
    query: `metadata["startclaw_product"]:"${config.metadata.startclaw_product}"`,
  });

  let productId: string;

  if (existing.data.length > 0) {
    productId = existing.data[0].id;
    console.log(`Found existing product: ${config.name} (${productId})`);
  } else {
    const product = await stripe.products.create({
      name: config.name,
      metadata: config.metadata,
    });
    productId = product.id;
    console.log(`Created product: ${config.name} (${productId})`);
  }

  // Search for existing price on this product
  const prices = await stripe.prices.list({
    product: productId,
    active: true,
    limit: 10,
  });

  const matchingPrice = prices.data.find(
    (p) =>
      p.unit_amount === config.amount &&
      p.currency === 'usd' &&
      (config.type === 'subscription'
        ? p.recurring?.interval === config.interval
        : p.type === 'one_time'),
  );

  if (matchingPrice) {
    console.log(`Found existing price: ${config.envVar}=${matchingPrice.id}`);
    return matchingPrice.id;
  }

  // Create new price
  const priceParams: Stripe.PriceCreateParams = {
    product: productId,
    unit_amount: config.amount,
    currency: 'usd',
  };

  if (config.type === 'subscription' && config.interval) {
    priceParams.recurring = { interval: config.interval };
  }

  const price = await stripe.prices.create(priceParams);
  console.log(`Created price: ${config.envVar}=${price.id}`);
  return price.id;
}

async function main() {
  console.log('Seeding Stripe products and prices...\n');

  const results: Record<string, string> = {};

  for (const config of PRODUCTS) {
    const priceId = await findOrCreateProduct(config);
    results[config.envVar] = priceId;
    if (config.frontendEnvVar) {
      results[config.frontendEnvVar] = priceId;
    }
  }

  console.log('\n--- Add these to your .env file ---\n');
  for (const [key, value] of Object.entries(results)) {
    console.log(`${key}=${value}`);
  }
}

main().catch((error: unknown) => {
  console.error('Stripe seed failed:', error);
  process.exit(1);
});
