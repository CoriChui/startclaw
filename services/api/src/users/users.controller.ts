import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import type { ClawHubSkill } from '@startclaw/shared';
import { ApiResponseDto } from '../common/dto/api-response.dto.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { UpdateUserSkillsDto } from './dto/update-user-skills.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@Controller('users')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me/skills')
  @ApiOperation({ summary: 'Get current user saved skills' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  async getSelectedSkills(@CurrentUser() user: User): Promise<ApiResponseDto<ClawHubSkill[]>> {
    const skills = await this.usersService.getSelectedSkills(user.id);
    return ApiResponseDto.ok(skills);
  }

  @Put('me/skills')
  @ApiOperation({ summary: 'Save user skills from marketplace' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async updateSelectedSkills(
    @CurrentUser() user: User,
    @Body() dto: UpdateUserSkillsDto,
  ): Promise<ApiResponseDto<ClawHubSkill[]>> {
    const skills = await this.usersService.updateSelectedSkills(user.id, dto.slugs);
    return ApiResponseDto.ok(skills);
  }
}
