import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreateCheckoutDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  priceId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  deploymentId?: string;
}
