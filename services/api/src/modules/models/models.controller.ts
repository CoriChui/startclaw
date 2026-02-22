import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { ModelInfo } from '@startclaw/shared';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { ModelsService } from './models.service.js';

@ApiTags('models')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('models')
export class ModelsController {
  constructor(private readonly modelsService: ModelsService) {}

  @Get()
  @ApiOperation({ summary: 'List available AI models' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async list(): Promise<ApiResponseDto<ModelInfo[]>> {
    const models = await this.modelsService.findAll();
    const response: ModelInfo[] = models.map((m) => ({
      id: m.id,
      name: m.name,
      provider: m.provider,
    }));
    return ApiResponseDto.ok(response);
  }
}
