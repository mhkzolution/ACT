import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CutoffCreateGuard, CutoffDeleteGuard, CutoffReadGuard, CutoffUpdateGuard } from "./cutoff.guards";
import { CutoffsController } from "./cut-offs.controller";
import { CutoffsService } from "./cut-offs.service";

@Module({
  imports: [AuthModule],
  controllers: [CutoffsController],
  providers: [CutoffsService, CutoffReadGuard, CutoffCreateGuard, CutoffUpdateGuard, CutoffDeleteGuard],
})
export class CutoffsModule {}
