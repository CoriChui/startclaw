import { ApiProperty } from '@nestjs/swagger';
import type { DeploymentEvent } from '@prisma/client';

export class ActivityResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  deploymentId!: string;

  @ApiProperty()
  type!: string;

  @ApiProperty()
  message!: string;

  @ApiProperty()
  createdAt!: Date;

  static fromEntity(event: DeploymentEvent): ActivityResponseDto {
    const dto = new ActivityResponseDto();
    dto.id = event.id;
    dto.deploymentId = event.deploymentId;
    dto.type = event.type;
    dto.message = event.message;
    dto.createdAt = event.createdAt;
    return dto;
  }
}
