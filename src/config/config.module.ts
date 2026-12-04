import {Global, Module} from "@nestjs/common";
import {ConfigModule} from "@nestjs/config";
import {AppConfigService} from "./config.service";
import {ENV_VALIDATION_OPTIONS, validationSchema} from "./config.validation"

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema,
      validationOptions: ENV_VALIDATION_OPTIONS,
    }),
  ],
  providers: [AppConfigService],
  exports: [AppConfigService],
})
export class AppConfigModule {}