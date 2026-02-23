import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import type { ClawHubSkill, ClawHubSkillsResponse } from '@startclaw/shared';

class ClawHubSkillStatsDto {
  @ApiProperty()
  downloads!: number;

  @ApiProperty()
  stars!: number;

  @ApiProperty()
  installsCurrent!: number;
}

export class ClawHubSkillDto implements ClawHubSkill {
  @ApiProperty()
  slug!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty()
  summary!: string;

  @ApiProperty()
  category!: string;

  @ApiProperty({ type: ClawHubSkillStatsDto })
  stats!: ClawHubSkillStatsDto;
}

export class ClawHubSkillsResponseDto implements ClawHubSkillsResponse {
  @ApiProperty({ type: [ClawHubSkillDto] })
  skills!: ClawHubSkillDto[];

  @ApiProperty()
  maxFreeSkills!: number;

  @ApiProperty()
  total!: number;
}

export class ListSkillsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  limit?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  category?: string;
}
