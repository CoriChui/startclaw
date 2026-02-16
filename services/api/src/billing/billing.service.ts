import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { PrismaService } from '../prisma/prisma.service.js';
import { AppConfig } from '../config/configuration.js';

@Injectable()
export class BillingService {
  private readonly stripe: Stripe | null;
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    const secretKey = this.configService.get('stripe.secretKey', {
      infer: true,
    });
    this.stripe = secretKey ? new Stripe(secretKey) : null;
    if (!this.stripe) {
      this.logger.warn('Stripe secret key not configured — billing disabled');
    }
  }

  private getStripe(): Stripe {
    if (!this.stripe) {
      throw new BadRequestException('BILLING.STRIPE_ERROR');
    }
    return this.stripe;
  }

  /** Create a Stripe Checkout session for a subscription. */
  async createCheckoutSession(
    userId: string,
    priceId: string,
  ): Promise<string> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    let customerId = user.stripeCustomerId;

    if (!customerId) {
      const customer = await this.getStripe().customers.create({
        email: user.email,
        metadata: { userId: user.id },
      });
      customerId = customer.id;
      await this.prisma.user.update({
        where: { id: userId },
        data: { stripeCustomerId: customerId },
      });
    }

    const session = await this.getStripe().checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      success_url:
        (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001') +
        '/billing/success?session_id={CHECKOUT_SESSION_ID}',
      cancel_url:
        (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001') +
        '/billing/cancel',
      metadata: { userId },
    });

    if (!session.url) {
      throw new BadRequestException('BILLING.STRIPE_ERROR');
    }

    return session.url;
  }

  /** Create a Stripe Customer Portal session. */
  async createPortalSession(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (!user.stripeCustomerId) {
      throw new BadRequestException('BILLING.STRIPE_ERROR');
    }

    const session = await this.getStripe().billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url:
        (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001') +
        '/billing',
    });

    return session.url;
  }

  /** Verify and handle a Stripe webhook event. */
  async handleWebhookEvent(
    rawBody: Buffer,
    signature: string,
  ): Promise<void> {
    const webhookSecret = this.configService.get('stripe.webhookSecret', {
      infer: true,
    });

    let event: Stripe.Event;
    try {
      event = this.getStripe().webhooks.constructEvent(
        rawBody,
        signature,
        webhookSecret,
      );
    } catch {
      throw new BadRequestException('BILLING.WEBHOOK_VERIFICATION_FAILED');
    }

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.subscription) {
          const subscription = await this.getStripe().subscriptions.retrieve(
            session.subscription as string,
          );
          await this.upsertSubscription(subscription);
        }
        break;
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        await this.upsertSubscription(subscription);
        break;
      }
      default:
        this.logger.log(`Unhandled event type: ${event.type}`);
    }
  }

  /** Upsert subscription and update user plan in a transaction. */
  private async upsertSubscription(
    stripeSubscription: Stripe.Subscription,
  ): Promise<void> {
    const customerId =
      typeof stripeSubscription.customer === 'string'
        ? stripeSubscription.customer
        : stripeSubscription.customer.id;

    const user = await this.prisma.user.findFirst({
      where: { stripeCustomerId: customerId },
    });

    if (!user) {
      this.logger.warn(
        `No user found for Stripe customer ${customerId}`,
      );
      return;
    }

    const firstItem = stripeSubscription.items.data[0];
    const priceId = firstItem?.price.id ?? '';
    const plan = this.mapPriceIdToPlan(priceId, stripeSubscription.status);

    const periodStart = firstItem
      ? new Date(firstItem.current_period_start * 1000)
      : new Date();
    const periodEnd = firstItem
      ? new Date(firstItem.current_period_end * 1000)
      : new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.upsert({
        where: {
          stripeSubscriptionId: stripeSubscription.id,
        },
        create: {
          userId: user.id,
          stripeSubscriptionId: stripeSubscription.id,
          stripePriceId: priceId,
          status: stripeSubscription.status,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
        update: {
          stripePriceId: priceId,
          status: stripeSubscription.status,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { plan },
      });
    });
  }

  private mapPriceIdToPlan(
    priceId: string,
    status: string,
  ): 'FREE' | 'PRO' | 'ENTERPRISE' {
    if (status === 'canceled' || status === 'unpaid') {
      return 'FREE';
    }

    const proPriceId = this.configService.get('stripe.proPriceId', {
      infer: true,
    });
    const enterprisePriceId = this.configService.get(
      'stripe.enterprisePriceId',
      { infer: true },
    );

    if (priceId === proPriceId) return 'PRO';
    if (priceId === enterprisePriceId) return 'ENTERPRISE';
    return 'FREE';
  }
}
