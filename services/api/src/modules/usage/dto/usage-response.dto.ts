import { ApiProperty } from '@nestjs/swagger';
import type { UsageInfo, UsageHistoryItem } from '@startclaw/shared';

export class UsageResponseDto implements UsageInfo {
  @ApiProperty()
  deploymentId!: string;

  @ApiProperty()
  inputTokens!: number;

  @ApiProperty()
  outputTokens!: number;

  @ApiProperty()
  cacheReadTokens!: number;

  @ApiProperty()
  cacheWriteTokens!: number;

  @ApiProperty()
  estimatedCostUsd!: number;

  @ApiProperty()
  limitUsd!: number;

  @ApiProperty()
  bonusLimitUsd!: number;

  @ApiProperty()
  usagePercent!: number;
}

export class UsageHistoryItemDto implements UsageHistoryItem {
  @ApiProperty({ example: '2026-02-15' })
  date!: string;

  @ApiProperty({ example: 0.42 })
  cost!: number;
}
