import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { SkillsCatalogService } from './skills-catalog.service.js';
import { CatalogSkillResponseDto } from './dto/catalog-skill-response.dto.js';

@ApiTags('skills')
@Controller('skills')
export class SkillsController {
  constructor(private readonly catalogService: SkillsCatalogService) {}

  @Get('catalog')
  @ApiOperation({ summary: 'List all community skills from open-skills repo' })
  @ApiResponse({ status: 200, type: [CatalogSkillResponseDto] })
  getCatalog(): ApiResponseDto<CatalogSkillResponseDto[]> {
    const skills = this.catalogService.getCatalog();
    return ApiResponseDto.ok(skills.map(CatalogSkillResponseDto.fromCatalog));
  }
}
