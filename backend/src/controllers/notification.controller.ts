import {
  Controller,
  Get,
  Headers,
  MessageEvent,
  Param,
  Post,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { NotificationService } from '../bll/services/notification.service';
import { CurrentUser } from '../common/decorators/user.decorator';
import { RbacGuard } from '../common/guards/rbac.guard';

@Controller('notifications')
@UseGuards(RbacGuard)
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get()
  list(@CurrentUser() user: any, @Query('unread') unread?: string) {
    return this.notificationService.list(user.user_id, unread === 'true');
  }

  /** SSE; EventSource cannot send headers, so the guard also accepts ?access_token=. */
  @Sse('stream')
  stream(
    @CurrentUser() user: any,
    @Headers('last-event-id') lastEventId?: string,
  ): Observable<MessageEvent> {
    return this.notificationService.stream(user.user_id, lastEventId);
  }

  @Post('read-all')
  markAllRead(@CurrentUser() user: any) {
    return this.notificationService.markAllRead(user.user_id);
  }

  @Post(':id/read')
  markRead(@CurrentUser() user: any, @Param('id') id: string) {
    return this.notificationService.markRead(user.user_id, id);
  }
}
