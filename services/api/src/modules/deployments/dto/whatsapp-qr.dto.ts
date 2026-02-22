import { ApiProperty } from '@nestjs/swagger';
import type {
  WhatsAppQrResponse,
  WhatsAppStatusResponse,
  WhatsAppLinkedResponse,
} from '@startclaw/shared';

export class WhatsAppQrResponseDto implements WhatsAppQrResponse {
  @ApiProperty()
  qrDataUrl!: string;

  @ApiProperty()
  alreadyLinked!: boolean;

  @ApiProperty()
  message!: string;
}

export class WhatsAppStatusResponseDto implements WhatsAppStatusResponse {
  @ApiProperty()
  connected!: boolean;

  @ApiProperty()
  message!: string;
}

export class WhatsAppLinkedResponseDto implements WhatsAppLinkedResponse {
  @ApiProperty()
  linked!: boolean;

  @ApiProperty()
  running!: boolean;
}
