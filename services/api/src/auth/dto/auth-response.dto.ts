import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Plan } from '@startclaw/shared';

export class AuthUserDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiPropertyOptional()
  name!: string | null;

  @ApiPropertyOptional()
  avatarUrl!: string | null;

  @ApiProperty({ enum: ['FREE', 'PRO', 'ENTERPRISE'] })
  plan!: Plan;
}

export class AuthResponseDto {
  @ApiProperty()
  token!: string;

  @ApiProperty({ type: AuthUserDto })
  user!: AuthUserDto;
}
