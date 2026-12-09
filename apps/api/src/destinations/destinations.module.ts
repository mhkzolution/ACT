import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import {
  DestinationCodeGuard,
  DestinationHistoryGuard,
  DestinationUpdateGuard,
  DestinationViewGuard,
} from "./destination.guards";
import { DestinationsController } from "./destinations.controller";
import { DestinationsService } from "./destinations.service";

@Module({
  imports: [AuthModule],
  controllers: [DestinationsController],
  providers: [
    DestinationsService,
    DestinationViewGuard,
    DestinationUpdateGuard,
    DestinationCodeGuard,
    DestinationHistoryGuard,
  ],
})
export class DestinationsModule {}
