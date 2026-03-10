import { IsNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class InstallSkillDto {
  @ApiProperty({ example: 'wasm://registry.example.com/summarize@1.0.0' })
  @IsString()
  @IsNotEmpty()
  source!: string;
}
