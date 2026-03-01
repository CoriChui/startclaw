import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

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

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(3)
  skills?: string[];

  @ApiPropertyOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  soulMd?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  agentsMd?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  toolsMd?: string | null;

  @ApiPropertyOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  userMd?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  platformToken?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  slackAppToken?: string;

  @ApiPropertyOptional({ example: '123456789' })
  @IsOptional()
  @IsString()
  @Matches(/^(\d{5,15})?$/, { message: 'Owner Chat ID must be a numeric Telegram user ID' })
  ownerChatId?: string;
}
