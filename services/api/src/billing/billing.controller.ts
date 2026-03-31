import { BadRequestException, Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import type { User } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { extractClientIp } from '../common/extract-client-ip.js';
import { ApiResponseDto } from '../common/dto/api-response.dto.js';
import { BillingService } from './billing.service.js';
import { CreateCheckoutDto } from './dto/create-checkout.dto.js';
import { CreateTopupDto } from './dto/create-topup.dto.js';
import { CheckoutResponseDto } from './dto/checkout-response.dto.js';
import { PortalResponseDto } from './dto/portal-response.dto.js';
import { PaymentMethodResponseDto } from './dto/payment-method-response.dto.js';
import { InstantTopupResponseDto } from './dto/instant-topup-response.dto.js';

@ApiTags('billing')
@Controller('billing')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Post('checkout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create Stripe checkout session' })
  @ApiResponse({ status: 201, type: CheckoutResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async createCheckout(
    @Body() dto: CreateCheckoutDto,
    @CurrentUser() user: User,
    @Req() req: Request,
  ): Promise<ApiResponseDto<CheckoutResponseDto>> {
    const url = await this.billingService.createCheckoutSession(
      user.id,
      dto.priceId,
      dto.deploymentId,
      {
        fbp: dto.fbp,
        fbc: dto.fbc,
        clientIp: extractClientIp(req),
        userAgent: req.get('user-agent'),
        eventSourceUrl: dto.eventSourceUrl,
        gaClientId: dto.gaClientId,
        gaSessionId: dto.gaSessionId,
        gclid: dto.gclid,
      },
      {
        utm_source: dto.utm_source,
        utm_medium: dto.utm_medium,
        utm_campaign: dto.utm_campaign,
        utm_term: dto.utm_term,
        utm_content: dto.utm_content,
      },
      dto.type === 'pool' ? 'pool' : undefined,
    );
    return ApiResponseDto.ok(CheckoutResponseDto.fromUrl(url));
  }

  @Post('topup')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create top-up credit checkout session' })
  @ApiResponse({ status: 201, type: CheckoutResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async createTopup(
    @Body() dto: CreateTopupDto,
    @CurrentUser() user: User,
    @Req() req: Request,
  ): Promise<ApiResponseDto<CheckoutResponseDto>> {
    const url = await this.billingService.createTopupCheckoutSession(
      user.id,
      dto.amount,
      dto.deploymentId,
      {
        fbp: dto.fbp,
        fbc: dto.fbc,
        clientIp: extractClientIp(req),
        userAgent: req.get('user-agent'),
        gaClientId: dto.gaClientId,
        gaSessionId: dto.gaSessionId,
        gclid: dto.gclid,
      },
    );
    return ApiResponseDto.ok(CheckoutResponseDto.fromUrl(url));
  }

  @Post('portal')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create Stripe customer portal session' })
  @ApiResponse({ status: 201, type: PortalResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async createPortal(@CurrentUser() user: User): Promise<ApiResponseDto<PortalResponseDto>> {
    const url = await this.billingService.createPortalSession(user.id);
    return ApiResponseDto.ok(PortalResponseDto.fromUrl(url));
  }

  @Get('payment-methods')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List saved payment methods' })
  @ApiResponse({ status: 200, type: [PaymentMethodResponseDto] })
  @ApiResponse({ status: 401 })
  async getPaymentMethods(
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<PaymentMethodResponseDto[]>> {
    const methods = await this.billingService.getPaymentMethods(user.id);
    return ApiResponseDto.ok(methods);
  }

  @Post('topup/instant')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Instant top-up using saved payment method' })
  @ApiResponse({ status: 201, type: InstantTopupResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async createInstantTopup(
    @Body() dto: CreateTopupDto,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<InstantTopupResponseDto>> {
    await this.billingService.createInstantTopup(user.id, dto.amount, dto.deploymentId, {
      gaClientId: dto.gaClientId,
      gaSessionId: dto.gaSessionId,
      gclid: dto.gclid,
    });
    const response = new InstantTopupResponseDto();
    response.charged = true;
    response.amount = dto.amount;
    return ApiResponseDto.ok(response);
  }

  @Post('webhook')
  @ApiOperation({ summary: 'Handle Stripe webhook events' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 400 })
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
  ): Promise<ApiResponseDto<{ received: boolean }>> {
    const signature = req.headers['stripe-signature'] as string;
    if (!req.rawBody) {
      throw new BadRequestException('Missing raw body for webhook verification');
    }
    await this.billingService.handleWebhookEvent(req.rawBody, signature);
    return ApiResponseDto.ok({ received: true });
  }
}
