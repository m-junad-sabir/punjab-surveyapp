import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TypeOrmModule } from "@nestjs/typeorm";
import { getDatabaseConfig } from "../database/database.config";
import { SurveyFormService } from "../bll/services/survey-form.service";
import { SurveyForm } from "../dal/entities/survey-form.entity";
import { SurveySection } from "../dal/entities/survey-section.entity";
import { SurveyQuestion } from "../dal/entities/survey-question.entity";
import { SelfRegisterAuditService } from "./self-register-audit.service";
import { SelfRegisterController } from "./self-register.controller";
import { SelfRegisterGuestGuard } from "./self-register-guest.guard";
import { SelfRegisterService } from "./self-register.service";

const databaseConfig = getDatabaseConfig();

@Module({
  imports: [
    TypeOrmModule.forRoot({
      ...databaseConfig,
      entities: [SurveyForm, SurveySection, SurveyQuestion],
      logging: false,
    }),
    TypeOrmModule.forFeature([SurveyForm, SurveySection, SurveyQuestion]),
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: process.env.GUEST_JWT_SECRET,
        signOptions: { algorithm: "HS256" },
      }),
    }),
  ],
  controllers: [SelfRegisterController],
  providers: [
    SelfRegisterService,
    SelfRegisterAuditService,
    SelfRegisterGuestGuard,
    SurveyFormService,
  ],
})
export class SelfRegisterModule {}
