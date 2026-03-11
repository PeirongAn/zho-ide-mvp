export interface ScenarioSession {
    sessionId: string;
    scenarioName?: string;
    startedAt: number;
    status: 'active' | 'ended';
}

export type SessionResetReason = 'ue_reconnect' | 'manual_reset' | 'new_scenario' | 'timeout';

export interface SessionResetEvent {
    previousSessionId?: string;
    newSession: ScenarioSession;
    reason: SessionResetReason;
}
