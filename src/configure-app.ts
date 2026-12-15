import { INestApplication, ValidationPipe } from "@nestjs/common";
import helmet from "helmet";
import { json, urlencoded } from "express";
import { ApiExceptionFilter } from "./api-exception.filter";
import { allowedOrigin, trustedProxies } from "./security-config";

export function configureApp(app: INestApplication) {
  app.getHttpAdapter().getInstance().set('trust proxy', trustedProxies());
  app.useGlobalFilters(new ApiExceptionFilter());
  // HTTP headers and browser origin checks do not authenticate native clients.
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  // Request Body Size Limit (prevents large payload DoS)
  app.use(json({ limit: "100kb" }));
  app.use(urlencoded({ extended: true, limit: "100kb" }));

  app.enableCors({
    origin: (origin: string | undefined, callback: (error: Error | null, allow: boolean) => void) => callback(null, allowedOrigin(origin)),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['X-Next-Cursor'],
  });
  app.enableShutdownHooks();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      validationError: { target: false, value: false },
    }),
  );

}
