import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateDeploymentDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  botName!: string;

  @ApiProperty({ enum: ['telegram', 'discord', 'whatsapp', 'slack'] })
  @IsString()
  @IsIn(['telegram', 'discord', 'whatsapp', 'slack'])
  platform!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  platformToken!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  slackAppToken?: string;

  @ApiPropertyOptional({ enum: ['claude', 'gpt', 'gemini'], default: 'gpt' })
  @IsOptional()
  @IsString()
  @IsIn(['claude', 'gpt', 'gemini'])
  model?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  systemPrompt?: string;
}
