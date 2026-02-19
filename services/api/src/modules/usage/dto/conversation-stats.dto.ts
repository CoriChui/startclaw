import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ConversationStatsDto {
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
