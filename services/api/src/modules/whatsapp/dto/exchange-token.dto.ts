import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ExchangeTokenDto {
  @ApiProperty({ example: 'AQB...' })
  @IsString()
  @IsNotEmpty()
  code!: string;
}

export class ExchangeTokenResponseDto {
  @ApiProperty()
  accessToken!: string;

  constructor(accessToken: string) {
    this.accessToken = accessToken;
  }
}
