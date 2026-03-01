import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Deployment } from '@prisma/client';
import type { DeploymentResponse } from '@startclaw/shared';

export class DeploymentResponseDto implements DeploymentResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  botName!: string;

  @ApiProperty({ enum: ['TELEGRAM', 'DISCORD', 'WHATSAPP', 'SLACK'] })
  platform!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty({ enum: ['DEPLOYING', 'RUNNING', 'STOPPED', 'FAILED'] })
  status!: string;

  @ApiProperty({ type: [String] })
  skills!: string[];

  @ApiPropertyOptional()
  webhookUrl!: string | null;

  @ApiPropertyOptional()
  lastRestartedAt!: string | null;

  @ApiPropertyOptional()
  lastSkillsChangedAt!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiPropertyOptional()
  systemPrompt!: string | null;

  @ApiPropertyOptional()
  platformTokenHint!: string | null;

  @ApiPropertyOptional()
  slackAppTokenHint!: string | null;

  @ApiPropertyOptional()
  ownerChatId!: string | null;

  static fromEntity(deployment: Deployment): DeploymentResponseDto {
    const dto = new DeploymentResponseDto();
    dto.id = deployment.id;
    dto.botName = deployment.botName;
    dto.platform = deployment.platform;
    dto.model = deployment.model;
    dto.status = deployment.status;
    dto.skills = deployment.skills;
    dto.webhookUrl = deployment.webhookUrl;
    dto.lastRestartedAt = deployment.lastRestartedAt?.toISOString() ?? null;
    dto.lastSkillsChangedAt = deployment.lastSkillsChangedAt?.toISOString() ?? null;
    dto.createdAt = deployment.createdAt.toISOString();
    dto.updatedAt = deployment.updatedAt.toISOString();
    dto.systemPrompt = deployment.systemPrompt;
    dto.platformTokenHint = deployment.platformToken ? '••••••••' : null;
    dto.slackAppTokenHint = deployment.slackAppToken ? '••••••••' : null;
    dto.ownerChatId = deployment.ownerChatId;
    return dto;
  }
}
