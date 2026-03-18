import { ApiProperty } from '@nestjs/swagger';

export class InstantTopupResponseDto {
  @ApiProperty()
  charged!: boolean;

  @ApiProperty({ example: 5 })
  amount!: number;
}
