/**
 * Vibefollow lifecycle email integration.
 *
 * Mirrors the MetaConversionsService pattern: a thin wrapper around the
 * @vibefollow/sdk client that fires identify + lifecycle events into the
 * Vibefollow API. All sends are fire-and-forget — if the upstream is
 * unreachable, we log + continue. StartClaw's own signup / billing
 * critical path must not 5xx on a Vibefollow outage.
 *
 * Configured via VIBEFOLLOW_API_KEY (required for the integration to
 * actually fire) and VIBEFOLLOW_BASE_URL (defaults to the public
 * api.vibefollow.com endpoint). When VIBEFOLLOW_API_KEY is unset, every
 * call no-ops so the service stays a safe drop-in across dev / staging /
 * production.
 */
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VibeFollow } from '@vibefollow/sdk';
import { AppConfig } from '../../config/configuration.js';

export interface IdentifyTraits {
  email: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  plan?: string;
  signupDate?: string;
  [k: string]: unknown;
}

export interface SignedUpTraits {
  email: string;
  name?: string;
  source?: string;
  plan?: string;
}

export interface SubscriptionChangedTraits {
  /** New plan tier the user transitioned TO (e.g. "Pro", "Enterprise"). */
  to: string;
  /** Previous plan tier, when known (helps Vibefollow distinguish upgrade vs downgrade). */
  from?: string;
  interval?: 'monthly' | 'yearly' | 'lifetime';
  /** Monthly recurring revenue in cents — used by Vibefollow's revenue segmentation. */
  mrr?: number;
}

export interface SubscriptionCancelledTraits {
  /** Optional reason — e.g. 'voluntary', 'payment_failed', 'tier_changed'. */
  reason?: string;
  /** ISO-8601 timestamp the cancellation takes effect. Defaults to now() on the Vibefollow side. */
  effectiveAt?: string;
}

export interface PaymentFailedTraits {
  reason?: string;
}

export interface FeatureUsedTraits {
  /** Short feature key — e.g. 'deployment_created', 'chat_started'. */
  feature: string;
  /** Optional running count of how many times this user has used the feature. */
  count?: number;
}

@Injectable()
export class VibefollowService {
  private readonly logger = new Logger(VibefollowService.name);
  private readonly client: VibeFollow | null;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    const apiKey = this.configService.get('vibefollow.apiKey', { infer: true });
    const baseUrl = this.configService.get('vibefollow.baseUrl', { infer: true });
    if (!apiKey) {
      this.logger.warn(
        'VIBEFOLLOW_API_KEY not set — Vibefollow lifecycle events will not be emitted',
      );
      this.client = null;
      return;
    }
    this.client = new VibeFollow({ apiKey, baseUrl });
    this.logger.log(`Vibefollow client initialised against ${baseUrl}`);
  }

  /** Upsert a user into Vibefollow. Safe to call multiple times. */
  async identify(userId: string, traits: IdentifyTraits): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.users.identify(userId, traits);
    } catch (error) {
      this.logger.warn(
        `vibefollow.identify failed for user=${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** Fire user_signed_up. Vibefollow's trigger engine evaluates this hourly. */
  async sendSignedUp(userId: string, traits: SignedUpTraits): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.users.identify(userId, {
        email: traits.email,
        name: traits.name,
      });
      await this.client.users.signedUp(userId, {
        plan: traits.plan,
        source: traits.source,
      });
    } catch (error) {
      this.logger.warn(
        `vibefollow.sendSignedUp failed for user=${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Fire subscription_changed. Maps cleanly onto Stripe webhook payloads —
   * called from billing.service.ts when a subscription is created, upgraded,
   * downgraded, or cancelled.
   */
  async sendSubscriptionChanged(
    userId: string,
    email: string,
    change: SubscriptionChangedTraits,
  ): Promise<void> {
    if (!this.client) return;
    try {
      // Identify is cheap; running it alongside ensures traits stay current.
      await this.client.users.identify(userId, { email, plan: change.to });
      await this.client.users.subscriptionChanged(userId, {
        to: change.to,
        from: change.from,
        interval: change.interval,
        mrr: change.mrr,
      });
    } catch (error) {
      this.logger.warn(
        `vibefollow.sendSubscriptionChanged failed for user=${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Fire subscription_cancelled. Distinct from subscription_changed to=canceled
   * so Vibefollow's churn / win-back sequences can trigger off this event
   * specifically without ambiguity vs an upgrade->downgrade transition.
   */
  async sendSubscriptionCancelled(
    userId: string,
    email: string,
    traits: SubscriptionCancelledTraits = {},
  ): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.users.identify(userId, { email });
      await this.client.users.subscriptionCancelled(userId, {
        reason: traits.reason,
        effectiveAt: traits.effectiveAt,
      });
    } catch (error) {
      this.logger.warn(
        `vibefollow.sendSubscriptionCancelled failed for user=${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Fire payment_failed. Maps onto Stripe's invoice.payment_failed webhook
   * and feeds Vibefollow's dunning sequence (recover-the-card emails).
   */
  async sendPaymentFailed(
    userId: string,
    email: string,
    traits: PaymentFailedTraits = {},
  ): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.users.identify(userId, { email });
      await this.client.users.paymentFailed(userId, {
        reason: traits.reason,
      });
    } catch (error) {
      this.logger.warn(
        `vibefollow.sendPaymentFailed failed for user=${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Fire feature_used. Used for activation moments — first deployment, first
   * chat session, first integration. Vibefollow uses these to retarget
   * lifecycle drafts to "you haven't tried X yet" segments.
   */
  async sendFeatureUsed(
    userId: string,
    email: string | undefined,
    traits: FeatureUsedTraits,
  ): Promise<void> {
    if (!this.client) return;
    try {
      if (email) {
        await this.client.users.identify(userId, { email });
      }
      await this.client.users.featureUsed(userId, {
        feature: traits.feature,
        count: traits.count,
      });
    } catch (error) {
      this.logger.warn(
        `vibefollow.sendFeatureUsed failed for user=${userId} feature=${traits.feature}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
