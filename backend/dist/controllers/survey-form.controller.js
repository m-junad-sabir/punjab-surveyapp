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
exports.SurveyFormController = void 0;
const common_1 = require("@nestjs/common");
const survey_form_service_1 = require("../bll/services/survey-form.service");
const rbac_guard_1 = require("../common/guards/rbac.guard");
const permissions_decorator_1 = require("../common/decorators/permissions.decorator");
const survey_form_cache_1 = require("./survey-form-cache");
let SurveyFormController = class SurveyFormController {
    constructor(formService) {
        this.formService = formService;
    }
    async getActiveForm(request, response) {
        const form = await this.formService.getActiveForm();
        const etag = (0, survey_form_cache_1.surveyFormEtag)(form);
        response.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
        response.setHeader('Vary', 'Authorization');
        response.setHeader('ETag', etag);
        if ((0, survey_form_cache_1.ifNoneMatchMatches)(request.headers['if-none-match'], etag)) {
            response.status(common_1.HttpStatus.NOT_MODIFIED).end();
            return;
        }
        response.status(common_1.HttpStatus.OK).json(form);
    }
};
exports.SurveyFormController = SurveyFormController;
__decorate([
    (0, common_1.Get)('active'),
    (0, common_1.UseGuards)(rbac_guard_1.RbacGuard),
    (0, permissions_decorator_1.RequirePermissions)('surveys.submit'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], SurveyFormController.prototype, "getActiveForm", null);
exports.SurveyFormController = SurveyFormController = __decorate([
    (0, common_1.Controller)('survey-forms'),
    __metadata("design:paramtypes", [survey_form_service_1.SurveyFormService])
], SurveyFormController);
//# sourceMappingURL=survey-form.controller.js.map