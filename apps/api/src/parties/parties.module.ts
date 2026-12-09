import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ContactsController } from "../contacts/contacts.controller";
import { ContactsService } from "../contacts/contacts.service";
import {
  ConsigneeCodeGuard,
  ConsigneeHistoryGuard,
  ConsigneeUpdateGuard,
  ConsigneeViewGuard,
  ContactHistoryGuard,
  ContactUpdateGuard,
  ContactViewGuard,
  CustomerCodeGuard,
  CustomerHistoryGuard,
  CustomerUpdateGuard,
  CustomerViewGuard,
  ShipperCodeGuard,
  ShipperHistoryGuard,
  ShipperUpdateGuard,
  ShipperViewGuard,
} from "./party.guards";
import { ConsigneesController, CustomersController, ShippersController } from "./parties.controller";
import { PartiesService } from "./parties.service";

const guards = [
  CustomerViewGuard,
  CustomerUpdateGuard,
  CustomerCodeGuard,
  CustomerHistoryGuard,
  ShipperViewGuard,
  ShipperUpdateGuard,
  ShipperCodeGuard,
  ShipperHistoryGuard,
  ConsigneeViewGuard,
  ConsigneeUpdateGuard,
  ConsigneeCodeGuard,
  ConsigneeHistoryGuard,
  ContactViewGuard,
  ContactUpdateGuard,
  ContactHistoryGuard,
];

@Module({
  imports: [AuthModule],
  controllers: [CustomersController, ShippersController, ConsigneesController, ContactsController],
  providers: [PartiesService, ContactsService, ...guards],
})
export class PartiesModule {}
