import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import type { Prisma } from '@prisma/client';
import { ErrorCodes } from '@startclaw/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { AppConfig } from '../config/configuration.js';
import { DeploymentsService } from '../modules/deployments/deployments.service.js';
import { ActivityService } from '../modules/deployments/activity.service.js';
import { AdminBotService } from '../modules/admin-bot/admin-bot.service.js';
import { MetaConversionsService } from '../modules/meta/meta-conversions.service.js';
import type { MetaContextDto } from '../modules/meta/dto/meta-context.dto.js';
import { VibefollowService } from '../modules/vibefollow/vibefollow.service.js';
import { GA4Service } from '../modules/ga4/ga4.service.js';
import { GoogleAdsService } from '../modules/google-ads/google-ads.service.js';
import { BotPoolService } from '../modules/bot-pool/bot-pool.service.js';
import { SharedBotService } from '../modules/shared-bot/shared-bot.service.js';
import { encrypt } from '../common/crypto.js';

@Injectable()
export class BillingService {
  private readonly stripe: Stripe | null;
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly deploymentsService: DeploymentsService,
    private readonly activityService: ActivityService,
    private readonly adminBotService: AdminBotService,
    private readonly metaConversions: MetaConversionsService,
    private readonly vibefollow: VibefollowService,
    private readonly ga4Service: GA4Service,
    private readonly googleAdsService: GoogleAdsService,
    private readonly botPoolService: BotPoolService,
    private readonly sharedBotService: SharedBotService,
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
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.BILLING.STRIPE_ERROR, message: 'Stripe is not configured' }],
      });
    }
    return this.stripe;
  }

  private get frontendUrl(): string {
    return this.configService.get('frontendUrl', { infer: true });
  }

  /** Resolve or recreate a Stripe customer for the given user. */
  private async resolveStripeCustomer(user: {
    id: string;
    email: string;
    stripeCustomerId: string | null;
  }): Promise<string> {
    if (user.stripeCustomerId) {
      try {
        const existing = await this.getStripe().customers.retrieve(user.stripeCustomerId);
        if (!existing.deleted) return user.stripeCustomerId;
      } catch {
        this.logger.warn(
          `Stale Stripe customer ${user.stripeCustomerId} for user ${user.id} — recreating`,
        );
      }
    }
    const customer = await this.getStripe().customers.create({
      email: user.email,
      metadata: { userId: user.id },
    });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { stripeCustomerId: customer.id },
    });
    return customer.id;
  }

  /** Create a Stripe Checkout session for a new bot subscription. */
  async createCheckoutSession(
    userId: string,
    priceId: string,
    deploymentId?: string,
    meta?: MetaContextDto,
    utmParams?: Record<string, string | undefined>,
    type?: 'pool' | 'standard' | 'shared',
  ): Promise<string> {
    this.validatePriceId(priceId);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Idempotency guard: prevent users with an active shared subscription from being charged again.
    // Fixes the bug where users who paid but didn't complete Telegram pairing could be bounced
    // back to /activate and create a second checkout session.
    if (type === 'shared') {
      const existingSharedSub = await this.prisma.subscription.findFirst({
        where: {
          userId,
          deploymentId: null,
          status: { in: ['active', 'trialing'] },
        },
      });
      if (existingSharedSub) {
        this.logger.warn(
          `User ${userId} tried to create a second shared checkout but already has active subscription ${existingSharedSub.stripeSubscriptionId}`,
        );
        throw new BadRequestException({
          errors: [
            {
              code: ErrorCodes.BILLING.SUBSCRIPTION_ALREADY_ACTIVE,
              message:
                'You already have an active shared bot subscription. Open your dashboard to complete Telegram pairing.',
            },
          ],
        });
      }
    }

    const customerId = await this.resolveStripeCustomer(user);

    const metadata: Record<string, string> = { userId };
    if (deploymentId) {
      metadata.deploymentId = deploymentId;
    }
    if (type) {
      metadata.type = type;
    }
    metadata.planName = this.getPlanName(priceId);
    if (meta?.fbp) metadata.fbp = meta.fbp;
    if (meta?.fbc) metadata.fbc = meta.fbc;
    if (meta?.clientIp) metadata.clientIp = meta.clientIp;
    if (meta?.userAgent) metadata.userAgent = meta.userAgent;
    if (meta?.gaClientId) metadata.gaClientId = meta.gaClientId;
    if (meta?.gaSessionId) metadata.gaSessionId = meta.gaSessionId;
    if (meta?.gclid) metadata.gclid = meta.gclid;
    if (meta?.eventSourceUrl) metadata.eventSourceUrl = meta.eventSourceUrl;
    if (utmParams?.utm_source) metadata.utm_source = utmParams.utm_source;
    if (utmParams?.utm_medium) metadata.utm_medium = utmParams.utm_medium;
    if (utmParams?.utm_campaign) metadata.utm_campaign = utmParams.utm_campaign;
    if (utmParams?.utm_term) metadata.utm_term = utmParams.utm_term;
    if (utmParams?.utm_content) metadata.utm_content = utmParams.utm_content;

    const planPrice = this.getPlanPrice(priceId);
    const session = await this.getStripe().checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      phone_number_collection: { enabled: true },
      success_url: `${this.frontendUrl}/thank-you?checkout=success&session_id={CHECKOUT_SESSION_ID}&amount=${planPrice / 100}`,
      cancel_url: `${this.frontendUrl}/dashboard${deploymentId ? `?checkout=cancelled&deploymentId=${deploymentId}` : ''}`,
      metadata,
    });

    if (!session.url) {
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.BILLING.STRIPE_ERROR, message: 'Failed to create checkout session' },
        ],
      });
    }

    return session.url;
  }

  /** Create a Stripe Customer Portal session. */
  async createPortalSession(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const customerId = await this.resolveStripeCustomer(user);

    const session = await this.getStripe().billingPortal.sessions.create({
      customer: customerId,
      return_url: `${this.frontendUrl}/dashboard`,
    });

    return session.url;
  }

  /** Verify and handle a Stripe webhook event. */
  async handleWebhookEvent(rawBody: Buffer, signature: string): Promise<void> {
    const webhookSecret = this.configService.get('stripe.webhookSecret', {
      infer: true,
    });

    let event: Stripe.Event;
    try {
      event = this.getStripe().webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.WEBHOOK_VERIFICATION_FAILED,
            message: 'Webhook signature verification failed',
          },
        ],
      });
    }

    // Idempotency: skip already-processed events
    const existing = await this.prisma.stripeEvent.findUnique({
      where: { id: event.id },
    });
    if (existing) {
      this.logger.log(`Skipping already-processed event ${event.id}`);
      return;
    }

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;

        // Route top-up payments separately
        if (session.metadata?.type === 'topup') {
          this.logger.log(
            `Top-up checkout completed: amount=$${session.metadata.amount}, deployment=${session.metadata.deploymentId}`,
          );
          await this.handleTopupCompleted(session);
          break;
        }

        const subscriptionRef = session.subscription;
        this.logger.log(
          `Checkout completed: subscription=${typeof subscriptionRef === 'string' ? subscriptionRef : (subscriptionRef?.id ?? 'none')}, metadata=${JSON.stringify(session.metadata)}`,
        );
        if (subscriptionRef) {
          const subscriptionId =
            typeof subscriptionRef === 'string' ? subscriptionRef : subscriptionRef.id;
          const subscription = await this.getStripe().subscriptions.retrieve(subscriptionId);
          const checkoutUserId = session.metadata?.userId ?? undefined;
          let deploymentId = session.metadata?.deploymentId ?? undefined;

          this.logger.log(
            `Pool check: type=${session.metadata?.type}, userId=${checkoutUserId}, deploymentId=${deploymentId}`,
          );

          // Pool bot flow: reserve a bot and create deployment
          if (session.metadata?.type === 'pool' && checkoutUserId && !deploymentId) {
            const poolBot = await this.botPoolService.reserveBot(checkoutUserId);
            if (poolBot) {
              // Create deployment with pool bot token
              const deployment = await this.prisma.deployment.create({
                data: {
                  userId: checkoutUserId,
                  botName: 'Johnny',
                  platform: 'TELEGRAM',
                  platformToken: encrypt(
                    poolBot.token,
                    this.configService.get('encryptionKey', { infer: true }),
                  ),
                  model: 'claude',
                  status: 'PENDING_PAYMENT', // Will change to RUNNING after /start claim
                },
              });
              deploymentId = deployment.id;

              // Link pool bot to deployment
              await this.prisma.botPoolEntry.update({
                where: { id: poolBot.id },
                data: { deploymentId: deployment.id },
              });

              // Set up Telegram webhook for the pool bot to receive /start
              // Uses the configured telegramWebhookBaseUrl (production URL)
              try {
                await this.botPoolService.setupWebhook(poolBot.id, poolBot.token);
              } catch (e) {
                this.logger.warn(
                  `Webhook setup failed (non-blocking): ${e instanceof Error ? e.message : String(e)}`,
                );
              }

              this.logger.log(
                `Pool bot ${poolBot.username} reserved for user ${checkoutUserId}, deployment ${deploymentId}`,
              );
            } else {
              this.logger.error('Bot pool exhausted — no available bots for new subscriber');
            }
          }

          // Shared bot flow: generate pairing token
          if (session.metadata?.type === 'shared' && checkoutUserId) {
            this.logger.log(`Shared bot flow: generating pairing token for user ${checkoutUserId}`);
            try {
              await this.sharedBotService.generatePairingToken(checkoutUserId);
              this.logger.log(`Shared bot pairing token generated for user ${checkoutUserId}`);
            } catch (e) {
              this.logger.error(
                `Failed to generate shared bot pairing token: ${e instanceof Error ? e.message : String(e)}`,
              );
            }
          }

          await this.upsertSubscription(
            subscription,
            deploymentId,
            checkoutUserId,
            session.metadata?.type === 'shared',
          );

          // Copy tracking metadata to subscription so Zapier can read it
          const trackingMeta: Record<string, string> = {};
          if (session.metadata?.gclid) trackingMeta.gclid = session.metadata.gclid;
          if (session.metadata?.utm_source) trackingMeta.utm_source = session.metadata.utm_source;
          if (session.metadata?.utm_medium) trackingMeta.utm_medium = session.metadata.utm_medium;
          if (session.metadata?.utm_campaign)
            trackingMeta.utm_campaign = session.metadata.utm_campaign;
          if (Object.keys(trackingMeta).length > 0) {
            await this.getStripe().subscriptions.update(subscriptionId, {
              metadata: trackingMeta,
            });
          }

          // Send Subscribe event to Meta Conversions API
          if (checkoutUserId) {
            const subscriber = await this.prisma.user.findUnique({
              where: { id: checkoutUserId },
            });
            if (subscriber) {
              const nameParts = subscriber.name?.trim().split(/\s+/) ?? [];
              const custDetails = session.customer_details;
              const addr = custDetails?.address;
              void this.metaConversions.sendSubscribeEvent({
                email: subscriber.email,
                userId: subscriber.id,
                valueCents: session.amount_total ?? 0,
                currency: session.currency ?? 'usd',
                eventId: session.id,
                contentName: session.metadata?.planName,
                firstName: nameParts[0],
                lastName: nameParts.length > 1 ? nameParts.slice(1).join(' ') : undefined,
                phone: custDetails?.phone ?? undefined,
                country: addr?.country ?? undefined,
                city: addr?.city ?? undefined,
                state: addr?.state ?? undefined,
                zip: addr?.postal_code ?? undefined,
                fbp: session.metadata?.fbp,
                fbc: session.metadata?.fbc,
                clientIp: session.metadata?.clientIp,
                userAgent: session.metadata?.userAgent,
                utm_source: session.metadata?.utm_source,
                utm_medium: session.metadata?.utm_medium,
                utm_campaign: session.metadata?.utm_campaign,
                utm_term: session.metadata?.utm_term,
                utm_content: session.metadata?.utm_content,
                eventSourceUrl: session.metadata?.eventSourceUrl,
              });

              // GA4 Measurement Protocol — server-side purchase event
              void this.ga4Service.sendPurchaseEvent({
                clientId: session.metadata?.gaClientId || subscriber.id,
                userId: subscriber.id,
                transactionId: session.id,
                valueCents: session.amount_total ?? 0,
                currency: session.currency ?? 'usd',
                contentName: session.metadata?.planName,
                sessionId: session.metadata?.gaSessionId,
              });

              // Vibefollow — subscription_changed feeds the autopilot
              // upgrade / downgrade triggers and unlocks plan-aware
              // copy in the next lifecycle drafts.
              void this.vibefollow.sendSubscriptionChanged(subscriber.id, subscriber.email, {
                to: session.metadata?.planName ?? 'unknown',
                mrr: session.amount_total ?? 0,
              });

              // Google Ads — server-side click conversion upload
              void this.googleAdsService.uploadClickConversion({
                gclid: session.metadata?.gclid,
                email: subscriber.email,
                transactionId: session.id,
                valueCents: session.amount_total ?? 0,
                currency: session.currency ?? 'usd',
              });
            }
          }

          // Auto-start container for new deployments after successful checkout
          // Skip for pool bots — they start after user presses /start in Telegram
          // Skip for shared bots — no dedicated container, uses shared bot runtime
          if (
            deploymentId &&
            session.metadata?.type !== 'pool' &&
            session.metadata?.type !== 'shared'
          ) {
            const deployment = await this.prisma.deployment.findUnique({
              where: { id: deploymentId },
            });
            if (
              deployment &&
              (deployment.status === 'PENDING_PAYMENT' ||
                deployment.status === 'DEPLOYING' ||
                deployment.status === 'FAILED') &&
              !deployment.containerId
            ) {
              try {
                await this.deploymentsService.restart(deployment.userId, deploymentId);
                this.logger.log(
                  `Auto-started container for deployment ${deploymentId} after checkout`,
                );
                await this.activityService.logEvent(
                  deploymentId,
                  'STARTED',
                  'Container auto-started after payment',
                );

                const user = await this.prisma.user.findUnique({
                  where: { id: deployment.userId },
                });
                void this.adminBotService.notifyNewBot(
                  deployment.botName,
                  deployment.platform,
                  user?.email ?? 'unknown',
                );
              } catch (error) {
                this.logger.error(
                  `Failed to auto-start deployment ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
                );
              }
            }
          }
        }
        break;
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        // Only update if we already have this subscription (created via checkout.session.completed)
        const existing = await this.prisma.subscription.findUnique({
          where: { stripeSubscriptionId: subscription.id },
        });
        if (existing) {
          await this.upsertSubscription(subscription);
          // Fire subscription_changed into Vibefollow on every Stripe
          // mutation — covers upgrades, downgrades, cancellations,
          // pauses, plan switches. Vibefollow's autopilot reads this
          // to retarget lifecycle copy at the new plan tier.
          const subscriber = await this.prisma.user.findUnique({
            where: { id: existing.userId },
          });
          if (subscriber) {
            // subscription_changed for every Stripe mutation; on cancel
            // we ALSO fire the dedicated subscription_cancelled so
            // Vibefollow's churn/win-back sequence can trigger on the
            // narrower event without re-parsing to=='canceled'.
            const isCancel =
              event.type === 'customer.subscription.deleted' || subscription.status === 'canceled';
            void this.vibefollow.sendSubscriptionChanged(subscriber.id, subscriber.email, {
              to: isCancel ? 'canceled' : this.getPlanName(existing.stripePriceId),
            });
            if (isCancel) {
              void this.vibefollow.sendSubscriptionCancelled(subscriber.id, subscriber.email, {
                reason: subscription.cancellation_details?.reason ?? 'voluntary',
                effectiveAt: subscription.canceled_at
                  ? new Date(subscription.canceled_at * 1000).toISOString()
                  : undefined,
              });
            }
          }
        } else {
          this.logger.log(
            `Skipping ${event.type} for ${subscription.id} — not yet created via checkout`,
          );
        }
        break;
      }
      case 'invoice.paid': {
        const invoice = event.data.object;
        const subscriptionId = this.extractSubscriptionIdFromInvoice(invoice);
        if (subscriptionId) {
          // Only update if subscription already exists in our DB
          const existing = await this.prisma.subscription.findUnique({
            where: { stripeSubscriptionId: subscriptionId },
          });
          if (existing) {
            const subscription = await this.getStripe().subscriptions.retrieve(subscriptionId);

            // Update period and reset bonus credits atomically to prevent
            // bonus credits persisting into a new period on partial failure.
            await this.prisma.$transaction(async (tx) => {
              await this.upsertSubscriptionInTx(tx, subscription);

              // Re-read inside transaction to avoid race with concurrent top-up webhooks
              const current = await tx.subscription.findUnique({
                where: { id: existing.id },
                select: { bonusLimitUsd: true },
              });
              if (current && current.bonusLimitUsd > 0) {
                await tx.subscription.update({
                  where: { id: existing.id },
                  data: { bonusLimitUsd: 0 },
                });
                this.logger.log(
                  `Reset bonus credits for subscription ${existing.id} (was $${current.bonusLimitUsd})`,
                );
              }
            });
          }
        }
        break;
      }
      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        const customerId =
          typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
        if (customerId) {
          this.logger.warn(`Payment failed for customer ${customerId}, invoice ${invoice.id}`);
          // Fire payment_failed into Vibefollow so the dunning sequence
          // can pick the user up before Stripe automatically retries +
          // eventually cancels the subscription.
          const sub = await this.prisma.subscription.findFirst({
            where: { stripeSubscriptionId: this.extractSubscriptionIdFromInvoice(invoice) ?? '' },
          });
          if (sub) {
            const failedUser = await this.prisma.user.findUnique({ where: { id: sub.userId } });
            if (failedUser) {
              void this.vibefollow.sendPaymentFailed(failedUser.id, failedUser.email, {
                reason: invoice.last_finalization_error?.message ?? 'card_declined',
              });
            }
          }
        }
        break;
      }
      default:
        this.logger.log(`Unhandled event type: ${event.type}`);
    }

    // Mark event as processed
    await this.prisma.stripeEvent.create({ data: { id: event.id } });
  }

  /** Upsert subscription linked to a specific deployment. */
  private async upsertSubscription(
    stripeSubscription: Stripe.Subscription,
    deploymentId?: string,
    checkoutUserId?: string,
    isShared?: boolean,
  ): Promise<void> {
    const customerId =
      typeof stripeSubscription.customer === 'string'
        ? stripeSubscription.customer
        : stripeSubscription.customer.id;

    const user = await this.prisma.user.findFirst({
      where: { stripeCustomerId: customerId },
    });

    if (!user) {
      this.logger.warn(`No user found for Stripe customer ${customerId}`);
      return;
    }

    const firstItem = stripeSubscription.items.data[0];
    const priceId = firstItem?.price.id ?? '';

    // Period fields may live on subscription or item depending on Stripe API version
    const sub = stripeSubscription as unknown as Record<string, unknown>;
    const item = firstItem as unknown as Record<string, unknown> | undefined;
    const periodStartRaw = (item?.['current_period_start'] ?? sub['current_period_start']) as
      | number
      | undefined;
    const periodEndRaw = (item?.['current_period_end'] ?? sub['current_period_end']) as
      | number
      | undefined;
    const periodStart = periodStartRaw ? new Date(periodStartRaw * 1000) : new Date();
    const periodEnd = periodEndRaw ? new Date(periodEndRaw * 1000) : new Date();

    // Newer Stripe API versions use cancel_at (timestamp) instead of cancel_at_period_end (boolean)
    const cancelAt = stripeSubscription.cancel_at
      ? new Date(stripeSubscription.cancel_at * 1000)
      : null;
    const isCanceling = stripeSubscription.cancel_at_period_end || cancelAt !== null;

    // Try to find existing subscription by stripeSubscriptionId
    const existingSub = await this.prisma.subscription.findUnique({
      where: { stripeSubscriptionId: stripeSubscription.id },
    });

    if (existingSub) {
      // Update existing subscription
      await this.prisma.subscription.update({
        where: { stripeSubscriptionId: stripeSubscription.id },
        data: {
          stripePriceId: priceId,
          status: stripeSubscription.status,
          cancelAtPeriodEnd: isCanceling,
          cancelAt,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
      });

      // Subscription canceled → release pool bot + remove deployment
      if (stripeSubscription.status === 'canceled' || stripeSubscription.status === 'unpaid') {
        this.logger.log(
          `Subscription canceled for deployment ${existingSub.deploymentId} — removing deployment`,
        );

        // Release pool bot back to AVAILABLE if this deployment had one
        if (existingSub.deploymentId) {
          try {
            await this.prisma.botPoolEntry.updateMany({
              where: { deploymentId: existingSub.deploymentId },
              data: {
                status: 'AVAILABLE',
                deploymentId: null,
                reservedFor: null,
                reservedAt: null,
                claimedAt: null,
              },
            });
          } catch (e) {
            this.logger.warn(
              `Failed to release pool bot for deployment ${existingSub.deploymentId}: ${e instanceof Error ? e.message : String(e)}`,
            );
          }
        }

        // Revoke shared bot pairing if user has one
        try {
          await this.sharedBotService.revokePairing(user.id);
        } catch (e) {
          this.logger.warn(
            `Failed to revoke shared bot pairing for user ${user.id}: ${e instanceof Error ? e.message : String(e)}`,
          );
        }

        if (existingSub.deploymentId) {
          try {
            await this.deploymentsService.remove(user.id, existingSub.deploymentId);
          } catch {
            this.logger.warn(
              `Failed to remove deployment ${existingSub.deploymentId} on cancellation`,
            );
            // remove() already deletes the subscription record; only clean up here if remove() failed
            await this.prisma.subscription.deleteMany({
              where: { id: existingSub.id },
            });
          }
        } else {
          // Shared bot subscription — no deployment to remove, just delete the subscription record
          await this.prisma.subscription.deleteMany({
            where: { id: existingSub.id },
          });
        }
      }
    } else if (deploymentId) {
      // New subscription — link to deployment from checkout metadata
      await this.prisma.subscription.create({
        data: {
          userId: user.id,
          deploymentId,
          stripeSubscriptionId: stripeSubscription.id,
          stripePriceId: priceId,
          status: stripeSubscription.status,
          cancelAtPeriodEnd: isCanceling,
          cancelAt,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
      });
    } else if (checkoutUserId) {
      // For shared bot purchases, skip the unlinked-deployment fallback — always create
      // a subscription with deploymentId=null so the shared bot dashboard can find it.
      const unlinkedDeployment =
        !isShared &&
        (await this.prisma.deployment.findFirst({
          where: {
            userId: checkoutUserId,
            subscription: null,
          },
          orderBy: { createdAt: 'desc' },
        }));

      if (unlinkedDeployment) {
        await this.prisma.subscription.create({
          data: {
            userId: user.id,
            deploymentId: unlinkedDeployment.id,
            stripeSubscriptionId: stripeSubscription.id,
            stripePriceId: priceId,
            status: stripeSubscription.status,
            cancelAtPeriodEnd: isCanceling,
            cancelAt,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
          },
        });
      } else {
        // Shared bot user — create subscription without deployment
        await this.prisma.subscription.create({
          data: {
            userId: user.id,
            stripeSubscriptionId: stripeSubscription.id,
            stripePriceId: priceId,
            status: stripeSubscription.status,
            cancelAtPeriodEnd: isCanceling,
            cancelAt,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
          },
        });
        this.logger.log(`Shared bot subscription created for user ${user.id}`);
      }
    } else {
      this.logger.warn(
        `Cannot create subscription ${stripeSubscription.id}: no deploymentId and no existing record`,
      );
    }
  }

  /** Update an existing subscription inside a Prisma interactive transaction. */
  private async upsertSubscriptionInTx(
    tx: Prisma.TransactionClient,
    stripeSubscription: Stripe.Subscription,
  ): Promise<void> {
    const firstItem = stripeSubscription.items.data[0];
    const priceId = firstItem?.price.id ?? '';

    const sub = stripeSubscription as unknown as Record<string, unknown>;
    const item = firstItem as unknown as Record<string, unknown> | undefined;
    const periodStartRaw = (item?.['current_period_start'] ?? sub['current_period_start']) as
      | number
      | undefined;
    const periodEndRaw = (item?.['current_period_end'] ?? sub['current_period_end']) as
      | number
      | undefined;
    const periodStart = periodStartRaw ? new Date(periodStartRaw * 1000) : new Date();
    const periodEnd = periodEndRaw ? new Date(periodEndRaw * 1000) : new Date();

    const cancelAt = stripeSubscription.cancel_at
      ? new Date(stripeSubscription.cancel_at * 1000)
      : null;
    const isCanceling = stripeSubscription.cancel_at_period_end || cancelAt !== null;

    await tx.subscription.update({
      where: { stripeSubscriptionId: stripeSubscription.id },
      data: {
        stripePriceId: priceId,
        status: stripeSubscription.status,
        cancelAtPeriodEnd: isCanceling,
        cancelAt,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      },
    });
  }

  /** Extract subscription ID from an invoice (Stripe SDK v20+ uses parent.subscription_details). */
  private extractSubscriptionIdFromInvoice(invoice: Stripe.Invoice): string | null {
    const subRef = invoice.parent?.subscription_details?.subscription;
    if (!subRef) return null;
    return typeof subRef === 'string' ? subRef : subRef.id;
  }

  /** Create a Stripe Checkout session for a one-time top-up credit purchase. */
  async createTopupCheckoutSession(
    userId: string,
    amount: 5 | 10 | 20,
    deploymentId: string | undefined,
    meta?: MetaContextDto,
  ): Promise<string> {
    // Validate deployment has active subscription
    const subscription = deploymentId
      ? await this.prisma.subscription.findUnique({ where: { deploymentId } })
      : await this.prisma.subscription.findFirst({
          where: { userId, deploymentId: null },
        });
    if (!subscription || subscription.userId !== userId) {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.NO_ACTIVE_SUBSCRIPTION,
            message: 'No active subscription for this deployment',
          },
        ],
      });
    }
    if (subscription.status !== 'active') {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.SUBSCRIPTION_NOT_ACTIVE,
            message: 'Subscription is not active',
          },
        ],
      });
    }

    const priceId = this.getTopupPriceId(amount);

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const customerId = await this.resolveStripeCustomer(user);

    const topupMetadata: Record<string, string> = {
      type: 'topup',
      userId,
      amount: String(amount),
    };
    if (deploymentId) topupMetadata.deploymentId = deploymentId;
    if (meta?.fbp) topupMetadata.fbp = meta.fbp;
    if (meta?.fbc) topupMetadata.fbc = meta.fbc;
    if (meta?.clientIp) topupMetadata.clientIp = meta.clientIp;
    if (meta?.userAgent) topupMetadata.userAgent = meta.userAgent;
    if (meta?.gaClientId) topupMetadata.gaClientId = meta.gaClientId;
    if (meta?.gaSessionId) topupMetadata.gaSessionId = meta.gaSessionId;
    if (meta?.gclid) topupMetadata.gclid = meta.gclid;

    const session = await this.getStripe().checkout.sessions.create({
      customer: customerId,
      mode: 'payment',
      line_items: [{ price: priceId, quantity: 1 }],
      phone_number_collection: { enabled: true },
      success_url: `${this.frontendUrl}/thank-you?checkout=topup_success&session_id={CHECKOUT_SESSION_ID}&amount=${amount}`,
      cancel_url: `${this.frontendUrl}/dashboard`,
      metadata: topupMetadata,
    });

    if (!session.url) {
      throw new BadRequestException({
        errors: [
          { code: ErrorCodes.BILLING.STRIPE_ERROR, message: 'Failed to create checkout session' },
        ],
      });
    }

    return session.url;
  }

  /** Handle completed top-up payment — increment bonus limit and auto-restart stopped bot. */
  private async handleTopupCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const { deploymentId, amount, userId } = session.metadata ?? {};
    if (!amount || !userId) {
      this.logger.warn('Top-up session missing metadata');
      return;
    }

    const numericAmount = parseFloat(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      this.logger.error(`Invalid top-up amount in metadata: "${amount}"`);
      return;
    }

    if (deploymentId) {
      await this.prisma.subscription.update({
        where: { deploymentId },
        data: { bonusLimitUsd: { increment: numericAmount } },
      });
      this.logger.log(`Top-up $${numericAmount} applied to deployment ${deploymentId}`);
      await this.activityService.logEvent(
        deploymentId,
        'TOPUP',
        `$${numericAmount} top-up credits added`,
      );
    } else {
      // Shared bot subscription — look up by userId with no deploymentId
      await this.prisma.subscription.updateMany({
        where: { userId, deploymentId: null },
        data: { bonusLimitUsd: { increment: numericAmount } },
      });
      this.logger.log(
        `Top-up $${numericAmount} applied to shared bot subscription for user ${userId}`,
      );
    }

    // Send Purchase event to Meta Conversions API for top-up revenue
    const buyer = await this.prisma.user.findUnique({ where: { id: userId } });
    if (buyer) {
      const nameParts = buyer.name?.trim().split(/\s+/) ?? [];
      const custDetails = session.customer_details;
      const addr = custDetails?.address;
      void this.metaConversions.sendPurchaseEvent({
        email: buyer.email,
        userId: buyer.id,
        valueCents: numericAmount * 100,
        currency: 'usd',
        eventId: session.id,
        contentName: `topup_$${numericAmount}`,
        firstName: nameParts[0],
        lastName: nameParts.length > 1 ? nameParts.slice(1).join(' ') : undefined,
        phone: custDetails?.phone ?? undefined,
        country: addr?.country ?? undefined,
        city: addr?.city ?? undefined,
        state: addr?.state ?? undefined,
        zip: addr?.postal_code ?? undefined,
        fbp: session.metadata?.fbp,
        fbc: session.metadata?.fbc,
        clientIp: session.metadata?.clientIp,
        userAgent: session.metadata?.userAgent,
      });

      // GA4 Measurement Protocol — server-side purchase event for top-up
      void this.ga4Service.sendPurchaseEvent({
        clientId: session.metadata?.gaClientId || buyer.id,
        userId: buyer.id,
        transactionId: session.id,
        valueCents: numericAmount * 100,
        currency: 'usd',
        contentName: `topup_$${numericAmount}`,
        sessionId: session.metadata?.gaSessionId,
      });

      // Google Ads — server-side click conversion for top-up
      void this.googleAdsService.uploadClickConversion({
        gclid: session.metadata?.gclid,
        email: buyer.email,
        transactionId: session.id,
        valueCents: numericAmount * 100,
        currency: 'usd',
      });
    }

    // Auto-restart bot if it was stopped due to usage limit (only for deployments, not shared bot)
    if (deploymentId) {
      const deployment = await this.prisma.deployment.findUnique({
        where: { id: deploymentId },
      });
      if (deployment?.status === 'STOPPED') {
        try {
          await this.deploymentsService.restart(userId, deploymentId);
          this.logger.log(`Auto-restarted deployment ${deploymentId} after top-up`);
        } catch (error) {
          this.logger.warn(
            `Failed to auto-restart deployment ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
  }

  /** List saved payment methods for a user. */
  async getPaymentMethods(
    userId: string,
  ): Promise<{ id: string; brand: string; last4: string; expMonth: number; expYear: number }[]> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.stripeCustomerId) return [];

    try {
      const methods = await this.getStripe().customers.listPaymentMethods(user.stripeCustomerId, {
        type: 'card',
        limit: 10,
      });

      return methods.data.map((pm) => ({
        id: pm.id,
        brand: pm.card?.brand ?? 'unknown',
        last4: pm.card?.last4 ?? '****',
        expMonth: pm.card?.exp_month ?? 0,
        expYear: pm.card?.exp_year ?? 0,
      }));
    } catch (error) {
      this.logger.warn(
        `Failed to list payment methods: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  /** Charge a saved payment method for an instant top-up (no redirect). */
  async createInstantTopup(
    userId: string,
    amount: 5 | 10 | 20,
    deploymentId: string | undefined,
    meta?: MetaContextDto,
  ): Promise<void> {
    // Validate deployment has active subscription
    const subscription = deploymentId
      ? await this.prisma.subscription.findUnique({ where: { deploymentId } })
      : await this.prisma.subscription.findFirst({
          where: { userId, deploymentId: null },
        });
    if (!subscription || subscription.userId !== userId) {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.NO_ACTIVE_SUBSCRIPTION,
            message: 'No active subscription for this deployment',
          },
        ],
      });
    }
    if (subscription.status !== 'active') {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.SUBSCRIPTION_NOT_ACTIVE,
            message: 'Subscription is not active',
          },
        ],
      });
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.stripeCustomerId) {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.NO_PAYMENT_METHOD,
            message: 'No payment method on file',
          },
        ],
      });
    }

    // Get saved payment methods
    const methods = await this.getStripe().customers.listPaymentMethods(user.stripeCustomerId, {
      type: 'card',
      limit: 1,
    });
    const paymentMethod = methods.data[0];
    if (!paymentMethod) {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.NO_PAYMENT_METHOD,
            message: 'No payment method on file. Please add a card first.',
          },
        ],
      });
    }

    // Create and confirm PaymentIntent server-side
    const intentMetadata: Record<string, string> = {
      type: 'topup',
      userId,
      amount: String(amount),
    };
    if (deploymentId) intentMetadata.deploymentId = deploymentId;

    const paymentIntent = await this.getStripe().paymentIntents.create({
      amount: amount * 100,
      currency: 'usd',
      customer: user.stripeCustomerId,
      payment_method: paymentMethod.id,
      confirm: true,
      off_session: true,
      description: `Top-up $${amount} credits`,
      metadata: intentMetadata,
    });

    if (
      paymentIntent.status === 'requires_action' ||
      paymentIntent.status === 'requires_confirmation'
    ) {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.PAYMENT_REQUIRES_ACTION,
            message:
              'Payment requires additional authentication. Please use the standard checkout.',
          },
        ],
      });
    }

    if (paymentIntent.status !== 'succeeded') {
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.BILLING.STRIPE_ERROR, message: 'Payment failed' }],
      });
    }

    // Apply top-up credits (use subscription id resolved above)
    await this.prisma.subscription.update({
      where: { id: subscription.id },
      data: { bonusLimitUsd: { increment: amount } },
    });

    this.logger.log(
      `Instant top-up $${amount} applied to subscription ${subscription.id}${deploymentId ? ` (deployment ${deploymentId})` : ' (shared bot)'}`,
    );
    if (deploymentId) {
      await this.activityService.logEvent(
        deploymentId,
        'TOPUP',
        `$${amount} top-up credits added (instant)`,
      );
    }

    // Fire analytics events
    if (user) {
      void this.ga4Service.sendPurchaseEvent({
        clientId: meta?.gaClientId || user.id,
        userId: user.id,
        transactionId: paymentIntent.id,
        valueCents: amount * 100,
        currency: 'usd',
        contentName: `topup_$${amount}`,
        sessionId: meta?.gaSessionId,
      });

      void this.googleAdsService.uploadClickConversion({
        gclid: meta?.gclid,
        email: user.email,
        transactionId: paymentIntent.id,
        valueCents: amount * 100,
        currency: 'usd',
      });
    }

    // Auto-restart bot if stopped due to usage limit (only for deployments, not shared bot)
    if (deploymentId) {
      const deployment = await this.prisma.deployment.findUnique({
        where: { id: deploymentId },
      });
      if (deployment?.status === 'STOPPED') {
        try {
          await this.deploymentsService.restart(userId, deploymentId);
          this.logger.log(`Auto-restarted deployment ${deploymentId} after instant top-up`);
        } catch (error) {
          this.logger.warn(
            `Failed to auto-restart deployment ${deploymentId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
  }

  /** Get the Stripe price ID for a given top-up amount. */
  private getTopupPriceId(amount: 5 | 10 | 20): string {
    const priceMap: Record<number, string> = {
      5: this.configService.get('stripe.topup5PriceId', { infer: true }),
      10: this.configService.get('stripe.topup10PriceId', { infer: true }),
      20: this.configService.get('stripe.topup20PriceId', { infer: true }),
    };
    const priceId = priceMap[amount];
    if (!priceId) {
      throw new BadRequestException({
        errors: [
          {
            code: ErrorCodes.BILLING.INVALID_TOPUP_AMOUNT,
            message: 'Invalid top-up amount',
          },
        ],
      });
    }
    return priceId;
  }

  /** Resolve a Stripe price ID to a human-readable plan name. */
  private getPlanName(priceId: string): string {
    const proPriceId = this.configService.get('stripe.proPriceId', { infer: true });
    if (priceId === proPriceId) return 'Pro';
    return 'Subscription';
  }

  /** Resolve a Stripe price ID to the plan price in cents. */
  private getPlanPrice(_priceId: string): number {
    return 1500;
  }

  /** Validate that the price ID matches a known plan. */
  private validatePriceId(priceId: string): void {
    const proPriceId = this.configService.get('stripe.proPriceId', { infer: true });
    const allowedPriceIds = [proPriceId].filter(Boolean);

    if (!allowedPriceIds.includes(priceId)) {
      this.logger.error(
        `Invalid priceId: received="${priceId}", allowed=${JSON.stringify(allowedPriceIds)}`,
      );
      throw new BadRequestException({
        errors: [{ code: ErrorCodes.BILLING.INVALID_PLAN, message: 'Invalid subscription plan' }],
      });
    }
  }
}
