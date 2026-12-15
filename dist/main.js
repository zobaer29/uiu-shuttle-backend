"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const app_module_1 = require("./app.module");
const configure_app_1 = require("./configure-app");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule, { bodyParser: false });
    (0, configure_app_1.configureApp)(app);
    const server = await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
    server.requestTimeout = 30000;
    server.headersTimeout = 15000;
    server.keepAliveTimeout = 5000;
}
void bootstrap().catch(() => {
    console.error("Backend startup failed. Check database availability and configuration.");
    process.exitCode = 1;
});
//# sourceMappingURL=main.js.map