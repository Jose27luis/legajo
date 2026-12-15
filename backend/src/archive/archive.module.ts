import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogsModule } from '../catalogs/catalogs.module';
import { DocumentsModule } from '../documents/documents.module';
import { UsersModule } from '../users/users.module';
import { ArchiveAccessController } from './archive-access.controller';
import { ArchiveController } from './archive.controller';
import { ArchiveService } from './archive.service';

@Module({
  imports: [AuthModule, DocumentsModule, UsersModule, CatalogsModule],
  controllers: [ArchiveController, ArchiveAccessController],
  providers: [ArchiveService],
})
export class ArchiveModule {}
