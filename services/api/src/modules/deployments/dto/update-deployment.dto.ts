import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export class UpdateDeploymentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  botName?: string;

  @ApiPropertyOptional({ enum: ['claude', 'gpt', 'gemini'] })
  @IsOptional()
  @IsString()
  @IsIn(['claude', 'gpt', 'gemini'])
  model?: string;

  @ApiPropertyOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  systemPrompt?: string | null;
}
