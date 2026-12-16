// Core runtime exports: resident runtime, HTTP door, supervisor, per-tab generations, and service discovery.
export { startRuntime, sessionArg, sourceDirs, RELOAD_MS, type RuntimeOptions } from "./runtime.ts"
export { BOOT_ID, island, type Boot } from "./boot.ts"
export { door, admitted, type Door, type DoorOptions, type DoorProxy, type Ui, type UiHosting } from "./door.ts"
export {
  createSupervisor,
  HANDSHAKE_TIMEOUT_MS,
  STOP_GRACE_MS,
  verifyHandshake,
  type SupervisedStatus,
  type Supervisor,
  type SupervisorEvent,
  type SupervisorOptions,
} from "./supervisor.ts"
export { generations, isShellView, slotOf, type Generations } from "./gen.ts"
export {
  findService,
  ownService,
  serviceClient,
  wakeService,
  endpointFile,
  logFile,
  ACTOR_HEADER,
  CALL_ID_HEADER,
  GEN_HEADER,
  GENS_HEADER,
  SERVICE_HEADER,
  Denied,
  DENIED_EXIT,
  type Endpoint,
  type Identity,
  type ServiceClient,
} from "./service.ts"
