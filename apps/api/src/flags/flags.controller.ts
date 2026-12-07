import { Body, Controller, Delete, Get, Global, Module, Param, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { AdminOnly, Public } from '../auth/auth.guard.js';
import type { AppRequest } from '../auth/auth.types.js';
import { fail } from '../common/http.js';
import { FlagsService } from './flags.service.js';

const FLAG_KEY = /^[a-z][a-z0-9_]{1,99}$/;
const flagBody = z.object({
  description: z.string().max(500).optional(),
  enabled: z.boolean().optional(),
  rolloutPercent: z.number().int().min(0).max(100).optional(),
  allowUserIds: z.array(z.uuid()).max(500).optional(),
  clientVisible: z.boolean().optional(),
});

@Controller()
export class FlagsController {
  constructor(private readonly flags: FlagsService) {}

  /** The app's flags for this user (signed out: only fully rolled-out flags are on). */
  @Public()
  @Get('flags')
  async mine(@Req() req: AppRequest) {
    return { flags: await this.flags.forClient(req.user?.id ?? null) };
  }

  @AdminOnly()
  @Get('admin/flags')
  async list() {
    return { flags: await this.flags.list() };
  }

  @AdminOnly()
  @Put('admin/flags/:key')
  async update(@Param('key') key: string, @Body({ schema: flagBody }) body: z.infer<typeof flagBody>) {
    if (!FLAG_KEY.test(key)) fail(400, 'Flag keys are lower_snake_case');
    return { flag: await this.flags.update(key, body) };
  }

  @AdminOnly()
  @Delete('admin/flags/:key')
  async remove(@Param('key') key: string) {
    await this.flags.remove(key);
    return { success: true };
  }
}

@Global()
@Module({ controllers: [FlagsController], providers: [FlagsService], exports: [FlagsService] })
export class FlagsModule {}
