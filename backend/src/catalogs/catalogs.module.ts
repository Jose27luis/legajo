import { Module } from '@nestjs/common';
import { DocumentTypesService } from './document-types.service';
import { OrganizationController } from './organization.controller';
import { OrganizationService } from './organization.service';
import { RequirementsController } from './requirements.controller';
import { RequirementsService } from './requirements.service';
import { SectionsController } from './sections.controller';
import { UbigeoController } from './ubigeo.controller';
import { EducationController } from './education.controller';
import { InternalAreasController, WorkerInternalAreaController } from './internal-areas.controller';
import { InternalAreasService } from './internal-areas.service';

@Module({
  controllers: [
    SectionsController,
    RequirementsController,
    OrganizationController,
    InternalAreasController,
    WorkerInternalAreaController,
    UbigeoController,
    EducationController,
  ],
  providers: [DocumentTypesService, RequirementsService, OrganizationService, InternalAreasService],
  exports: [DocumentTypesService, OrganizationService],
})
export class CatalogsModule {}
