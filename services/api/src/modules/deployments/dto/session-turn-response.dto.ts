import { ApiProperty } from '@nestjs/swagger';
import type { SessionTurn } from '@prisma/client';
import type { SessionTurnResponse, SessionToolCall } from '@startclaw/shared';

export class SessionTurnResponseDto implements SessionTurnResponse {
  @ApiProperty()
  turnId!: string;

  @ApiProperty()
  timestamp!: string;

  @ApiProperty()
  sender!: string;

  @ApiProperty()
  userMessage!: string;

  @ApiProperty()
  botResponse!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty()
  inputTokens!: number;

  @ApiProperty()
  outputTokens!: number;

  @ApiProperty()
  cachedInputTokens!: number;

  @ApiProperty()
  durationMs!: number;

  @ApiProperty()
  toolCalls!: SessionToolCall[];

  @ApiProperty()
  iterations!: number;

  @ApiProperty()
  success!: boolean;

  @ApiProperty({ required: false })
  inProgress?: boolean;

  static fromEntity(turn: SessionTurn): SessionTurnResponseDto {
    const dto = new SessionTurnResponseDto();
    dto.turnId = turn.turnId;
    dto.timestamp = turn.timestamp.toISOString();
    dto.sender = turn.sender;
    dto.userMessage = turn.userMessage;
    dto.botResponse = turn.botResponse;
    dto.model = turn.model;
    dto.inputTokens = turn.inputTokens;
    dto.outputTokens = turn.outputTokens;
    dto.cachedInputTokens = 0;
    dto.durationMs = turn.durationMs;
    dto.toolCalls = turn.toolCalls as unknown as SessionToolCall[];
    dto.iterations = turn.iterations;
    dto.success = turn.success;
    return dto;
  }

  static fromLive(turn: {
    turnId: string;
    timestamp: string;
    sender: string;
    userMessage: string;
    botResponse: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens?: number;
    durationMs: number;
    toolCalls: SessionToolCall[];
    iterations: number;
    success: boolean;
    inProgress?: boolean;
  }): SessionTurnResponseDto {
    const dto = new SessionTurnResponseDto();
    dto.turnId = turn.turnId;
    dto.timestamp = turn.timestamp;
    dto.sender = turn.sender;
    dto.userMessage = turn.userMessage;
    dto.botResponse = turn.botResponse;
    dto.model = turn.model;
    dto.inputTokens = turn.inputTokens;
    dto.outputTokens = turn.outputTokens;
    dto.cachedInputTokens = turn.cachedInputTokens ?? 0;
    dto.durationMs = turn.durationMs;
    dto.toolCalls = turn.toolCalls;
    dto.iterations = turn.iterations;
    dto.success = turn.success;
    if (turn.inProgress) dto.inProgress = true;
    return dto;
  }
}
