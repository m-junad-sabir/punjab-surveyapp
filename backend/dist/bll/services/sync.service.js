"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SyncService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const survey_response_entity_1 = require("../../dal/entities/survey-response.entity");
const duplicate_flag_entity_1 = require("../../dal/entities/duplicate-flag.entity");
const photo_service_1 = require("./photo.service");
const section_e_f_1 = require("./section-e-f");
const section_g_1 = require("./section-g");
const section_h_1 = require("./section-h");
const section_i_j_1 = require("./section-i-j");
const section_k_1 = require("./section-k");
const sync_validation_1 = require("./sync-validation");
const formal_ids_1 = require("./formal-ids");
const survey_questionnaire_1 = require("./survey-questionnaire");
const district_scope_1 = require("../../common/utils/district-scope");
const notifications_1 = require("../../common/utils/notifications");
const SYNC_FAILURE_ALERT_THRESHOLD = 3;
const survey_response_writer_1 = require("./survey-response-writer");
function nameSimilarity(a, b) {
    const s1 = (a ?? '').toLowerCase().trim();
    const s2 = (b ?? '').toLowerCase().trim();
    if (s1 === s2)
        return 1;
    if (!s1 || !s2)
        return 0;
    const m = s1.length, n = s2.length;
    const dp = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= m; i++)
        for (let j = 1; j <= n; j++)
            dp[i][j] = s1[i - 1] === s2[j - 1]
                ? dp[i - 1][j - 1]
                : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    return 1 - dp[m][n] / Math.max(m, n);
}
function finiteNumber(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value)))
        return Number(value);
    return null;
}
async function clearNormalizedResponseAnswers(manager, responseId) {
    const preservedTables = [
        'unit_approval_log',
        'response_edit_log',
        'survey_attachments',
        'survey_photo_uploads',
    ];
    const tables = await manager.query(`SELECT table_ns.nspname AS schema_name, child.relname AS table_name, child_column.attname AS column_name
       FROM pg_constraint fk
       JOIN pg_class child ON child.oid = fk.conrelid
       JOIN pg_namespace table_ns ON table_ns.oid = child.relnamespace
       JOIN LATERAL unnest(fk.conkey) AS key_column(attnum) ON true
       JOIN pg_attribute child_column
         ON child_column.attrelid = child.oid AND child_column.attnum = key_column.attnum
      WHERE fk.contype = 'f'
        AND fk.confrelid = to_regclass('survey_responses')
        AND child_column.attname = 'response_id'
        AND child.relname <> ALL($1::text[])`, [preservedTables]);
    for (const table of tables) {
        const schema = table.schema_name.replace(/"/g, '""');
        const name = table.table_name.replace(/"/g, '""');
        const column = table.column_name.replace(/"/g, '""');
        await manager.query(`DELETE FROM "${schema}"."${name}" WHERE "${column}" = $1`, [responseId]);
    }
}
function unstructuredAnswerError(code, type, value) {
    if (value === undefined || value === null || value === '')
        return null;
    if (type === 'YES_NO' && typeof value !== 'boolean')
        return 'Answer must be Yes or No.';
    if (type === 'NUMBER' && finiteNumber(value) === null)
        return 'Answer must be a valid number.';
    if (type === 'TEXT' && typeof value !== 'string')
        return 'Answer must be text.';
    if (type === 'SINGLE_CHOICE') {
        const raw = value && typeof value === 'object' && !Array.isArray(value)
            ? value.option_id
            : value;
        if (!(typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) &&
            !(typeof raw === 'string' && /^\d+$/.test(raw))) {
            return 'Select a valid available option.';
        }
    }
    if (type === 'MULTI_CHOICE') {
        const selected = Array.isArray(value) ? value
            : value && typeof value === 'object' && !Array.isArray(value)
                ? value.option_ids
                : null;
        if (!Array.isArray(selected) || selected.some((item) => !(typeof item === 'number' && Number.isInteger(item) && item >= 0) &&
            !(typeof item === 'string' && /^\d+$/.test(item)))) {
            return 'Answer must contain valid selected options.';
        }
    }
    const legacyEmptyAgeShares = code === 'G_MACHINERY_AGE' && Array.isArray(value) && value.length === 0;
    if (type === 'SHARE_PERCENT' && !legacyEmptyAgeShares) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return 'Answer must contain valid share categories.';
        }
        let total = 0;
        for (const [key, entry] of Object.entries(value)) {
            if (!/^[1-9]\d*$/.test(key))
                return 'Share categories must use valid option IDs.';
            const entryRecord = entry && typeof entry === 'object' && !Array.isArray(entry)
                ? entry
                : null;
            if (entryRecord && (Object.keys(entryRecord).some((field) => field !== 'percent' && field !== 'other_text') ||
                (entryRecord.other_text !== undefined && entryRecord.other_text !== null &&
                    typeof entryRecord.other_text !== 'string'))) {
                return 'Share category contains unsupported or invalid description data.';
            }
            const raw = entryRecord ? entryRecord.percent : entry;
            const amount = finiteNumber(raw);
            if (amount === null || amount < 0 || amount > 100 ||
                decimalPlaces(raw) > 2) {
                return 'Each share must be between 0 and 100 with at most two decimal places.';
            }
            total += amount;
        }
        if (total > 100)
            return 'The share total cannot exceed 100%.';
    }
    if (type === 'MATRIX' && (!value || typeof value !== 'object' || Array.isArray(value))) {
        return 'Answer must contain valid matrix entries.';
    }
    return null;
}
function selectedChoiceIds(type, value) {
    const record = value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : null;
    const raw = type === 'SINGLE_CHOICE'
        ? [record ? record.option_id : value]
        : type === 'MULTI_CHOICE'
            ? (Array.isArray(value) ? value : record?.option_ids)
            : null;
    if (!Array.isArray(raw))
        return [];
    return raw
        .filter((item) => item !== undefined && item !== null && item !== '')
        .map(Number)
        .filter((item) => Number.isInteger(item));
}
function decimalPlaces(value) {
    const [coefficient, exponentText] = String(value).trim().toLowerCase().split('e');
    return Math.max(0, (coefficient.split('.')[1]?.length ?? 0) - Number(exponentText ?? 0));
}
let SyncService = class SyncService {
    constructor(responseRepo, dataSource, photoService) {
        this.responseRepo = responseRepo;
        this.dataSource = dataSource;
        this.photoService = photoService;
    }
    async getReturnedResponse(responseId, surveyorId) {
        const rows = await this.dataSource.query(`SELECT sr.id AS response_id, sr.unit_id, sr.form_id, sr.device_id,
              sr.response_code, iu.unit_code, iu.name AS unit_name,
              sr.gps_lat, sr.gps_lng, sr.gps_accuracy_m, sr.started_at,
              sr.submitted_at, sr.revision, sr.rejection_reason,
              u.full_name AS rejected_by_name, sr.rejected_at,
              sr.rejection_section_code, sr.answers_snapshot
         FROM survey_responses sr
         JOIN industrial_units iu ON iu.id = sr.unit_id
         LEFT JOIN users u ON u.id = sr.rejected_by
        WHERE sr.id = $1 AND sr.surveyor_id = $2 AND sr.status = 'REJECTED'`, [responseId, surveyorId]);
        const response = rows[0];
        if (!response)
            throw new common_1.NotFoundException('Returned survey not found.');
        if (!response.answers_snapshot) {
            throw new common_1.ConflictException('This returned survey predates offline recovery data. Reopen its saved copy on the device that originally synced it.');
        }
        return {
            response_id: response.response_id,
            unit_id: response.unit_id,
            unit_name: response.unit_name,
            response_code: response.response_code,
            unit_code: response.unit_code,
            form_id: response.form_id,
            device_id: response.device_id,
            gps_lat: response.gps_lat,
            gps_lng: response.gps_lng,
            gps_accuracy_m: response.gps_accuracy_m,
            started_at: response.started_at,
            submitted_at: response.submitted_at,
            revision: response.revision,
            rejection_reason: response.rejection_reason,
            rejected_by_name: response.rejected_by_name,
            rejected_at: response.rejected_at,
            rejection_section_code: response.rejection_section_code,
            answers: response.answers_snapshot,
        };
    }
    async validateInputValues(responses) {
        for (const response of responses) {
            const questionIds = [...new Set(response.answers.map((answer) => answer.question_id))];
            if (questionIds.length === 0)
                continue;
            const questions = await this.dataSource.query(`SELECT q.id, q.question_code, q.answer_type, q.lookup_type_id
           FROM survey_questions q
           JOIN survey_sections s ON s.id = q.section_id
          WHERE s.form_id = $2 AND q.id = ANY($1::int[])`, [questionIds, response.form_id]);
            const questionById = new Map(questions.map((question) => [Number(question.id), question]));
            const selectedOptions = [];
            for (const answer of response.answers) {
                const question = questionById.get(answer.question_id);
                if (!question) {
                    throw new common_1.BadRequestException(`Question ${answer.question_id} does not belong to survey form ${response.form_id}.`);
                }
                const error = (0, sync_validation_1.surveyAnswerFormatError)(question.question_code, answer.answer_value);
                if (error) {
                    throw new common_1.BadRequestException(`${question.question_code}: ${error}`);
                }
                if (!survey_questionnaire_1.QUESTION_INPUTS[question.question_code]) {
                    const error = unstructuredAnswerError(question.question_code, question.answer_type, answer.answer_value);
                    if (error)
                        throw new common_1.BadRequestException(`${question.question_code}: ${error}`);
                    if (question.lookup_type_id != null) {
                        const optionIds = selectedChoiceIds(question.answer_type, answer.answer_value);
                        if (optionIds.length) {
                            selectedOptions.push({
                                code: question.question_code,
                                typeId: Number(question.lookup_type_id),
                                optionIds,
                            });
                        }
                    }
                }
            }
            const allOptionIds = [...new Set(selectedOptions.flatMap((entry) => entry.optionIds))];
            if (!allOptionIds.length)
                continue;
            const optionRows = await this.dataSource.query(`SELECT id, type_id FROM lookup_values WHERE id = ANY($1::int[])`, [allOptionIds]);
            const optionType = new Map(optionRows.map((row) => [Number(row.id), Number(row.type_id)]));
            for (const entry of selectedOptions) {
                if (entry.optionIds.some((id) => optionType.get(id) !== entry.typeId)) {
                    throw new common_1.BadRequestException(`${entry.code}: Select a valid available option.`);
                }
            }
        }
    }
    async syncBatch(payload) {
        const { device_id, user_id, responses } = payload;
        let successCount = 0;
        const results = [];
        const [logRow] = await this.dataSource.query(`INSERT INTO sync_log (surveyor_id, device_id, started_at, status)
       VALUES ($1, $2, NOW(), 'IN_PROGRESS') RETURNING id`, [user_id, device_id]);
        const syncLogId = logRow.id;
        for (const resp of responses) {
            try {
                const result = await this.dataSource.transaction(async (trx) => {
                    const existing = await trx.findOne(survey_response_entity_1.SurveyResponse, {
                        where: { id: resp.response_id },
                        lock: { mode: 'pessimistic_write' },
                    });
                    if (existing && existing.surveyor_id !== user_id) {
                        throw new common_1.ConflictException('This response ID already belongs to another account.');
                    }
                    const isResubmission = existing?.status === 'REJECTED' && existing.surveyor_id === user_id;
                    if (existing && !isResubmission) {
                        const units = await trx.query('SELECT unit_code FROM industrial_units WHERE id = $1', [existing.unit_id]);
                        return {
                            response_id: resp.response_id,
                            status: 'already_synced',
                            is_duplicate: false,
                            message: 'Response was already synced.',
                            response_code: existing.response_code ?? null,
                            unit_code: units[0]?.unit_code ?? null,
                            unit_code_pending_reason: null,
                        };
                    }
                    if (isResubmission && resp.unit_id && resp.unit_id !== existing.unit_id) {
                        throw new common_1.BadRequestException('A returned survey must remain linked to its original industrial unit.');
                    }
                    const existingUnitId = resp.unit_id ?? existing?.unit_id;
                    const questionIds = [...new Set(resp.answers.map((answer) => answer.question_id))];
                    const defaultedQuestionCodes = [
                        'D_EMPLOYMENT',
                        'D_SKILLS',
                        ...section_e_f_1.DEFAULT_SHARE_CODES,
                        ...Object.keys(section_e_f_1.SECTION_EF_MATRIX_DEFAULTS),
                        'G_INNOVATION_GATE',
                        'G_INNOVATION',
                        'H_ENERGY_CONSUMPTION',
                        'H_WATER_WASTE_GATE',
                        'H_WATER_WASTE_DISPOSAL',
                        'H_SOLID_WASTE_GATE',
                        'H_GREEN_PRACTICES_GATE',
                        'H_GREEN_PRACTICES',
                        'I_COMPLIANCE_GATE',
                        'I_COMPLIANCE_PERMITS',
                        'I_CERTIFICATIONS_GATE',
                        'I_CERTIFICATIONS',
                        'J_STRATEGIC_PLAN_GATE',
                        'J_OPERATIONAL_PLANNING_GATE',
                        'J_PLANNING_AREAS',
                    ];
                    const questions = await trx.query(`SELECT q.id, q.question_code, q.answer_type, q.lookup_type_id
               FROM survey_questions q
               JOIN survey_sections s ON s.id = q.section_id
              WHERE s.form_id = $2
                AND (q.id = ANY($1::int[]) OR q.question_code = ANY($3::text[]))`, [questionIds, resp.form_id, defaultedQuestionCodes]);
                    if (questions.filter((question) => questionIds.includes(question.id)).length !== questionIds.length) {
                        throw new Error('The response contains a question that does not belong to its survey form.');
                    }
                    const questionById = new Map(questions.map((question) => [question.id, question]));
                    const answers = new Map();
                    for (const answer of resp.answers) {
                        const question = questionById.get(answer.question_id);
                        if (!question)
                            throw new Error(`Question ${answer.question_id} is not part of this form.`);
                        answers.set(question.question_code, answer.answer_value);
                    }
                    for (const question of questions) {
                        if (defaultedQuestionCodes.includes(question.question_code) &&
                            ![
                                'G_INNOVATION_GATE',
                                'H_WATER_WASTE_GATE',
                                'H_SOLID_WASTE_GATE',
                                'H_GREEN_PRACTICES_GATE',
                                'I_COMPLIANCE_GATE',
                                'I_CERTIFICATIONS_GATE',
                                'J_STRATEGIC_PLAN_GATE',
                                'J_OPERATIONAL_PLANNING_GATE',
                            ].includes(question.question_code) &&
                            !answers.has(question.question_code)) {
                            answers.set(question.question_code, question.question_code === 'D_EMPLOYMENT' || question.question_code === 'D_SKILLS' ? [] : {});
                        }
                    }
                    const isPermanentlyClosed = await (0, survey_response_writer_1.clearHiddenSurveyAnswers)(trx, answers);
                    await (0, survey_response_writer_1.validateSectionAAnswers)(trx, answers);
                    await (0, survey_response_writer_1.validateSectionBAnswers)(trx, answers);
                    await (0, survey_response_writer_1.normalizeSectionCAnswers)(trx, answers);
                    await (0, survey_response_writer_1.validateMajorInputUnits)(trx, answers);
                    await (0, survey_response_writer_1.normalizeSectionDAnswers)(trx, answers);
                    await (0, section_g_1.normalizeSectionGAnswers)(trx, answers, questions);
                    await (0, section_h_1.normalizeSectionHAnswers)(trx, answers, questions);
                    await (0, section_i_j_1.normalizeSectionIJAnswers)(trx, answers, questions);
                    await (0, section_e_f_1.normalizeSectionEFAnswers)(trx, answers, questions);
                    await (0, section_k_1.normalizeSectionKAnswers)(trx, answers, questions);
                    const gpsValue = answers.get('A_LOCATION_GPS');
                    const gpsRecord = gpsValue && typeof gpsValue === 'object'
                        ? gpsValue.location
                        : undefined;
                    const gpsLocation = gpsRecord && typeof gpsRecord === 'object'
                        ? gpsRecord
                        : gpsValue && typeof gpsValue === 'object'
                            ? gpsValue
                            : {};
                    const gpsLat = resp.gps_lat ?? finiteNumber(gpsLocation.lat);
                    const gpsLng = resp.gps_lng ?? finiteNumber(gpsLocation.lng);
                    const gpsAccuracy = resp.gps_accuracy_m ?? finiteNumber(gpsLocation.accuracy);
                    const nameValue = answers.get('A_ESTABLISHMENT_NAME');
                    const structuredName = nameValue && typeof nameValue === 'object'
                        ? nameValue.name
                        : nameValue;
                    const textAnswer = resp.answers.find((answer) => typeof answer.answer_value === 'string' && answer.answer_value.trim().length > 0);
                    const unitName = typeof structuredName === 'string' && structuredName.trim()
                        ? structuredName.trim()
                        : textAnswer?.answer_value ?? 'Unnamed Unit';
                    let isDuplicate = false;
                    let matchedUnitId = null;
                    let matchReason = '';
                    let similarity = 0;
                    let distanceM = 0;
                    if (gpsLat !== null && gpsLng !== null) {
                        const nearby = await trx.query(`SELECT id, name,
                      ST_Distance(
                        location::geography,
                        ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
                      ) AS distance
                 FROM industrial_units
                WHERE ST_DWithin(
                        location::geography,
                        ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
                        50.0
                      )
                  AND approval_status != 'REJECTED'
                  AND ($3::uuid IS NULL OR id <> $3::uuid)`, [gpsLng, gpsLat, existingUnitId ?? null]);
                        for (const u of nearby) {
                            const sim = nameSimilarity(unitName, u.name);
                            if (sim > 0.6) {
                                isDuplicate = true;
                                matchedUnitId = u.id;
                                similarity = sim;
                                distanceM = u.distance;
                                matchReason = `${Math.round(u.distance)}m from "${u.name}" (${Math.round(sim * 100)}% name match)`;
                                break;
                            }
                        }
                    }
                    const linkedUnitId = existingUnitId ?? await (0, survey_response_writer_1.createIndustrialUnit)(trx, user_id, answers, unitName, {
                        lat: gpsLat,
                        lng: gpsLng,
                        accuracy: gpsAccuracy,
                    }, !questions.some((question) => question.question_code === 'A_LOCATION'));
                    if (existingUnitId) {
                        await (0, survey_response_writer_1.updateExistingUnitCapitalInvestment)(trx, linkedUnitId, answers);
                    }
                    const assignment = await this.resolveSurveyorAssignment(trx, linkedUnitId, user_id);
                    const unitCodeResult = await (0, formal_ids_1.assignUnitCode)(trx, linkedUnitId);
                    const responseCode = await (0, formal_ids_1.assignResponseCode)(trx, existing?.response_code);
                    const surveyResp = trx.create(survey_response_entity_1.SurveyResponse, {
                        ...(existing ?? {}),
                        id: resp.response_id,
                        response_code: responseCode,
                        form_id: resp.form_id,
                        unit_id: linkedUnitId,
                        surveyor_id: user_id,
                        district_id: assignment.district_id,
                        assigned_supervisor_id: assignment.assigned_supervisor_id,
                        device_id,
                        gps_lat: gpsLat,
                        gps_lng: gpsLng,
                        gps_accuracy_m: gpsAccuracy,
                        started_at: new Date(resp.started_at),
                        submitted_at: new Date(resp.submitted_at),
                        status: isResubmission ? 'SUBMITTED' : 'PENDING_CONFIRMATION',
                        sync_status: isDuplicate ? 'DUPLICATE' : 'SYNCED',
                        synced_at: new Date(),
                        revision: isResubmission ? (existing.revision ?? 1) + 1 : 1,
                        rejection_reason: null,
                        rejected_by: null,
                        rejected_at: null,
                        rejection_section_code: null,
                        answers_snapshot: resp.answers,
                        confirmed_by: null,
                        confirmed_at: null,
                    });
                    if (isResubmission) {
                        await clearNormalizedResponseAnswers(trx, resp.response_id);
                        await trx.query(`UPDATE industrial_units SET approval_status = 'PENDING', updated_at = NOW()
                WHERE id = $1`, [linkedUnitId]);
                        await trx.query(`INSERT INTO unit_approval_log
                 (unit_id, action, acted_by, response_id, revision, acted_at)
               VALUES ($1, 'SUBMITTED', $2, $3, $4, NOW())`, [linkedUnitId, user_id, resp.response_id, surveyResp.revision]);
                    }
                    await trx.save(survey_response_entity_1.SurveyResponse, surveyResp);
                    await (0, notifications_1.notifyUsers)(trx, [assignment.assigned_supervisor_id], {
                        type: isResubmission ? 'SURVEY_RESUBMITTED' : 'SURVEY_SUBMITTED',
                        title: isResubmission
                            ? `Survey ${responseCode} resubmitted (revision ${surveyResp.revision})`
                            : `New survey ${responseCode} awaiting review`,
                        body: isDuplicate ? 'Flagged as a possible duplicate.' : null,
                        entity_type: 'survey_response',
                        entity_id: resp.response_id,
                    });
                    await (0, survey_response_writer_1.saveNormalizedSurveyAnswers)(trx, resp.response_id, answers, questions, isPermanentlyClosed);
                    await this.photoService.attachRequiredPhotos(trx, resp.form_id, resp.response_id, user_id, answers);
                    if (isDuplicate && matchedUnitId) {
                        await trx.save(duplicate_flag_entity_1.DuplicateFlag, trx.create(duplicate_flag_entity_1.DuplicateFlag, {
                            unit_id: linkedUnitId,
                            matched_unit_id: matchedUnitId,
                            reason: 'BOTH',
                            details: matchReason,
                            name_similarity: similarity,
                            distance_m: distanceM,
                            resolution: 'OPEN',
                        }));
                    }
                    return {
                        response_id: resp.response_id,
                        status: (isDuplicate ? 'duplicate_flagged' : 'synced'),
                        is_duplicate: isDuplicate,
                        revision: surveyResp.revision,
                        response_code: responseCode,
                        unit_code: unitCodeResult.unit_code,
                        unit_code_pending_reason: unitCodeResult.unit_code_pending_reason,
                        message: isDuplicate
                            ? `Duplicate flagged — ${matchReason}. Held for supervisor review.`
                            : isResubmission
                                ? `Returned survey resubmitted as revision ${surveyResp.revision}.`
                                : unitCodeResult.unit_code_pending_reason
                                    ? `Response synced successfully. Unit ID pending district code: ${unitCodeResult.unit_code_pending_reason}`
                                    : 'Response synced successfully.',
                    };
                });
                results.push(result);
                if (result.status === 'synced' || result.status === 'already_synced')
                    successCount++;
            }
            catch (err) {
                results.push({
                    response_id: resp.response_id,
                    status: 'failed',
                    is_duplicate: false,
                    message: err?.message ?? 'Unexpected error during sync.',
                    response_code: null,
                    unit_code: null,
                    unit_code_pending_reason: null,
                });
            }
        }
        const duplicates = results.filter((r) => r.status === 'duplicate_flagged').length;
        const failed = results.filter((r) => r.status === 'failed').length;
        const finalStatus = failed === 0 ? 'SUCCESS'
            : failed === responses.length ? 'FAILED'
                : 'PARTIAL';
        await this.dataSource.query(`UPDATE sync_log
          SET finished_at       = NOW(),
              records_sent      = $1,
              records_synced    = $2,
              records_duplicate = $3,
              records_rejected  = $4,
              status            = $5
        WHERE id = $6`, [responses.length, successCount, duplicates, failed, finalStatus, syncLogId]);
        if (failed >= SYNC_FAILURE_ALERT_THRESHOLD) {
            try {
                await (0, notifications_1.notifyUsers)(this.dataSource, await (0, notifications_1.districtLeadIds)(this.dataSource, null), {
                    type: 'SYNC_FAILURES',
                    title: `${failed} survey uploads failed in one sync`,
                    body: `Sync ${syncLogId} from device ${device_id ?? 'unknown'}.`,
                    entity_type: 'sync_log',
                    entity_id: String(syncLogId),
                });
            }
            catch {
            }
        }
        return { sync_id: syncLogId, status: finalStatus.toLowerCase(), results };
    }
    async resolveSurveyorAssignment(manager, unitId, surveyorId) {
        const scope = (0, district_scope_1.scopeByDistricts)({ user_id: surveyorId, role_code: 'SURVEYOR' }, 'unit.district_id', 3);
        const rows = await manager.query(`SELECT unit.district_id,
                COALESCE(
                  (
                    SELECT assignment.supervisor_id
                      FROM user_district_assignments assignment
                      JOIN user_district_assignments lead_assignment
                        ON lead_assignment.user_id = assignment.supervisor_id
                       AND lead_assignment.district_id = assignment.district_id
                       AND lead_assignment.assignment_role = 'SUPERVISOR'
                       AND lead_assignment.is_active
                      JOIN users lead ON lead.id = lead_assignment.user_id AND lead.is_active
                      JOIN roles lead_role ON lead_role.id = lead.role_id AND lead_role.code = 'SUPERVISOR'
                     WHERE assignment.user_id = $1
                       AND assignment.district_id = unit.district_id
                       AND assignment.assignment_role = 'SURVEYOR'
                       AND assignment.is_active
                       AND assignment.supervisor_id IS NOT NULL
                     ORDER BY assignment.valid_from DESC, assignment.id DESC
                     LIMIT 1
                  ),
                  (
                    SELECT surveyor.supervisor_id
                      FROM users surveyor
                      JOIN users lead ON lead.id = surveyor.supervisor_id AND lead.is_active
                      JOIN roles lead_role ON lead_role.id = lead.role_id AND lead_role.code = 'SUPERVISOR'
                      JOIN user_district_assignments lead_assignment
                        ON lead_assignment.user_id = lead.id
                       AND lead_assignment.district_id = unit.district_id
                       AND lead_assignment.assignment_role = 'SUPERVISOR'
                       AND lead_assignment.is_active
                     WHERE surveyor.id = $1
                     LIMIT 1
                  ),
                  (
                    SELECT lead_assignment.user_id
                      FROM user_district_assignments lead_assignment
                      JOIN users lead ON lead.id = lead_assignment.user_id AND lead.is_active
                      JOIN roles lead_role ON lead_role.id = lead.role_id AND lead_role.code = 'SUPERVISOR'
                     WHERE lead_assignment.district_id = unit.district_id
                       AND lead_assignment.assignment_role = 'SUPERVISOR'
                       AND lead_assignment.is_active
                     ORDER BY lead_assignment.valid_from, lead_assignment.user_id
                     LIMIT 1
                  )
                ) AS assigned_supervisor_id
           FROM industrial_units unit
          WHERE unit.id = $2
            AND unit.district_id IS NOT NULL
            AND ${scope.where}`, [surveyorId, unitId, ...scope.parameters]);
        if (!rows[0]) {
            throw new common_1.ForbiddenException('This survey district is not assigned to your account. Choose an assigned district before syncing.');
        }
        return rows[0];
    }
};
exports.SyncService = SyncService;
exports.SyncService = SyncService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(survey_response_entity_1.SurveyResponse)),
    __param(1, (0, typeorm_1.InjectDataSource)()),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        typeorm_2.DataSource,
        photo_service_1.PhotoService])
], SyncService);
//# sourceMappingURL=sync.service.js.map