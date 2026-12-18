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
const common_2 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const jwt_1 = require("@nestjs/jwt");
const typeorm_2 = require("typeorm");
const perf_hooks_1 = require("perf_hooks");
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
const auth_service_1 = require("./bll/services/auth.service");
const survey_form_service_1 = require("./bll/services/survey-form.service");
const sync_service_1 = require("./bll/services/sync.service");
const industrial_unit_service_1 = require("./bll/services/industrial-unit.service");
const photo_service_1 = require("./bll/services/photo.service");
const photo_storage_service_1 = require("./bll/services/photo-storage.service");
const survey_response_service_1 = require("./bll/services/survey-response.service");
const district_assignment_service_1 = require("./bll/services/district-assignment.service");
const permission_admin_service_1 = require("./bll/services/permission-admin.service");
const notification_service_1 = require("./bll/services/notification.service");
const complaint_service_1 = require("./bll/services/complaint.service");
const dashboard_service_1 = require("./bll/services/dashboard.service");
const auth_controller_1 = require("./controllers/auth.controller");
const survey_form_controller_1 = require("./controllers/survey-form.controller");
const sync_controller_1 = require("./controllers/sync.controller");
const industrial_unit_controller_1 = require("./controllers/industrial-unit.controller");
const survey_response_controller_1 = require("./controllers/survey-response.controller");
const district_assignment_controller_1 = require("./controllers/district-assignment.controller");
const permission_admin_controller_1 = require("./controllers/permission-admin.controller");
const notification_controller_1 = require("./controllers/notification.controller");
const complaint_controller_1 = require("./controllers/complaint.controller");
const dashboard_controller_1 = require("./controllers/dashboard.controller");
const databaseLogger = new common_2.Logger('Database');
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            typeorm_1.TypeOrmModule.forRootAsync({
                useFactory: database_config_1.getDatabaseConfig,
                dataSourceFactory: async (options) => {
                    if (!options)
                        throw new Error('Database options are required.');
                    const startedAt = perf_hooks_1.performance.now();
                    const dataSource = new typeorm_2.DataSource(options);
                    try {
                        await dataSource.initialize();
                        databaseLogger.log(`DataSource initialization completed in ${(perf_hooks_1.performance.now() - startedAt).toFixed(1)} ms.`);
                        return dataSource;
                    }
                    catch (error) {
                        databaseLogger.error(`DataSource initialization failed after ${(perf_hooks_1.performance.now() - startedAt).toFixed(1)} ms.`);
                        throw error;
                    }
                },
            }),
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
            survey_response_controller_1.SurveyResponseController,
            district_assignment_controller_1.DistrictAssignmentController,
            permission_admin_controller_1.PermissionAdminController,
            notification_controller_1.NotificationController,
            complaint_controller_1.ComplaintController,
            dashboard_controller_1.DashboardController,
        ],
        providers: [
            auth_service_1.AuthService,
            survey_form_service_1.SurveyFormService,
            sync_service_1.SyncService,
            industrial_unit_service_1.IndustrialUnitService,
            photo_service_1.PhotoService,
            photo_storage_service_1.PhotoStorageService,
            survey_response_service_1.SurveyResponseService,
            district_assignment_service_1.DistrictAssignmentService,
            permission_admin_service_1.PermissionAdminService,
            notification_service_1.NotificationService,
            complaint_service_1.ComplaintService,
            dashboard_service_1.DashboardService,
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map