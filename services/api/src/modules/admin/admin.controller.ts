import {
  Controller,
  DefaultValuePipe,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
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
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<AdminDeploymentResponseDto[]>> {
    this.assertAdmin(user);
    const clampedLimit = Math.min(limit, 100);

    const [deployments, total] = await Promise.all([
      this.prisma.deployment.findMany({
        include: { user: true },
        skip: offset,
        take: clampedLimit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.deployment.count(),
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
}
