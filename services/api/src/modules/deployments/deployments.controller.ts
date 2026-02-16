import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { DeploymentsService } from './deployments.service.js';
import { CreateDeploymentDto } from './dto/create-deployment.dto.js';
import { DeploymentResponseDto } from './dto/deployment-response.dto.js';

@ApiTags('deployments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('deployments')
export class DeploymentsController {
  constructor(private readonly deploymentsService: DeploymentsService) {}

  @Post()
  @ApiOperation({ summary: 'Deploy a new bot' })
  @ApiResponse({ status: 201, type: DeploymentResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 409 })
  async deploy(
    @Body() dto: CreateDeploymentDto,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    const result = await this.deploymentsService.deploy(user.id, dto);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }

  @Get()
  @ApiOperation({ summary: 'List user deployments' })
  @ApiResponse({ status: 200, type: [DeploymentResponseDto] })
  @ApiResponse({ status: 401 })
  async list(
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto[]>> {
    const clampedLimit = Math.min(limit, 100);
    const { deployments, total } = await this.deploymentsService.findAllByUser(
      user.id,
      offset,
      clampedLimit,
    );
    const mapped = deployments.map(DeploymentResponseDto.fromEntity);
    return ApiResponseDto.paginated(mapped, total, offset, clampedLimit);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get deployment by ID' })
  @ApiResponse({ status: 200, type: DeploymentResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    const result = await this.deploymentsService.findOneByUser(user.id, id);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }

  @Post(':id/restart')
  @ApiOperation({ summary: 'Restart a deployment' })
  @ApiResponse({ status: 200, type: DeploymentResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  async restart(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    const result = await this.deploymentsService.restart(user.id, id);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Stop and remove a deployment' })
  @ApiResponse({ status: 200, type: DeploymentResponseDto })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 404 })
  @ApiResponse({ status: 409 })
  async stop(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
  ): Promise<ApiResponseDto<DeploymentResponseDto>> {
    const result = await this.deploymentsService.stop(user.id, id);
    return ApiResponseDto.ok(DeploymentResponseDto.fromEntity(result));
  }
}
