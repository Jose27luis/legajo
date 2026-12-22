import { Module } from '@nestjs/common';
import { DocumentTypesService } from './document-types.service';
import { OrganizationController } from './organization.controller';
import { OrganizationService } from './organization.service';
import { RequirementsController } from './requirements.controller';
import { RequirementsService } from './requirements.service';
import { SectionsController } from './sections.controller';
import { UbigeoController } from './ubigeo.controller';
import { EducationController } from './education.controller';
import { InternalAreasService } from './internal-areas.service';
import { LaborConditionsController } from './labor-conditions.controller';
import { LaborConditionsService } from './labor-conditions.service';

@Module({
  controllers: [
    SectionsController,
    RequirementsController,
    OrganizationController,
    UbigeoController,
    EducationController,
    LaborConditionsController,
  ],
  providers: [DocumentTypesService, RequirementsService, OrganizationService, InternalAreasService, LaborConditionsService],
  exports: [DocumentTypesService, OrganizationService, InternalAreasService, LaborConditionsService],
})
export class CatalogsModule {}
