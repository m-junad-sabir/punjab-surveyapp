import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import {
  RefreshGuestTokenDto,
  SaveGuestAnswersDto,
  SelfRegisterDto,
  SubmitGuestSurveyDto,
  VerifyOtpDto,
} from "./self-register.dto";
import { SelfRegisterService } from "./self-register.service";
import { RequireSelfRegisterScope } from "./self-register-scope.decorator";
import {
  SelfRegisterClaims,
  SelfRegisterGuestGuard,
} from "./self-register-guest.guard";

interface GuestRequest extends Request {
  guest: SelfRegisterClaims;
}

function metadata(request: Request) {
  return {
    ipAddress: request.ip || null,
    userAgent:
      typeof request.headers["user-agent"] === "string"
        ? request.headers["user-agent"]
        : null,
  };
}

@Controller("guest/v1")
export class SelfRegisterController {
  constructor(private readonly service: SelfRegisterService) {}

  @Post("register")
  @HttpCode(HttpStatus.OK)
  register(@Body() body: SelfRegisterDto, @Req() request: Request) {
    return this.service.register(body, metadata(request));
  }

  @Post("verify-otp")
  @HttpCode(HttpStatus.OK)
  verifyOtp(@Body() body: VerifyOtpDto, @Req() request: Request) {
    return this.service.verifyOtp(body, metadata(request));
  }

  @Post("auth/refresh")
  @HttpCode(HttpStatus.OK)
  refresh(@Body() body: RefreshGuestTokenDto, @Req() request: Request) {
    return this.service.refresh(body, metadata(request));
  }

  @Post("auth/logout")
  @HttpCode(HttpStatus.OK)
  @UseGuards(SelfRegisterGuestGuard)
  logout(@Req() request: GuestRequest) {
    return this.service.logout(request.guest, metadata(request));
  }

  @Get("survey")
  @UseGuards(SelfRegisterGuestGuard)
  @RequireSelfRegisterScope("form:read")
  getSurvey(@Req() request: GuestRequest) {
    return this.service.getSurvey(request.guest);
  }

  @Post("survey/start")
  @HttpCode(HttpStatus.OK)
  @UseGuards(SelfRegisterGuestGuard)
  @RequireSelfRegisterScope("submission:write")
  startSurvey(@Req() request: GuestRequest) {
    return this.service.startSurvey(request.guest);
  }

  @Put("survey/answers")
  @HttpCode(HttpStatus.OK)
  @UseGuards(SelfRegisterGuestGuard)
  @RequireSelfRegisterScope("submission:write")
  saveAnswers(
    @Body() body: SaveGuestAnswersDto,
    @Req() request: GuestRequest,
  ) {
    return this.service.saveAnswers(
      request.guest,
      body,
      metadata(request),
    );
  }

  @Post("survey/submit")
  @HttpCode(HttpStatus.OK)
  @UseGuards(SelfRegisterGuestGuard)
  @RequireSelfRegisterScope("submission:write")
  submitSurvey(
    @Body() body: SubmitGuestSurveyDto,
    @Req() request: GuestRequest,
  ) {
    return this.service.submitSurvey(
      request.guest,
      body,
      metadata(request),
    );
  }
}
