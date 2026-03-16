import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsNumber, IsOptional, IsString } from 'class-validator';

export class AssistClickDto {
  @ApiProperty({ example: 640 })
  @IsNumber()
  x!: number;

  @ApiProperty({ example: 360 })
  @IsNumber()
  y!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sessionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  viewportWidth?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  viewportHeight?: number;
}

export class AssistTypeDto {
  @ApiProperty({ example: 'hello@example.com' })
  @IsString()
  text!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  pressEnter?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sessionId?: string;
}

export class AssistScreenshotDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sessionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  viewportWidth?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  viewportHeight?: number;
}

export class AssistSetValueDto {
  @ApiProperty({ example: 'john@example.com' })
  @IsString()
  value!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  pressEnter?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sessionId?: string;
}

export class AssistNavigateDto {
  @ApiProperty({ example: 'https://example.com/login' })
  @IsString()
  url!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sessionId?: string;
}
