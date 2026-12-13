import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { createPrismaService, PrismaService } from '../prisma/prisma.service.js';

/** Configuración tipada y cliente Prisma, disponibles para todos los módulos. */
@Global()
@Module({})
export class CoreModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: PrismaService, useFactory: () => createPrismaService(config.databaseUrl) },
      ],
      exports: [APP_CONFIG, PrismaService],
    };
  }
}
