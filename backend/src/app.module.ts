import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';

// ─── Database config ──────────────────────────────────────────────────────────
import { getDatabaseConfig } from './database/database.config';

// ─── Entities ─────────────────────────────────────────────────────────────────
import { User }            from './dal/entities/user.entity';
import { Role }            from './dal/entities/role.entity';
import { SurveyForm }      from './dal/entities/survey-form.entity';
import { SurveySection }   from './dal/entities/survey-section.entity';
import { SurveyQuestion }  from './dal/entities/survey-question.entity';
import { SurveyResponse }  from './dal/entities/survey-response.entity';
import { ResponseChoice }  from './dal/entities/response-choice.entity';
import { IndustrialUnit }  from './dal/entities/industrial-unit.entity';
import { DuplicateFlag }   from './dal/entities/duplicate-flag.entity';
import { LookupValue }     from './dal/entities/lookup-value.entity';
import { Organization }    from './dal/entities/organization.entity';
import { Respondent }      from './dal/entities/respondent.entity';
import { FormAssignment }  from './dal/entities/form-assignment.entity';
import { GuestInvitation } from './dal/entities/guest-invitation.entity';
import { GuestDevice }     from './dal/entities/guest-device.entity';
import { GuestSession }    from './dal/entities/guest-session.entity';
import { GuestAuditLog }   from './dal/entities/guest-audit-log.entity';
import { GuestRefreshToken } from './dal/entities/guest-refresh-token.entity';
import { GuestSubmission } from './dal/entities/guest-submission.entity';
import { GuestAnswer }     from './dal/entities/guest-answer.entity';
import { GuestOtpChallenge } from './dal/entities/guest-otp-challenge.entity';

// ─── Services ─────────────────────────────────────────────────────────────────
import { AuthService }           from './bll/services/auth.service';
import { SurveyFormService }     from './bll/services/survey-form.service';
import { SyncService }           from './bll/services/sync.service';
import { IndustrialUnitService } from './bll/services/industrial-unit.service';
import { PhotoService }          from './bll/services/photo.service';
import { PhotoStorageService }   from './bll/services/photo-storage.service';
import { TokenService }          from './bll/services/token.service';
import { AuditService }          from './bll/services/audit.service';
import { OtpService }            from './bll/services/otp.service';
import { EmailService }          from './bll/services/email.service';
import { GuestRateLimitService } from './bll/services/guest-rate-limit.service';
import { GuestAuthService }      from './bll/services/guest-auth.service';
import { GuestSurveyService }    from './bll/services/guest-survey.service';

// ─── Controllers ──────────────────────────────────────────────────────────────
import { AuthController }           from './controllers/auth.controller';
import { SurveyFormController }     from './controllers/survey-form.controller';
import { AttachmentController, SyncController } from './controllers/sync.controller';
import { IndustrialUnitController } from './controllers/industrial-unit.controller';
import { GuestAuthController }      from './controllers/guest-auth.controller';
import { GuestSurveyController }    from './controllers/guest-survey.controller';
import { GuestAuthGuard }           from './common/guards/guest-auth.guard';
import { GuestRateLimitGuard }      from './common/guards/guest-rate-limit.guard';
import { GuestExceptionFilter }     from './common/filters/guest-exception.filter';

@Module({
  imports: [
    TypeOrmModule.forRoot(getDatabaseConfig()),

    TypeOrmModule.forFeature([
      User,
      Role,
      SurveyForm,
      SurveySection,
      SurveyQuestion,
      SurveyResponse,
      ResponseChoice,
      IndustrialUnit,
      DuplicateFlag,
      LookupValue,
      Organization,
      Respondent,
      FormAssignment,
      GuestInvitation,
      GuestDevice,
      GuestSession,
      GuestAuditLog,
      GuestRefreshToken,
      GuestSubmission,
      GuestAnswer,
      GuestOtpChallenge,
    ]),

    // Factory runs after main.ts has loaded .env and validated JWT_SECRET.
    JwtModule.registerAsync({
      useFactory: () => ({
        secret:      process.env.JWT_SECRET,
        signOptions: { expiresIn: '1d' },
      }),
    }),
  ],

  controllers: [
    AuthController,
    SurveyFormController,
    SyncController,
    AttachmentController,
    IndustrialUnitController,
    GuestAuthController,
    GuestSurveyController,
  ],

  providers: [
    AuthService,
    SurveyFormService,
    SyncService,
    IndustrialUnitService,
    PhotoService,
    PhotoStorageService,
    AuditService,
    TokenService,
    OtpService,
    EmailService,
    GuestRateLimitService,
    GuestAuthService,
    GuestSurveyService,
    GuestAuthGuard,
    GuestRateLimitGuard,
    GuestExceptionFilter,
  ],
})
export class AppModule {}
