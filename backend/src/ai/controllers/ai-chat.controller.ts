import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OptionalAuth } from '../../common/decorators/optional-auth.decorator';
import type { AuthTokenPayload } from '../../common/types/auth-token-payload';
import { AiService } from '../ai.service';
import { ChatDto } from '../dto/chat.dto';

@OptionalAuth()
@Controller('ai/chat')
export class AiChatController {
  constructor(private readonly aiService: AiService) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  chat(
    @Body() dto: ChatDto,
    @CurrentUser() user?: AuthTokenPayload,
  ) {
    return this.aiService.chat(dto.message, user);
  }
}
