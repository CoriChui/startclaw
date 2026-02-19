import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';

export class CreateTopupDto {
  @ApiProperty({ enum: [5, 10, 20], example: 5 })
  @IsIn([5, 10, 20])
  amount!: 5 | 10 | 20;

  @ApiProperty()
  @IsUUID()
  deploymentId!: string;
}
