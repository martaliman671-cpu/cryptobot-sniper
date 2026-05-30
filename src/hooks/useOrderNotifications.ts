"use client";

import { useEffect, useRef, useCallback } from "react";

const SOUND_URL = "/sounds/new-order.mp3";

export type OrderStreamEvent = {
  type: "connected" | "ping" | "new_order" | "order_updated" | "orders_sync";
  workspaceId?: string;
  caughtOrderId?: string;
  at?: string;
};

export interface UseOrderNotificationsOptions {
  /** Play sound on new_order. Default true. */
  playSound?: boolean;
  /** Callback when a new order is received. */
  onNewOrder?: (payload: { caughtOrderId: string; workspaceId: string }) => void;
  /** Callback when any order event is received. */
  onEvent?: (event: OrderStreamEvent) => void;
  /** Enable SSE connection. Default true when enabled is not false. */
  enabled?: boolean;
}

/**
 * Subscribes to GET /api/orders/stream (SSE) for the current user's workspace
 * and optionally plays a sound on new orders.
 */
export function useOrderNotifications(options: UseOrderNotificationsOptions = {}) {
  const {
    playSound = true,
    onNewOrder,
    onEvent,
    enabled = true,
  } = options;

  const eventSourceRef = useRef<EventSource | null>(null);
  const onNewOrderRef = useRef(onNewOrder);
  const onEventRef = useRef(onEvent);
  onNewOrderRef.current = onNewOrder;
  onEventRef.current = onEvent;

  const playNewOrderSound = useCallback(() => {
    if (!playSound) return;
    try {
      const audio = new Audio(SOUND_URL);
      audio.volume = 0.6;
      audio.play().catch(() => {});
    } catch {
      // ignore
    }
  }, [playSound]);

  useEffect(() => {
    if (!enabled) return;
    const es = new EventSource("/api/orders/stream");
    eventSourceRef.current = es;

    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data) as OrderStreamEvent;
        onEventRef.current?.(data);
        if (data.type === "new_order" && data.workspaceId && data.caughtOrderId) {
          onNewOrderRef.current?.({ caughtOrderId: data.caughtOrderId, workspaceId: data.workspaceId });
          playNewOrderSound();
        }
      } catch {
        // ignore parse errors
      }
    };

    es.onerror = () => {
      es.close();
      eventSourceRef.current = null;
    };

    return () => {
      es.close();
      eventSourceRef.current = null;
    };
  }, [enabled, playNewOrderSound]);

  return {};
}
