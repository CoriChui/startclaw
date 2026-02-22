import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ConversationStats } from '@startclaw/shared';

export class ConversationStatsDto implements ConversationStats {
  @ApiProperty()
  totalMessages!: number;

  @ApiProperty()
  userMessages!: number;

  @ApiProperty()
  assistantMessages!: number;

  @ApiProperty()
  uniqueUsers!: number;

  @ApiProperty()
  sessions!: number;

  @ApiPropertyOptional()
  lastActiveAt!: string | null;
}
