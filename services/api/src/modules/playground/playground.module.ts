import { Module, forwardRef } from '@nestjs/common';
import { PlaygroundService } from './playground.service.js';
import { PlaygroundController } from './playground.controller.js';
import { DeploymentsModule } from '../deployments/deployments.module.js';

@Module({
  imports: [forwardRef(() => DeploymentsModule)],
  providers: [PlaygroundService],
  controllers: [PlaygroundController],
  exports: [PlaygroundService],
})
export class PlaygroundModule {}
