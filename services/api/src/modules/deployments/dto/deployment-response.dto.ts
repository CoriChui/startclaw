import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Deployment } from '@prisma/client';

export class DeploymentResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  botName!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty({ enum: ['DEPLOYING', 'RUNNING', 'STOPPED', 'FAILED'] })
  status!: string;

  @ApiPropertyOptional()
  webhookUrl!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  static fromEntity(deployment: Deployment): DeploymentResponseDto {
    const dto = new DeploymentResponseDto();
    dto.id = deployment.id;
    dto.botName = deployment.botName;
    dto.model = deployment.model;
    dto.status = deployment.status;
    dto.webhookUrl = deployment.webhookUrl;
    dto.createdAt = deployment.createdAt;
    dto.updatedAt = deployment.updatedAt;
    return dto;
  }
}
