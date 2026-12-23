import { Module } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { performance } from 'perf_hooks';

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

// ─── Services ─────────────────────────────────────────────────────────────────
import { AuthService }           from './bll/services/auth.service';
import { SurveyFormService }     from './bll/services/survey-form.service';
import { SyncService }           from './bll/services/sync.service';
import { IndustrialUnitService } from './bll/services/industrial-unit.service';
import { PhotoService }          from './bll/services/photo.service';
import { PhotoStorageService }   from './bll/services/photo-storage.service';
import { SurveyResponseService } from './bll/services/survey-response.service';
import { DistrictAssignmentService } from './bll/services/district-assignment.service';
import { PermissionAdminService } from './bll/services/permission-admin.service';
import { NotificationService } from './bll/services/notification.service';
import { ComplaintService } from './bll/services/complaint.service';
import { DashboardService } from './bll/services/dashboard.service';

// ─── Controllers ──────────────────────────────────────────────────────────────
import { AuthController }           from './controllers/auth.controller';
import { SurveyFormController }     from './controllers/survey-form.controller';
import { AttachmentController, SyncController } from './controllers/sync.controller';
import { IndustrialUnitController } from './controllers/industrial-unit.controller';
import { SurveyResponseController } from './controllers/survey-response.controller';
import { DistrictAssignmentController } from './controllers/district-assignment.controller';
import { PermissionAdminController } from './controllers/permission-admin.controller';
import { NotificationController } from './controllers/notification.controller';
import { ComplaintController } from './controllers/complaint.controller';
import { DashboardController } from './controllers/dashboard.controller';

const databaseLogger = new Logger('Database');

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: getDatabaseConfig,
      dataSourceFactory: async (options) => {
        if (!options) throw new Error('Database options are required.');
        const startedAt = performance.now();
        const dataSource = new DataSource(options);
        try {
          await dataSource.initialize();
          databaseLogger.log(`DataSource initialization completed in ${(performance.now() - startedAt).toFixed(1)} ms.`);
          return dataSource;
        } catch (error) {
          databaseLogger.error(`DataSource initialization failed after ${(performance.now() - startedAt).toFixed(1)} ms.`);
          throw error;
        }
      },
    }),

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
    SurveyResponseController,
    DistrictAssignmentController,
    PermissionAdminController,
    NotificationController,
    ComplaintController,
    DashboardController,
  ],

  providers: [
    AuthService,
    SurveyFormService,
    SyncService,
    IndustrialUnitService,
    PhotoService,
    PhotoStorageService,
    SurveyResponseService,
    DistrictAssignmentService,
    PermissionAdminService,
    NotificationService,
    ComplaintService,
    DashboardService,
  ],
})
export class AppModule {}
