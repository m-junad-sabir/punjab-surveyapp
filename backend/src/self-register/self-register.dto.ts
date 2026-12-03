import { Type } from "class-transformer";
import {
  Allow,
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export class SelfRegisterDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @Matches(/^\+[1-9]\d{1,14}$/)
  phone: string;
}

export class VerifyOtpDto {
  @IsUUID()
  challenge_id: string;

  @IsString()
  @Matches(/^\d{6}$/)
  code: string;
}

export class RefreshGuestTokenDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  refresh_token: string;
}

export class GuestAnswerDto {
  @IsInt()
  @Min(1)
  question_id: number;

  @Allow()
  answer_value: unknown;
}

export class SaveGuestAnswersDto {
  @IsUUID()
  submission_id: string;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => GuestAnswerDto)
  answers: GuestAnswerDto[];
}

export class SubmitGuestSurveyDto {
  @IsUUID()
  submission_id: string;

  @IsUUID()
  idempotency_key: string;
}
