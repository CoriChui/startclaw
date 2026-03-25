import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';

@ApiTags('playground')
@Controller('playground')
export class PlaygroundController {
  @Get('status')
  @ApiOperation({ summary: 'Check playground availability' })
  @ApiResponse({ status: 200 })
  status(): ApiResponseDto<{ available: boolean }> {
    return ApiResponseDto.ok({ available: true });
  }
}
