const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('alice-data');

export function broadcastDataChange(): void {
  channel?.postMessage({ type: 'data-changed', at: Date.now() });
}

export function subscribeToDataChanges(listener: () => void): () => void {
  if (!channel) return () => undefined;
  const handler = (event: MessageEvent<{ type?: string }>) => {
    if (event.data?.type === 'data-changed') listener();
  };
  channel.addEventListener('message', handler);
  return () => channel.removeEventListener('message', handler);
}

