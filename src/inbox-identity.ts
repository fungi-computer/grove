/** A conversation is identified by its Agent and Session together. */
export function sessionKey(agentId: string, sessionId: string): string {
  return `${agentId}\u0000${sessionId}`;
}
