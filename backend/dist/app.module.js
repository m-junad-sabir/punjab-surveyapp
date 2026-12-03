"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const jwt_1 = require("@nestjs/jwt");
const database_config_1 = require("./database/database.config");
const user_entity_1 = require("./dal/entities/user.entity");
const role_entity_1 = require("./dal/entities/role.entity");
const survey_form_entity_1 = require("./dal/entities/survey-form.entity");
const survey_section_entity_1 = require("./dal/entities/survey-section.entity");
const survey_question_entity_1 = require("./dal/entities/survey-question.entity");
const survey_response_entity_1 = require("./dal/entities/survey-response.entity");
const response_choice_entity_1 = require("./dal/entities/response-choice.entity");
const industrial_unit_entity_1 = require("./dal/entities/industrial-unit.entity");
const duplicate_flag_entity_1 = require("./dal/entities/duplicate-flag.entity");
const lookup_value_entity_1 = require("./dal/entities/lookup-value.entity");
const organization_entity_1 = require("./dal/entities/organization.entity");
const respondent_entity_1 = require("./dal/entities/respondent.entity");
const form_assignment_entity_1 = require("./dal/entities/form-assignment.entity");
const guest_invitation_entity_1 = require("./dal/entities/guest-invitation.entity");
const guest_device_entity_1 = require("./dal/entities/guest-device.entity");
const guest_session_entity_1 = require("./dal/entities/guest-session.entity");
const guest_audit_log_entity_1 = require("./dal/entities/guest-audit-log.entity");
const guest_refresh_token_entity_1 = require("./dal/entities/guest-refresh-token.entity");
const guest_submission_entity_1 = require("./dal/entities/guest-submission.entity");
const guest_answer_entity_1 = require("./dal/entities/guest-answer.entity");
const guest_otp_challenge_entity_1 = require("./dal/entities/guest-otp-challenge.entity");
const auth_service_1 = require("./bll/services/auth.service");
const survey_form_service_1 = require("./bll/services/survey-form.service");
const sync_service_1 = require("./bll/services/sync.service");
const industrial_unit_service_1 = require("./bll/services/industrial-unit.service");
const photo_service_1 = require("./bll/services/photo.service");
const photo_storage_service_1 = require("./bll/services/photo-storage.service");
const token_service_1 = require("./bll/services/token.service");
const audit_service_1 = require("./bll/services/audit.service");
const otp_service_1 = require("./bll/services/otp.service");
const email_service_1 = require("./bll/services/email.service");
const guest_rate_limit_service_1 = require("./bll/services/guest-rate-limit.service");
const guest_auth_service_1 = require("./bll/services/guest-auth.service");
const guest_survey_service_1 = require("./bll/services/guest-survey.service");
const auth_controller_1 = require("./controllers/auth.controller");
const survey_form_controller_1 = require("./controllers/survey-form.controller");
const sync_controller_1 = require("./controllers/sync.controller");
const industrial_unit_controller_1 = require("./controllers/industrial-unit.controller");
const guest_auth_controller_1 = require("./controllers/guest-auth.controller");
const guest_survey_controller_1 = require("./controllers/guest-survey.controller");
const guest_auth_guard_1 = require("./common/guards/guest-auth.guard");
const guest_rate_limit_guard_1 = require("./common/guards/guest-rate-limit.guard");
const guest_exception_filter_1 = require("./common/filters/guest-exception.filter");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            typeorm_1.TypeOrmModule.forRoot((0, database_config_1.getDatabaseConfig)()),
            typeorm_1.TypeOrmModule.forFeature([
                user_entity_1.User,
                role_entity_1.Role,
                survey_form_entity_1.SurveyForm,
                survey_section_entity_1.SurveySection,
                survey_question_entity_1.SurveyQuestion,
                survey_response_entity_1.SurveyResponse,
                response_choice_entity_1.ResponseChoice,
                industrial_unit_entity_1.IndustrialUnit,
                duplicate_flag_entity_1.DuplicateFlag,
                lookup_value_entity_1.LookupValue,
                organization_entity_1.Organization,
                respondent_entity_1.Respondent,
                form_assignment_entity_1.FormAssignment,
                guest_invitation_entity_1.GuestInvitation,
                guest_device_entity_1.GuestDevice,
                guest_session_entity_1.GuestSession,
                guest_audit_log_entity_1.GuestAuditLog,
                guest_refresh_token_entity_1.GuestRefreshToken,
                guest_submission_entity_1.GuestSubmission,
                guest_answer_entity_1.GuestAnswer,
                guest_otp_challenge_entity_1.GuestOtpChallenge,
            ]),
            jwt_1.JwtModule.registerAsync({
                useFactory: () => ({
                    secret: process.env.JWT_SECRET,
                    signOptions: { expiresIn: '1d' },
                }),
            }),
        ],
        controllers: [
            auth_controller_1.AuthController,
            survey_form_controller_1.SurveyFormController,
            sync_controller_1.SyncController,
            sync_controller_1.AttachmentController,
            industrial_unit_controller_1.IndustrialUnitController,
            guest_auth_controller_1.GuestAuthController,
            guest_survey_controller_1.GuestSurveyController,
        ],
        providers: [
            auth_service_1.AuthService,
            survey_form_service_1.SurveyFormService,
            sync_service_1.SyncService,
            industrial_unit_service_1.IndustrialUnitService,
            photo_service_1.PhotoService,
            photo_storage_service_1.PhotoStorageService,
            audit_service_1.AuditService,
            token_service_1.TokenService,
            otp_service_1.OtpService,
            email_service_1.EmailService,
            guest_rate_limit_service_1.GuestRateLimitService,
            guest_auth_service_1.GuestAuthService,
            guest_survey_service_1.GuestSurveyService,
            guest_auth_guard_1.GuestAuthGuard,
            guest_rate_limit_guard_1.GuestRateLimitGuard,
            guest_exception_filter_1.GuestExceptionFilter,
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map