import { Module } from '@nestjs/common';
import { VibefollowService } from './vibefollow.service.js';

@Module({
  providers: [VibefollowService],
  exports: [VibefollowService],
})
export class VibefollowModule {}
