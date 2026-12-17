import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import {
  ComplaintService,
  MAX_COMPLAINT_FILE_BYTES,
  MAX_COMPLAINT_FILES,
  UploadedMedia,
} from '../bll/services/complaint.service';
import { CurrentUser } from '../common/decorators/user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { RbacGuard } from '../common/guards/rbac.guard';

function optionalNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  return Number(value);
}

@Controller('complaints')
@UseGuards(RbacGuard)
export class ComplaintController {
  constructor(private readonly complaintService: ComplaintService) {}

  /** Multipart: complaint fields plus up to 8 `files`; `durations` is a JSON array aligned with files. */
  @Post()
  @RequirePermissions('complaints.create')
  @UseInterceptors(FilesInterceptor('files', MAX_COMPLAINT_FILES, {
    limits: { fileSize: MAX_COMPLAINT_FILE_BYTES },
  }))
  create(
    @CurrentUser() user: any,
    @Body() body: Record<string, string>,
    @UploadedFiles() files: UploadedMedia[] = [],
  ) {
    let durations: Array<number | null> | undefined;
    if (body.durations) {
      try {
        durations = JSON.parse(body.durations);
      } catch {
        throw new BadRequestException('durations must be a JSON array.');
      }
    }
    return this.complaintService.create(user, {
      id: body.id,
      district_id: Number(body.district_id),
      category: body.category,
      message: body.message,
      lat: Number(body.lat),
      lng: Number(body.lng),
      accuracy_m: optionalNumber(body.accuracy_m),
      client_created_at: body.client_created_at || null,
      durations: Array.isArray(durations) ? durations : undefined,
    }, files);
  }

  @Get('districts')
  @RequirePermissions('complaints.create')
  districts() {
    return this.complaintService.listDistricts();
  }

  @Get('mine')
  @RequirePermissions('complaints.create')
  listMine(@CurrentUser() user: any) {
    return this.complaintService.listMine(user);
  }

  @Get()
  @RequirePermissions('complaints.view')
  list(
    @CurrentUser() user: any,
    @Query('status') status?: string,
    @Query('district_id') districtId?: string,
  ) {
    return this.complaintService.list(user, status, districtId);
  }

  @Get('attachments/:id')
  async attachment(@CurrentUser() user: any, @Param('id') id: string, @Res() response: Response) {
    const file = await this.complaintService.getAttachment(user, id);
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(file.data);
  }

  @Get(':id')
  findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.complaintService.findOne(user, id);
  }

  @Patch(':id')
  @RequirePermissions('complaints.manage')
  update(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { status?: string; assigned_to?: string | null },
  ) {
    const input: { status?: string; assigned_to?: string | null } = {};
    if (body?.status !== undefined) input.status = String(body.status).toUpperCase();
    if (body && Object.prototype.hasOwnProperty.call(body, 'assigned_to')) {
      if (body.assigned_to !== null && !/^[0-9a-f-]{36}$/i.test(String(body.assigned_to))) {
        throw new BadRequestException('assigned_to must be a user id or null.');
      }
      input.assigned_to = body.assigned_to;
    }
    return this.complaintService.update(user, id, input);
  }

  @Post(':id/comments')
  addComment(@CurrentUser() user: any, @Param('id') id: string, @Body('body') body: string) {
    return this.complaintService.addComment(user, id, body);
  }
}
