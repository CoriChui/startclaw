import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { SkillInfo } from '@startclaw/shared';

export class SkillResponseDto {
  @ApiProperty()
  name!: string;

  @ApiPropertyOptional()
  version!: string | null;

  @ApiPropertyOptional()
  description!: string | null;

  static fromParsed(skill: SkillInfo): SkillResponseDto {
    const dto = new SkillResponseDto();
    dto.name = skill.name;
    dto.version = skill.version;
    dto.description = skill.description;
    return dto;
  }
}
