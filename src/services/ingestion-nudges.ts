import { signalIngestionWake } from "@/services/ingestion-signals";

const immediateSourceSyncIds = new Set<string>();
const immediateRemoteConfirmSourceIds = new Set<string>();

export function requestImmediateSourceSync(sourceConnectionId: string) {
  if (!sourceConnectionId) {
    return;
  }

  immediateSourceSyncIds.add(sourceConnectionId);
  console.log(`[ingestion-nudge] source=${sourceConnectionId} type=SOURCE_SYNC`);
  signalIngestionWake("immediate-source-sync");
}

export function consumeImmediateSourceSync(sourceConnectionId: string) {
  if (!sourceConnectionId) {
    return false;
  }

  return immediateSourceSyncIds.delete(sourceConnectionId);
}

export function requestImmediateRemoteConfirm(sourceConnectionId: string) {
  if (!sourceConnectionId) {
    return;
  }

  immediateRemoteConfirmSourceIds.add(sourceConnectionId);
  console.log(`[ingestion-nudge] source=${sourceConnectionId} type=REMOTE_CONFIRM`);
  signalIngestionWake("immediate-remote-confirm");
}

export function consumeImmediateRemoteConfirm(sourceConnectionId: string) {
  if (!sourceConnectionId) {
    return false;
  }

  return immediateRemoteConfirmSourceIds.delete(sourceConnectionId);
}
