"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.configureApp = configureApp;
const common_1 = require("@nestjs/common");
const helmet_1 = require("helmet");
const express_1 = require("express");
const api_exception_filter_1 = require("./api-exception.filter");
const security_config_1 = require("./security-config");
function configureApp(app) {
    app.getHttpAdapter().getInstance().set('trust proxy', (0, security_config_1.trustedProxies)());
    app.useGlobalFilters(new api_exception_filter_1.ApiExceptionFilter());
    app.use((0, helmet_1.default)({
        crossOriginResourcePolicy: { policy: "cross-origin" },
    }));
    app.use((0, express_1.json)({ limit: "100kb" }));
    app.use((0, express_1.urlencoded)({ extended: true, limit: "100kb" }));
    app.enableCors({
        origin: (origin, callback) => callback(null, (0, security_config_1.allowedOrigin)(origin)),
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
        exposedHeaders: ['X-Next-Cursor'],
    });
    app.enableShutdownHooks();
    app.useGlobalPipes(new common_1.ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        validationError: { target: false, value: false },
    }));
}
//# sourceMappingURL=configure-app.js.map