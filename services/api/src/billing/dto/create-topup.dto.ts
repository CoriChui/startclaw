import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreateTopupDto {
  @ApiProperty({ enum: [5, 10, 20], example: 5 })
  @IsIn([5, 10, 20])
  amount!: 5 | 10 | 20;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  deploymentId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  fbp?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  fbc?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  gaClientId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  gaSessionId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  gclid?: string;
}
