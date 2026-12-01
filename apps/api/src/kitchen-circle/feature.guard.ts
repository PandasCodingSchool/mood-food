import { type CanActivate, type ExecutionContext, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AppRequest } from '../auth/auth.types.js';
import type { Env } from '../config/env.js';
import { ENV } from '../core/tokens.js';
import { FlagsService } from '../flags/flags.service.js';

/** The product flag for KitchenCircle (seeded fully on by migration 0023); the env switch below is the kill switch. */
export const KITCHEN_CIRCLE_FLAG = 'kitchen_circle';

/** On for this person: the env kill switch allows it and the `kitchen_circle` flag is on for them. */
export async function kitchenCircleOn(env: Env, flags: FlagsService, userId: string | null): Promise<boolean> {
  return env.KITCHEN_CIRCLE_ENABLED && (await flags.isOn(KITCHEN_CIRCLE_FLAG, userId));
}

/**
 * `KITCHEN_CIRCLE_ENABLED=false` (kill switch) or the `kitchen_circle` flag off for this person makes every
 * KitchenCircle route answer 404, as if the feature didn't exist, without touching MoodFood.
 */
@Injectable()
export class KitchenCircleEnabledGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env, private readonly flags: FlagsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest<AppRequest>().user;
    if (!(await kitchenCircleOn(this.env, this.flags, user?.id ?? null))) throw new NotFoundException();
    return true;
  }
}
