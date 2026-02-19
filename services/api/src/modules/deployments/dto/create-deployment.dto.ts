import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateDeploymentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  botName!: string;

  @ApiProperty({ enum: ['telegram', 'discord'] })
  @IsString()
  @IsIn(['telegram', 'discord'])
  platform!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  platformToken!: string;

  @ApiProperty({ enum: ['claude', 'gpt', 'gemini'] })
  @IsString()
  @IsIn(['claude', 'gpt', 'gemini'])
  model!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  systemPrompt?: string;
}
