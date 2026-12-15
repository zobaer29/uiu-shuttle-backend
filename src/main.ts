import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  configureApp(app);
  const server = await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;
}
void bootstrap().catch(() => {
  console.error("Backend startup failed. Check database availability and configuration.");
  process.exitCode = 1;
});
