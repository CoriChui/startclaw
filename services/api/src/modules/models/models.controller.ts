import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { MODEL_REGISTRY } from './models.registry.js';

@ApiTags('models')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('models')
export class ModelsController {
  @Get()
  @ApiOperation({ summary: 'List available AI models' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  list(): ApiResponseDto<typeof MODEL_REGISTRY> {
    return ApiResponseDto.ok(MODEL_REGISTRY);
  }
}
