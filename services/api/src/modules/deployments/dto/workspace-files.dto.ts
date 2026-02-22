import { ApiProperty } from '@nestjs/swagger';
import type { WorkspaceFiles } from '@startclaw/shared';

export class WorkspaceFilesDto implements WorkspaceFiles {
  @ApiProperty()
  soulMd: string;

  @ApiProperty()
  agentsMd: string;

  @ApiProperty()
  toolsMd: string;

  @ApiProperty()
  userMd: string;

  constructor(data: { soulMd: string; agentsMd: string; toolsMd: string; userMd: string }) {
    this.soulMd = data.soulMd;
    this.agentsMd = data.agentsMd;
    this.toolsMd = data.toolsMd;
    this.userMd = data.userMd;
  }
}
