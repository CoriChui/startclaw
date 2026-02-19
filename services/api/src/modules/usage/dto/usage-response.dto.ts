import { ApiProperty } from '@nestjs/swagger';

export class UsageResponseDto {
  @ApiProperty()
  deploymentId!: string;

  @ApiProperty()
  inputTokens!: number;

  @ApiProperty()
  outputTokens!: number;

  @ApiProperty()
  estimatedCostUsd!: number;

  @ApiProperty()
  limitUsd!: number;

  @ApiProperty()
  bonusLimitUsd!: number;

  @ApiProperty()
  usagePercent!: number;
}

export class UsageHistoryItemDto {
  @ApiProperty({ example: '2026-02-15' })
  date!: string;

  @ApiProperty({ example: 0.42 })
  cost!: number;
}
