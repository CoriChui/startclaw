import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { TemplatesService } from './templates.service.js';
import { TemplateResponseDto } from './dto/template-response.dto.js';

@ApiTags('templates')
@Controller('templates')
export class TemplatesController {
  constructor(private readonly templatesService: TemplatesService) {}

  @Get()
  @ApiOperation({ summary: 'List all prompt templates' })
  @ApiResponse({ status: 200, type: [TemplateResponseDto] })
  async list(): Promise<ApiResponseDto<TemplateResponseDto[]>> {
    const templates = await this.templatesService.findAll();
    return ApiResponseDto.ok(templates.map(TemplateResponseDto.fromEntity));
  }
}
