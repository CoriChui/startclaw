import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { ClawHubService } from './clawhub.service.js';
import { ClawHubSkillsResponseDto, ListSkillsQueryDto } from './dto/clawhub-skill.dto.js';
import { MAX_FREE_SKILLS } from './clawhub.constants.js';

@ApiTags('clawhub')
@Controller('clawhub')
export class ClawHubController {
  constructor(private readonly clawHubService: ClawHubService) {}

  @Get('skills')
  @ApiOperation({ summary: 'List available ClawHub skills' })
  @ApiResponse({ status: 200, type: ClawHubSkillsResponseDto })
  async listSkills(
    @Query() query: ListSkillsQueryDto,
  ): Promise<ApiResponseDto<ClawHubSkillsResponseDto>> {
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 100;

    const [skills, total] = await Promise.all([
      this.clawHubService.getSkills({ offset, limit, category: query.category }),
      this.clawHubService.getSkillCount(query.category),
    ]);

    const dto = new ClawHubSkillsResponseDto();
    dto.skills = skills;
    dto.maxFreeSkills = MAX_FREE_SKILLS;
    dto.total = total;
    return ApiResponseDto.paginated(dto, total, offset, limit);
  }
}
