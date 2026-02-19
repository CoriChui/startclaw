import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { ModelsService } from './models.service.js';

interface ModelResponse {
  id: string;
  name: string;
  provider: string;
}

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
  async list(): Promise<ApiResponseDto<ModelResponse[]>> {
    const models = await this.modelsService.findAll();
    const response: ModelResponse[] = models.map((m) => ({
      id: m.id,
      name: m.name,
      provider: m.provider,
    }));
    return ApiResponseDto.ok(response);
  }
}
