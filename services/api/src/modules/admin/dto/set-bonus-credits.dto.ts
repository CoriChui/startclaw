import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, Min } from 'class-validator';

export class SetBonusCreditsDto {
  @ApiProperty({ example: 10 })
  @IsNumber()
  @Min(0)
  bonusLimitUsd!: number;
}
