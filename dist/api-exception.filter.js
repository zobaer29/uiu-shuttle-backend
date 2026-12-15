"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var ApiExceptionFilter_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiExceptionFilter = void 0;
const common_1 = require("@nestjs/common");
const node_http_1 = require("node:http");
let ApiExceptionFilter = ApiExceptionFilter_1 = class ApiExceptionFilter {
    logger = new common_1.Logger(ApiExceptionFilter_1.name);
    catch(exception, host) {
        const response = host.switchToHttp().getResponse();
        if (response.headersSent) {
            response.end();
            return;
        }
        let status = 500;
        let message = 'Internal server error';
        const error = exception;
        if (exception instanceof common_1.HttpException) {
            status = exception.getStatus();
            if (status < 500) {
                const body = exception.getResponse();
                const detail = typeof body === 'string' ? body : body.message;
                message = detail ?? node_http_1.STATUS_CODES[status] ?? 'Request rejected';
            }
            else if (status === 503)
                message = 'Service unavailable';
        }
        else if (error?.type === 'entity.parse.failed') {
            status = 400;
            message = 'Malformed JSON body';
        }
        else if (error?.type === 'entity.too.large') {
            status = 413;
            message = 'Request payload too large';
        }
        else if (error?.code === '23505') {
            status = 409;
            message = 'Resource already exists';
        }
        else if (error?.code === '23503') {
            status = 409;
            message = 'Referenced resource is unavailable';
        }
        else if (['23514', '22001', '22003', '22P02'].includes(error?.code ?? '')) {
            status = 400;
            message = 'Invalid resource data';
        }
        else if (['57014', '53300', '57P01', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT'].includes(error?.code ?? '')) {
            status = 503;
            message = 'Service unavailable';
        }
        if (status >= 500) {
            this.logger.error(`Request failed with HTTP ${status}`);
        }
        response.status(status).json({ statusCode: status, message, error: node_http_1.STATUS_CODES[status] ?? 'Error' });
    }
};
exports.ApiExceptionFilter = ApiExceptionFilter;
exports.ApiExceptionFilter = ApiExceptionFilter = ApiExceptionFilter_1 = __decorate([
    (0, common_1.Catch)()
], ApiExceptionFilter);
//# sourceMappingURL=api-exception.filter.js.map