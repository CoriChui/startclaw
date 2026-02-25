import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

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

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(3)
  skills?: string[];

  @ApiPropertyOptional({ example: '123456789' })
  @IsOptional()
  @IsString()
  @Matches(/^(\d{5,15})?$/, { message: 'Owner Chat ID must be a numeric Telegram user ID' })
  ownerChatId?: string;
}
