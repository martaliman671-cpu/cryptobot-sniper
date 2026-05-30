/**
 * In-memory pub/sub by workspaceId for order events.
 * SSE endpoint subscribes and forwards events to the client.
 */

export type OrderEventType = "new_order" | "order_updated" | "orders_sync";

export interface OrderEventPayload {
  type: OrderEventType;
  workspaceId: string;
  caughtOrderId?: string;
  sourceConnectionId?: string;
  at?: string; // ISO timestamp
}

type Listener = (payload: OrderEventPayload) => void;

const channels = new Map<string, Set<Listener>>();

function getChannel(workspaceId: string): Set<Listener> {
  let set = channels.get(workspaceId);
  if (!set) {
    set = new Set();
    channels.set(workspaceId, set);
  }
  return set;
}

export function subscribe(workspaceId: string, listener: Listener): () => void {
  const set = getChannel(workspaceId);
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) channels.delete(workspaceId);
  };
}

export function publish(payload: OrderEventPayload): void {
  const { workspaceId } = payload;
  const set = channels.get(workspaceId);
  if (!set) return;
  const event = { ...payload, at: payload.at ?? new Date().toISOString() };
  set.forEach((fn) => {
    try {
      fn(event);
    } catch (e) {
      console.error("realtime listener error", e);
    }
  });
}

export function publishNewOrder(workspaceId: string, caughtOrderId: string, sourceConnectionId?: string): void {
  publish({ type: "new_order", workspaceId, caughtOrderId, sourceConnectionId });
}

export function publishOrderUpdated(workspaceId: string, caughtOrderId: string, sourceConnectionId?: string): void {
  publish({ type: "order_updated", workspaceId, caughtOrderId, sourceConnectionId });
}
