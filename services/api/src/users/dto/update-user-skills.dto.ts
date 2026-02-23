import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsString } from 'class-validator';

export class UpdateUserSkillsDto {
  @ApiProperty({ type: [String], example: ['gog', 'tavily-search'] })
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(3)
  slugs!: string[];
}
