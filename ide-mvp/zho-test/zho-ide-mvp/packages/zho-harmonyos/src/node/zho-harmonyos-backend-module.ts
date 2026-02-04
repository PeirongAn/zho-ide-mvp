/**
 * HarmonyOS Backend Module
 */

import { ContainerModule } from '@theia/core/shared/inversify';
import { HarmonyOSCLI } from './harmonyos-cli';
import { HvigorService } from './hvigor-service';
import { OhpmService } from './ohpm-service';
import { HdcService } from './hdc-service';

export default new ContainerModule(bind => {
    bind(HarmonyOSCLI).toSelf().inSingletonScope();
    bind(HvigorService).toSelf().inSingletonScope();
    bind(OhpmService).toSelf().inSingletonScope();
    bind(HdcService).toSelf().inSingletonScope();
});
