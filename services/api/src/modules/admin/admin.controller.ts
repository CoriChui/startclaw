import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { DeploymentsService } from '../deployments/deployments.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AdminDeploymentResponseDto } from './dto/admin-deployment-response.dto.js';
import { SetBonusCreditsDto } from './dto/set-bonus-credits.dto.js';

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly deploymentsService: DeploymentsService,
    private readonly prisma: PrismaService,
  ) {}

  private assertAdmin(user: User): void {
    if (user.role !== 'ADMIN') {
      throw new ForbiddenException({
        errors: [{ code: 'AUTH.FORBIDDEN', message: 'Admin access required' }],
      });
    }
  }

  @Get('deployments')
  @ApiOperation({ summary: 'List all deployments (admin)' })
  @ApiResponse({ status: 200, type: [AdminDeploymentResponseDto] })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  async listDeployments(
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @Query('search') search: string | undefined,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<AdminDeploymentResponseDto[]>> {
    this.assertAdmin(user);
    const clampedLimit = Math.min(limit, 100);

    const where = search?.trim()
      ? {
          OR: [
            { botName: { contains: search.trim(), mode: 'insensitive' as const } },
            { user: { email: { contains: search.trim(), mode: 'insensitive' as const } } },
            { user: { name: { contains: search.trim(), mode: 'insensitive' as const } } },
          ],
        }
      : undefined;

    const [deployments, total] = await Promise.all([
      this.prisma.deployment.findMany({
        where,
        include: { user: true },
        skip: offset,
        take: clampedLimit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.deployment.count({ where }),
    ]);

    const mapped = deployments.map(AdminDeploymentResponseDto.fromEntity);
    return ApiResponseDto.paginated(mapped, total, offset, clampedLimit);
  }

  @Post('deployments/:id/restart')
  @ApiOperation({ summary: 'Restart any deployment (admin)' })
  @ApiResponse({ status: 200, type: AdminDeploymentResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  @ApiResponse({ status: 404 })
  async restartDeployment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<AdminDeploymentResponseDto>> {
    this.assertAdmin(user);
    await this.deploymentsService.adminRestart(id);
    const deployment = await this.prisma.deployment.findUniqueOrThrow({
      where: { id },
      include: { user: true },
    });
    return ApiResponseDto.ok(AdminDeploymentResponseDto.fromEntity(deployment));
  }

  @Post('deployments/:id/stop')
  @ApiOperation({ summary: 'Stop any deployment (admin)' })
  @ApiResponse({ status: 200, type: AdminDeploymentResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  @ApiResponse({ status: 404 })
  async stopDeployment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<AdminDeploymentResponseDto>> {
    this.assertAdmin(user);
    await this.deploymentsService.adminStop(id);
    const deployment = await this.prisma.deployment.findUniqueOrThrow({
      where: { id },
      include: { user: true },
    });
    return ApiResponseDto.ok(AdminDeploymentResponseDto.fromEntity(deployment));
  }

  @Post('deployments/refresh-all')
  @ApiOperation({ summary: 'Regenerate config and restart all running deployments (admin)' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  async refreshAllDeployments(
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<{ refreshed: number; failed: string[] }>> {
    this.assertAdmin(user);

    const running = await this.prisma.deployment.findMany({
      where: { status: 'RUNNING' },
    });

    const failed: string[] = [];
    let refreshed = 0;

    for (const deployment of running) {
      try {
        await this.deploymentsService.adminRestart(deployment.id);
        refreshed++;
      } catch (error) {
        failed.push(
          `${deployment.botName} (${deployment.id}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return ApiResponseDto.ok({ refreshed, failed });
  }

  @Get('users')
  @ApiOperation({ summary: 'List all users (admin)' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  async listUsers(
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @Query('search') search: string | undefined,
    @CurrentUser() user: User,
  ) {
    this.assertAdmin(user);
    const clampedLimit = Math.min(limit, 100);

    const where = search?.trim()
      ? {
          OR: [
            { email: { contains: search.trim(), mode: 'insensitive' as const } },
            { name: { contains: search.trim(), mode: 'insensitive' as const } },
          ],
        }
      : undefined;

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: offset,
        take: clampedLimit,
        orderBy: { createdAt: 'desc' },
        include: {
          deployments: {
            select: {
              id: true,
              botName: true,
              status: true,
              subscription: { select: { bonusLimitUsd: true } },
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    const mapped = users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      createdAt: u.createdAt.toISOString(),
      botCount: u.deployments.length,
      deployments: u.deployments.map((d) => ({
        id: d.id,
        botName: d.botName,
        status: d.status,
        bonusLimitUsd: d.subscription?.bonusLimitUsd ?? 0,
      })),
    }));

    return ApiResponseDto.paginated(mapped, total, offset, clampedLimit);
  }

  @Patch('deployments/:id/bonus-credits')
  @ApiOperation({ summary: 'Set bonus credits for a deployment (admin)' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  @ApiResponse({ status: 404 })
  async setBonusCredits(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetBonusCreditsDto,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<{ bonusLimitUsd: number }>> {
    this.assertAdmin(user);

    const subscription = await this.prisma.subscription.findUnique({
      where: { deploymentId: id },
    });

    if (!subscription) {
      throw new ForbiddenException({
        errors: [{ code: 'BILLING.SUBSCRIPTION_NOT_FOUND', message: 'No subscription found' }],
      });
    }

    const updated = await this.prisma.subscription.update({
      where: { deploymentId: id },
      data: { bonusLimitUsd: body.bonusLimitUsd },
    });

    return ApiResponseDto.ok({ bonusLimitUsd: updated.bonusLimitUsd });
  }

  @Delete('deployments/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete any deployment (admin)' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  @ApiResponse({ status: 404 })
  async deleteDeployment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<null>> {
    this.assertAdmin(user);
    await this.deploymentsService.adminRemove(id);
    return ApiResponseDto.ok(null);
  }

  // ── Site APIs management (proxy to sidecar) ────────────────────────

  @Get('site-apis')
  @ApiOperation({ summary: 'List site API registry entries' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  async listSiteApis(@CurrentUser() user: User): Promise<ApiResponseDto<unknown>> {
    this.assertAdmin(user);
    const resp = await fetch(`${this.sidecarUrl}/site-apis`);
    const data: unknown = await resp.json();
    return ApiResponseDto.ok(data);
  }

  @Post('site-apis')
  @ApiOperation({ summary: 'Add a site API entry' })
  @ApiResponse({ status: 201 })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  async addSiteApi(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<unknown>> {
    this.assertAdmin(user);
    const resp = await fetch(`${this.sidecarUrl}/site-apis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data: unknown = await resp.json();
    return ApiResponseDto.ok(data);
  }

  @Delete('site-apis/:domain')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete a site API entry by domain' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 403 })
  async deleteSiteApi(
    @Param('domain') domain: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<unknown>> {
    this.assertAdmin(user);
    const resp = await fetch(`${this.sidecarUrl}/site-apis/${encodeURIComponent(domain)}`, {
      method: 'DELETE',
    });
    const data: unknown = await resp.json();
    return ApiResponseDto.ok(data);
  }

  private get sidecarUrl(): string {
    return process.env.PLAYWRIGHT_SIDECAR_URL || 'http://playwright:3100';
  }
}
