/**
 * UE Panel 协议定义
 */

export const UE_PANEL_ID = 'zho-ue-viewport';
export const UE_PANEL_LABEL = 'UE5 视图';

export interface UEConnectionConfig {
    streamUrl: string;
    remoteControlUrl: string;
}

export interface Vector3 {
    x: number;
    y: number;
    z: number;
}

export interface Rotator {
    pitch: number;
    yaw: number;
    roll: number;
}

export interface UEActorInfo {
    id: string;
    name: string;
    className: string;
    location: Vector3;
    rotation: Rotator;
}

export const UEPanelCommands = {
    TOGGLE: { id: 'zho.ue.toggle', label: 'Toggle UE5 Viewport' },
    CONNECT: { id: 'zho.ue.connect', label: 'Connect to UE5' },
    DISCONNECT: { id: 'zho.ue.disconnect', label: 'Disconnect from UE5' },
    FOCUS_ACTOR: { id: 'zho.ue.focusActor', label: 'Focus Actor in UE5' }
};

export const DEFAULT_CONFIG: UEConnectionConfig = {
    streamUrl: 'http://localhost:8080',
    remoteControlUrl: 'http://localhost:30010'
};
